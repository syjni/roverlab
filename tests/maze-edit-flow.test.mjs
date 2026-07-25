/**
 * 편집 → 저장 → 새로고침 → 불러오기 → 주행 전체 흐름을 모델 계층에서 검증한다.
 * (브라우저 클릭/DOM은 수동 QA로 확인하고, 여기서는 "편집이 충돌·센서·주행 판정에 그대로
 *  반영되는가"라는 Phase 3의 완료 조건을 자동으로 고정한다.)
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { createPresetMaze } from '../src/maze/presetMazes.js'
import { serializeMaze } from '../src/maze/mazeSerializer.js'
import { getAllWallSegments } from '../src/maze/wallSegments.js'
import { checkCollision } from '../src/car/collision.js'
import { computeSensors } from '../src/car/sensors.js'
import { Car } from '../src/car/Car.js'
import { isDrivableMaze, findMazeProblems } from '../src/maze/mazeValidation.js'
import { createCustomMazeStore, createMemoryStorage } from '../src/maze/customMazeStore.js'
import { resolveMazeEdit, applyMazeEdit } from '../src/ui/mazeEditing.js'
import { bfsStartToGoalReachable } from './helpers.mjs'

const CELL = 40

/** 캔버스 클릭 대신 "이 칸의 이 변을 눌렀다"를 미로 좌표로 만들어 준다. */
function clickOnEdge(row, col, direction, cellSize = CELL) {
  const center = { x: (col + 0.5) * cellSize, y: (row + 0.5) * cellSize }
  const nudge = cellSize * 0.45
  if (direction === 'N') return { x: center.x, y: center.y - nudge }
  if (direction === 'S') return { x: center.x, y: center.y + nudge }
  if (direction === 'W') return { x: center.x - nudge, y: center.y }
  return { x: center.x + nudge, y: center.y }
}

function edit(maze, tool, row, col, direction) {
  const point = clickOnEdge(row, col, direction, maze.cellSize)
  const action = resolveMazeEdit({ maze, tool, x: point.x, y: point.y })
  return { action, changed: applyMazeEdit(maze, action) }
}

test('벽을 지우면 그 자리에서 충돌하지 않고, 세우면 다시 충돌한다', () => {
  const maze = createPresetMaze()
  // 벽이 살아 있는 경계를 하나 찾는다.
  let target = null
  for (let row = 0; row < maze.rows && !target; row++) {
    for (let col = 0; col < maze.cols && !target; col++) {
      if (maze.hasWall(row, col, 'E') && !maze.isBoundary(row, col, 'E')) target = { row, col }
    }
  }
  assert.ok(target, '테스트할 내부 벽을 찾지 못했다')

  // 벽 위(두 셀 경계선)에 반지름 작은 차를 놓으면 벽이 있을 때만 충돌해야 한다.
  const onWall = { x: (target.col + 1) * maze.cellSize, y: (target.row + 0.5) * maze.cellSize }
  const radius = maze.cellSize * 0.15
  assert.equal(checkCollision(maze, onWall.x, onWall.y, radius), true)

  const erased = edit(maze, 'erase', target.row, target.col, 'E')
  assert.equal(erased.changed, true)
  assert.equal(checkCollision(maze, onWall.x, onWall.y, radius), false, '지운 벽에서 여전히 충돌한다')

  const rebuilt = edit(maze, 'wall', target.row, target.col, 'E')
  assert.equal(rebuilt.changed, true)
  assert.equal(checkCollision(maze, onWall.x, onWall.y, radius), true)
})

test('편집은 센서 계산에도 즉시 반영된다 (같은 Maze 인스턴스를 공유하므로 동기화 코드가 필요 없다)', () => {
  const maze = createPresetMaze()
  const car = new Car({
    x: (maze.start.col + 0.5) * maze.cellSize,
    y: (maze.start.row + 0.5) * maze.cellSize,
    angle: 0, // 동쪽
    radius: maze.cellSize * 0.15,
  })

  const before = computeSensors(maze, car).front.distance
  // 출발 칸 동쪽에 벽을 세우면 전방 센서 거리가 줄어들어야 한다.
  const result = edit(maze, 'wall', maze.start.row, maze.start.col, 'E')

  if (result.changed) {
    const after = computeSensors(maze, car).front.distance
    assert.ok(after < before, `벽을 세웠는데 전방 거리가 줄지 않았다 (${before} → ${after})`)
  } else {
    // 이미 벽이 있는 프리셋이라면 지웠을 때 늘어나야 한다.
    const erased = edit(maze, 'erase', maze.start.row, maze.start.col, 'E')
    assert.equal(erased.changed, true)
    assert.ok(computeSensors(maze, car).front.distance > before)
  }
})

test('벽을 세워 도착점을 가두면 주행 불가로 판정된다', () => {
  const maze = createPresetMaze()
  assert.equal(isDrivableMaze(maze), true)

  // 도착 칸의 모든 내부 벽을 세워 봉쇄한다.
  for (const direction of ['N', 'E', 'S', 'W']) {
    if (!maze.isBoundary(maze.goal.row, maze.goal.col, direction)) {
      edit(maze, 'wall', maze.goal.row, maze.goal.col, direction)
    }
  }

  assert.equal(isDrivableMaze(maze), false)
  assert.deepEqual(
    findMazeProblems(maze).map((problem) => problem.code),
    ['goal-unreachable'],
  )
  assert.equal(bfsStartToGoalReachable(maze), false)
})

test('편집 → 저장 → 새 세션 → 불러오기 → 주행 가능 (Phase 3 완료 조건)', () => {
  const storage = createMemoryStorage()

  // 1) 편집: 벽 하나를 지우고 출발점을 옮긴다.
  const source = createPresetMaze()
  const wallsBefore = getAllWallSegments(source).length
  let erasedSomething = false
  for (let col = 0; col < source.cols && !erasedSomething; col++) {
    if (!source.isBoundary(0, col, 'S')) {
      erasedSomething = edit(source, 'erase', 0, col, 'S').changed
    }
  }
  assert.equal(erasedSomething, true)
  assert.equal(edit(source, 'start', 0, 1, 'N').action.type, 'start')
  assert.deepEqual(source.start, { row: 0, col: 1 })

  // 2) 저장
  const saved = createCustomMazeStore({ storage }).save({ name: '내 실험 미로', maze: source })

  // 3) 새로고침 = 같은 저장소로 새 스토어
  const reopened = createCustomMazeStore({ storage })
  const loaded = reopened.getMaze(saved.id)
  assert.ok(loaded, '새 세션에서 저장한 미로를 불러오지 못했다')

  // 4) 불러온 미로가 편집 내용을 그대로 갖고 있고 주행 가능하다
  assert.deepEqual(serializeMaze(loaded), serializeMaze(source))
  assert.deepEqual(loaded.start, { row: 0, col: 1 })
  // 선분 목록은 인접한 벽을 이어 붙이기도 해서 "정확히 1개 감소"가 아닐 수 있다.
  // 중요한 건 지운 벽이 렌더/센서 계산 대상에서 실제로 빠졌다는 것이다.
  assert.ok(
    getAllWallSegments(loaded).length < wallsBefore,
    `지운 벽이 렌더/센서용 선분에서 빠지지 않았다 (${wallsBefore} → ${getAllWallSegments(loaded).length})`,
  )
  assert.equal(isDrivableMaze(loaded), true)
  assert.equal(bfsStartToGoalReachable(loaded), true)

  // 5) 차를 새 출발점에 놓아도 벽에 끼지 않는다(주행을 시작할 수 있다).
  const radius = loaded.cellSize * 0.15
  const spawn = {
    x: (loaded.start.col + 0.5) * loaded.cellSize,
    y: (loaded.start.row + 0.5) * loaded.cellSize,
  }
  assert.equal(checkCollision(loaded, spawn.x, spawn.y, radius), false)
})

test('DOM을 찾는 모듈들의 모든 #id가 index.html에 존재한다', () => {
  // 미로 도구/내 미로/비교 패널 UI는 querySelector 문자열 하나만 틀려도 조용히 null이 되고,
  // 기능이 "아무 반응 없음"으로 죽는다(예외도 안 난다). 그 오타를 여기서 잡는다.
  const source = ['../src/ui/SimulatorPage.js', '../src/ui/runHistoryPanel.js']
    .map((path) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8'))
    .join('\n')
  const html = readFileSync(fileURLToPath(new URL('../index.html', import.meta.url)), 'utf8')

  const queried = [...new Set([...source.matchAll(/querySelector(?:All)?\(['"]#([\w-]+)/g)].map((m) => m[1]))]
  const htmlIds = new Set([...html.matchAll(/id="([^"]+)"/g)].map((m) => m[1]))

  assert.ok(queried.length > 0)
  assert.deepEqual(
    queried.filter((id) => !htmlIds.has(id)),
    [],
  )

  // 이번 태스크에서 추가한 요소들이 실제로 배선되어 있는지도 못 박는다.
  for (const id of [
    'custom-maze-select',
    'custom-maze-select-wrap',
    'custom-maze-manage',
    'rename-maze-btn',
    'delete-maze-btn',
    'maze-tools',
    'save-maze-btn',
    'maze-edit-status',
    'maze-problems',
  ]) {
    assert.ok(htmlIds.has(id), `index.html에 #${id}가 없다`)
    assert.ok(source.includes(`#${id}`), `SimulatorPage가 #${id}를 참조하지 않는다`)
  }
})

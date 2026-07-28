import test from 'node:test'
import assert from 'node:assert/strict'

import { Maze } from '../src/maze/Maze.js'
import { createPresetMaze } from '../src/maze/presetMazes.js'
import { generateDfsMaze, braidMaze, createSeededRandom } from '../src/maze/generateMaze.js'
import { PRESETS, RANDOM_SIZE_OPTIONS, getPresetById, getRandomSizeById, generateRandomMaze } from '../src/maze/mazeCatalog.js'
import { getCellWallSegments, getAllWallSegments } from '../src/maze/wallSegments.js'
import { getStartFacingAngle } from '../src/maze/startFacing.js'
import { bfsReachableCount, bfsStartToGoalReachable } from './helpers.mjs'

test('Maze: 기본 그리드는 사방이 벽으로 막혀 있다', () => {
  const maze = new Maze({ rows: 3, cols: 3, cellSize: 40 })
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      for (const dir of ['N', 'E', 'S', 'W']) {
        assert.equal(maze.hasWall(row, col, dir), true)
      }
    }
  }
})

test('Maze: removeWallBetween은 양쪽 셀 벽을 함께 없앤다', () => {
  const maze = new Maze({ rows: 2, cols: 2, cellSize: 40 })
  maze.removeWallBetween(0, 0, 'E')
  assert.equal(maze.hasWall(0, 0, 'E'), false)
  assert.equal(maze.hasWall(0, 1, 'W'), false)
  // 다른 벽은 그대로 유지
  assert.equal(maze.hasWall(0, 0, 'N'), true)
})

test('presetMazes: practice 6x6 프리셋(8일차개선: DFS+braiding)은 시작->도착 경로가 있다', () => {
  const maze = createPresetMaze()
  assert.equal(maze.rows, 6)
  assert.equal(maze.cols, 6)
  assert.ok(bfsStartToGoalReachable(maze))
})

test('presetMazes(8일차개선 #8): practice 6x6은 고립 셀 없이 100% 연결된다', () => {
  const maze = createPresetMaze()
  assert.equal(bfsReachableCount(maze), maze.rows * maze.cols)
})

test('presetMazes(8일차개선 #8): practice 6x6 시작 셀은 최소 한 방향 열려 있다', () => {
  const maze = createPresetMaze()
  const cell = maze.getCell(maze.start.row, maze.start.col)
  const openCount = ['N', 'E', 'S', 'W'].filter((dir) => !cell[dir]).length
  assert.ok(openCount >= 1)
})

test('presetMazes(8일차개선 #8): 같은 시드라 매번 같은 practice 6x6이 나온다', () => {
  const a = createPresetMaze()
  const b = createPresetMaze()
  assert.deepEqual(a.grid, b.grid)
})

test('braidMaze(8일차개선 #8): 막다른 길 일부를 열어도 연결성은 깨지지 않고, 막다른 길 수는 줄어든다', () => {
  const before = generateDfsMaze({ rows: 8, cols: 8, cellSize: 20, seed: 7 })
  const countDeadEnds = (maze) => {
    let count = 0
    for (let row = 0; row < maze.rows; row++) {
      for (let col = 0; col < maze.cols; col++) {
        const cell = maze.getCell(row, col)
        if (['N', 'E', 'S', 'W'].filter((dir) => !cell[dir]).length === 1) count++
      }
    }
    return count
  }
  const deadEndsBefore = countDeadEnds(before)

  const after = generateDfsMaze({ rows: 8, cols: 8, cellSize: 20, seed: 7 })
  braidMaze(after, createSeededRandom(1), 1) // ratio 1: 가능한 막다른 길을 전부 연다 (결정론적 상한 테스트)

  assert.equal(bfsReachableCount(after), after.rows * after.cols, 'braiding 후에도 100% 연결 유지')
  assert.ok(countDeadEnds(after) < deadEndsBefore, '막다른 길 수가 줄어야 함')
})

test('generateDfsMaze: 여러 크기에서 생성된 미로는 100% 연결된다 (완벽한 미로)', () => {
  for (const { rows, cols } of [
    { rows: 5, cols: 5 },
    { rows: 8, cols: 8 },
    { rows: 16, cols: 16 },
  ]) {
    const maze = generateDfsMaze({ rows, cols, cellSize: 20, seed: 1 })
    assert.equal(bfsReachableCount(maze), rows * cols, `${rows}x${cols} 전체 연결`)
  }
})

test('generateDfsMaze: 같은 seed는 항상 같은 미로를 만든다', () => {
  const a = generateDfsMaze({ rows: 10, cols: 10, cellSize: 20, seed: 555 })
  const b = generateDfsMaze({ rows: 10, cols: 10, cellSize: 20, seed: 555 })
  assert.deepEqual(a.grid, b.grid)
})

test('generateDfsMaze: 다른 seed는 (일반적으로) 다른 미로를 만든다', () => {
  const a = generateDfsMaze({ rows: 10, cols: 10, cellSize: 20, seed: 1 })
  const b = generateDfsMaze({ rows: 10, cols: 10, cellSize: 20, seed: 2 })
  assert.notDeepEqual(a.grid, b.grid)
})

test('mazeCatalog: 모든 프리셋은 시작->도착 경로를 가지고, DFS 프리셋은 100% 연결된다', () => {
  for (const preset of PRESETS) {
    const maze = preset.build()
    assert.ok(bfsStartToGoalReachable(maze), `프리셋 "${preset.id}"는 경로가 있어야 함`)
    if (preset.id !== 'practice') {
      assert.equal(bfsReachableCount(maze), maze.rows * maze.cols, `DFS 프리셋 "${preset.id}"는 전체 연결`)
    }
  }
  assert.equal(getPresetById('preset-medium').id, 'preset-medium')
  assert.equal(getPresetById('no-such-id').id, PRESETS[0].id, '없는 id는 기본값으로 폴백')
})

test('mazeCatalog: 랜덤 크기 옵션들이 실제로 해당 크기의 미로를 만든다', () => {
  for (const size of RANDOM_SIZE_OPTIONS) {
    const maze = generateDfsMaze(size)
    assert.equal(maze.rows, size.rows)
    assert.equal(maze.cols, size.cols)
  }
  assert.equal(getRandomSizeById('medium').id, 'medium')
})

// ---------------------------------------------------------------------------
// F2(4-9): 초소형 미로(tiny 4x4 / mini 5x5) - docs/07.27_4차_기능개선안.md 4장
// ---------------------------------------------------------------------------

test('F2: RANDOM_SIZE_OPTIONS 맨 앞에 tiny(4x4)/mini(5x5)가 PRD 4-3의 cellSize 그대로 있다', () => {
  assert.deepEqual(
    RANDOM_SIZE_OPTIONS.slice(0, 2).map((size) => size.id),
    ['tiny', 'mini'],
    'tiny/mini는 "빠르게 여러 번 돌려본다"는 용도라 목록 맨 앞이어야 한다',
  )
  assert.equal(getRandomSizeById('tiny').rows, 4)
  assert.equal(getRandomSizeById('tiny').cols, 4)
  assert.equal(getRandomSizeById('tiny').cellSize, 90, 'cellSize는 물리 좌표계에 직접 영향을 주므로 PRD 표 값을 지켜야 한다')
  assert.equal(getRandomSizeById('mini').rows, 5)
  assert.equal(getRandomSizeById('mini').cols, 5)
  assert.equal(getRandomSizeById('mini').cellSize, 72)
  // 새로고침 복원(SimulatorPage.restoreUiSettings)이 저장된 sizeId를 그대로 되찾는 것도
  // 결국 getRandomSizeById가 폴백하지 않고 정확히 그 항목을 찾아주는가로 귀결된다.
  assert.equal(getRandomSizeById('tiny').id, 'tiny', '없는 id로 취급돼 기본값으로 폴백하면 안 된다')
  assert.equal(getRandomSizeById('mini').id, 'mini')
})

test('F2: tiny/mini 랜덤 미로는 여러 시드에서 항상 100% 연결이고 시작->도착 경로가 있다', () => {
  // generateRandomMaze는 시드를 받지 않는 API(랜덤 모드는 원래 매번 다르게 나와야 함)라,
  // 재현성이 필요한 이 테스트는 presetMazes.js와 같은 관례(구조 시드 + braiding 시드 분리)로
  // generateDfsMaze + braidMaze(0.15)를 직접 재현한다 - mazeCatalog.js의 SMALL_MAZE_BRAID_RATIO와
  // 반드시 같은 값(0.15)을 써야 실제 동작을 검증하는 테스트가 된다.
  for (const id of ['tiny', 'mini']) {
    const size = getRandomSizeById(id)
    for (let seed = 1; seed <= 15; seed++) {
      const maze = generateDfsMaze({ ...size, seed })
      braidMaze(maze, createSeededRandom(seed + 10_000), 0.15)
      assert.equal(bfsReachableCount(maze), size.rows * size.cols, `${id} seed=${seed}: 100% 연결`)
      assert.ok(bfsStartToGoalReachable(maze), `${id} seed=${seed}: 시작->도착 경로 존재`)
    }
  }
})

test('F2: generateRandomMaze는 tiny/mini에서만 braiding하고, 기존 8x8 이상 크기는 손대지 않는다', () => {
  // "동작을 바꾸면 안 된다"는 제약을 구조 비교 대신 "braiding 난수 호출 여부"로 기계적으로 확인한다.
  // (구조 비교가 어려운 이유: 랜덤 모드는 시드가 없어 같은 입력에도 매번 다른 미로가 나온다.)
  for (const size of RANDOM_SIZE_OPTIONS) {
    let braidRandomCalls = 0
    const spyRandom = () => {
      braidRandomCalls += 1
      return Math.random()
    }
    generateRandomMaze(size, { random: spyRandom })

    if (size.rows <= 5) {
      assert.ok(braidRandomCalls > 0, `${size.id}(rows<=5)는 braiding을 적용해야 한다`)
    } else {
      assert.equal(braidRandomCalls, 0, `${size.id}(rows>5)는 지금까지처럼 braiding을 적용하면 안 된다`)
    }
  }
})

test('startFacing(8일차 개선 #1): 동쪽이 열려 있으면 각도 0(동쪽)을 고른다', () => {
  const maze = new Maze({ rows: 2, cols: 2, cellSize: 40 })
  maze.removeWallBetween(0, 0, 'E')
  maze.removeWallBetween(0, 0, 'S')
  assert.equal(getStartFacingAngle(maze), 0)
})

test('startFacing(8일차 개선 #1): 동쪽이 막히고 남쪽만 열려 있으면 남쪽(PI/2)을 고른다', () => {
  const maze = new Maze({ rows: 2, cols: 2, cellSize: 40 })
  maze.removeWallBetween(0, 0, 'S')
  assert.equal(getStartFacingAngle(maze), Math.PI / 2)
})

test('startFacing(8일차 개선 #1): 동/남쪽이 막히고 서쪽만 열려 있으면 서쪽(PI)을 고른다', () => {
  const maze = new Maze({ rows: 1, cols: 2, cellSize: 40, start: { row: 0, col: 1 }, goal: { row: 0, col: 0 } })
  maze.removeWallBetween(0, 1, 'W')
  assert.equal(getStartFacingAngle(maze), Math.PI)
})

test('startFacing(8일차 개선 #1): 북쪽만 열려 있으면 북쪽(-PI/2)을 고른다', () => {
  const maze = new Maze({ rows: 2, cols: 1, cellSize: 40, start: { row: 1, col: 0 }, goal: { row: 0, col: 0 } })
  maze.removeWallBetween(1, 0, 'N')
  assert.equal(getStartFacingAngle(maze), -Math.PI / 2)
})

test('startFacing(8일차 개선 #1): 실제 프리셋들의 시작 셀은 항상 열린 방향으로 초기 각도를 얻는다', () => {
  for (const preset of PRESETS) {
    const maze = preset.build()
    const angle = getStartFacingAngle(maze)
    const cell = maze.getCell(maze.start.row, maze.start.col)
    const openDirs = ['N', 'E', 'S', 'W'].filter((d) => !cell[d])
    assert.ok(openDirs.length > 0, `프리셋 "${preset.id}" 시작 셀은 최소 한 방향 열려 있어야 함`)
    assert.ok([0, Math.PI / 2, Math.PI, -Math.PI / 2].includes(angle))
  }
})

test('wallSegments: getAllWallSegments는 getCellWallSegments를 모든 셀에 대해 합친 것과 같다', () => {
  const maze = createPresetMaze()
  let manual = []
  for (let row = 0; row < maze.rows; row++) {
    for (let col = 0; col < maze.cols; col++) {
      manual = manual.concat(getCellWallSegments(maze, row, col))
    }
  }
  assert.deepEqual(getAllWallSegments(maze), manual)
})

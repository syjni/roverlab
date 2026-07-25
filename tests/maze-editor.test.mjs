import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Maze, DIRECTIONS } from '../src/maze/Maze.js'
import { getAllWallSegments } from '../src/maze/wallSegments.js'
import { createPresetMaze } from '../src/maze/presetMazes.js'
import { generateDfsMaze } from '../src/maze/generateMaze.js'
import { checkCollision } from '../src/car/collision.js'
import {
  serializeMaze,
  deserializeMaze,
  cloneMaze,
  MAZE_SCHEMA_VERSION,
  MazeDataError,
} from '../src/maze/mazeSerializer.js'
import {
  findMazeProblems,
  isGoalReachable,
  isDrivableMaze,
  findSealedCells,
} from '../src/maze/mazeValidation.js'

// ---------------------------------------------------------------------------
// toggleWall - 대칭성
// ---------------------------------------------------------------------------

test('toggleWall은 양쪽 셀의 공유 벽을 함께 뒤집는다', () => {
  const maze = new Maze({ rows: 3, cols: 3, cellSize: 40 })

  assert.equal(maze.toggleWall(1, 1, 'E'), true)
  assert.equal(maze.hasWall(1, 1, 'E'), false)
  assert.equal(maze.hasWall(1, 2, 'W'), false)

  assert.equal(maze.toggleWall(1, 1, 'E'), true)
  assert.equal(maze.hasWall(1, 1, 'E'), true)
  assert.equal(maze.hasWall(1, 2, 'W'), true)
})

test('toggleWall은 어느 쪽 셀에서 불러도 같은 벽을 가리킨다', () => {
  const maze = new Maze({ rows: 3, cols: 3, cellSize: 40 })

  maze.toggleWall(1, 1, 'S') // (1,1)의 남쪽 = (2,1)의 북쪽
  assert.equal(maze.hasWall(2, 1, 'N'), false)

  maze.toggleWall(2, 1, 'N') // 반대편에서 다시 뒤집으면 원상복구
  assert.equal(maze.hasWall(1, 1, 'S'), true)
})

test('toggleWall은 인접하지 않은 다른 벽을 건드리지 않는다', () => {
  const maze = new Maze({ rows: 3, cols: 3, cellSize: 40 })
  maze.toggleWall(1, 1, 'E')

  for (const dir of ['N', 'S', 'W']) {
    assert.equal(maze.hasWall(1, 1, dir), true, `(1,1)의 ${dir}벽이 함께 바뀌었다`)
  }
  assert.equal(maze.hasWall(0, 0, 'E'), true)
})

test('addWallBetween/removeWallBetween도 대칭으로 동작한다', () => {
  const maze = new Maze({ rows: 2, cols: 2, cellSize: 40 })

  assert.equal(maze.removeWallBetween(0, 0, 'E'), true)
  assert.equal(maze.hasWall(0, 0, 'E'), false)
  assert.equal(maze.hasWall(0, 1, 'W'), false)

  assert.equal(maze.addWallBetween(0, 1, 'W'), true)
  assert.equal(maze.hasWall(0, 0, 'E'), true)
  assert.equal(maze.hasWall(0, 1, 'W'), true)
})

// ---------------------------------------------------------------------------
// toggleWall - 외곽 경계 보호 (이 파일에서 가장 중요한 불변식)
// ---------------------------------------------------------------------------

test('바깥 경계 벽은 토글되지 않고 false를 반환한다', () => {
  const maze = new Maze({ rows: 3, cols: 3, cellSize: 40 })

  const boundaryCases = [
    [0, 1, 'N'],
    [2, 1, 'S'],
    [1, 0, 'W'],
    [1, 2, 'E'],
    [0, 0, 'N'],
    [0, 0, 'W'],
    [2, 2, 'S'],
    [2, 2, 'E'],
  ]

  for (const [row, col, dir] of boundaryCases) {
    assert.equal(maze.isBoundary(row, col, dir), true, `(${row},${col},${dir})가 경계로 인식되지 않았다`)
    assert.equal(maze.toggleWall(row, col, dir), false, `(${row},${col},${dir})가 토글되었다`)
    assert.equal(maze.hasWall(row, col, dir), true, `(${row},${col},${dir}) 경계 벽이 사라졌다`)
  }
})

test('내부 벽은 경계로 인식되지 않는다', () => {
  const maze = new Maze({ rows: 3, cols: 3, cellSize: 40 })
  assert.equal(maze.isBoundary(1, 1, 'N'), false)
  assert.equal(maze.isBoundary(1, 1, 'E'), false)
  assert.equal(maze.isBoundary(0, 0, 'E'), false)
  assert.equal(maze.isBoundary(0, 0, 'S'), false)
})

test('범위 밖 좌표나 잘못된 방향은 조용히 무시된다', () => {
  const maze = new Maze({ rows: 3, cols: 3, cellSize: 40 })
  assert.equal(maze.toggleWall(-1, 0, 'E'), false)
  assert.equal(maze.toggleWall(0, 99, 'E'), false)
  assert.equal(maze.toggleWall(1, 1, 'X'), false)
  assert.equal(maze.toggleWall(1, 1, undefined), false)
})

test('경계를 아무리 토글해도 외곽 벽 선분 수가 그대로다 (센서 레이가 새지 않는다)', () => {
  // 외곽 선분이 하나라도 사라지면 센서 레이캐스팅이 아무것도 맞히지 못해
  // 사용자 drive(sensor) 코드에 쓰레기 거리값이 들어간다.
  const maze = generateDfsMaze({ rows: 5, cols: 5, cellSize: 40, seed: 7 })
  const before = getAllWallSegments(maze).length

  for (let col = 0; col < maze.cols; col++) {
    maze.toggleWall(0, col, 'N')
    maze.toggleWall(maze.rows - 1, col, 'S')
  }
  for (let row = 0; row < maze.rows; row++) {
    maze.toggleWall(row, 0, 'W')
    maze.toggleWall(row, maze.cols - 1, 'E')
  }

  assert.equal(getAllWallSegments(maze).length, before)
})

// ---------------------------------------------------------------------------
// 완료 조건: 같은 인스턴스를 참조하므로 충돌/센서에 별도 동기화 없이 반영된다
// ---------------------------------------------------------------------------

test('벽을 토글하면 충돌 판정에 별도 동기화 없이 즉시 반영된다', () => {
  const maze = new Maze({ rows: 3, cols: 3, cellSize: 100 })
  // (1,1)과 (1,2) 사이 벽 위의 점. 반지름을 작게 잡아 그 벽에만 걸리게 한다.
  const x = 200 // (1,1)의 동쪽 경계
  const y = 150 // 셀 세로 중앙
  const radius = 5

  assert.equal(checkCollision(maze, x, y, radius), true, '벽이 있는데 충돌하지 않았다')

  maze.toggleWall(1, 1, 'E')
  assert.equal(checkCollision(maze, x, y, radius), false, '벽을 없앴는데 여전히 충돌한다')

  maze.toggleWall(1, 1, 'E')
  assert.equal(checkCollision(maze, x, y, radius), true, '벽을 되살렸는데 충돌하지 않는다')
})

test('벽을 토글하면 벽 선분 목록이 양쪽 셀에서 함께 바뀐다', () => {
  const maze = new Maze({ rows: 3, cols: 3, cellSize: 40 })
  const before = getAllWallSegments(maze).length

  maze.toggleWall(1, 1, 'E')
  // 공유 벽이므로 (1,1)의 E와 (1,2)의 W, 즉 선분 2개가 함께 사라진다.
  assert.equal(getAllWallSegments(maze).length, before - 2)
})

// ---------------------------------------------------------------------------
// setStart / setGoal
// ---------------------------------------------------------------------------

test('setStart/setGoal은 출발점과 도착점을 옮긴다', () => {
  const maze = new Maze({ rows: 4, cols: 4, cellSize: 40 })

  assert.equal(maze.setStart(1, 2), true)
  assert.deepEqual(maze.start, { row: 1, col: 2 })
  assert.equal(maze.isStart(1, 2), true)

  assert.equal(maze.setGoal(2, 1), true)
  assert.deepEqual(maze.goal, { row: 2, col: 1 })
})

test('start와 goal을 같은 칸으로 만들 수 없다 (0초 완주 방지)', () => {
  const maze = new Maze({ rows: 4, cols: 4, cellSize: 40, start: { row: 0, col: 0 }, goal: { row: 3, col: 3 } })

  assert.equal(maze.setStart(3, 3), false)
  assert.deepEqual(maze.start, { row: 0, col: 0 }, '거부됐는데 start가 바뀌었다')

  assert.equal(maze.setGoal(0, 0), false)
  assert.deepEqual(maze.goal, { row: 3, col: 3 }, '거부됐는데 goal이 바뀌었다')
})

test('범위 밖으로는 출발/도착점을 옮길 수 없다', () => {
  const maze = new Maze({ rows: 3, cols: 3, cellSize: 40 })
  assert.equal(maze.setStart(-1, 0), false)
  assert.equal(maze.setStart(0, 3), false)
  assert.equal(maze.setGoal(3, 0), false)
  assert.deepEqual(maze.start, { row: 0, col: 0 })
  assert.deepEqual(maze.goal, { row: 2, col: 2 })
})

test('정수가 아닌 좌표는 거부한다 (문자열 좌표가 start===goal 방어를 우회하던 문제)', () => {
  // inBounds는 >= / < 비교만 해서 '2' 같은 문자열을 통과시키는데, isGoal은 ===라 다른 칸으로
  // 본다. 타입 검사가 없으면 setStart('2','2')가 goal과 같은 칸인데도 통과했다.
  // 게다가 문자열 좌표는 (start.col + 0.5) * cellSize에서 문자열 연결이 되어
  // 차량이 엉뚱한 좌표에 스폰된다. 에디터는 dataset/input에서 좌표를 읽으므로 실제로 겪는다.
  const maze = new Maze({ rows: 3, cols: 3, cellSize: 40, start: { row: 0, col: 0 }, goal: { row: 2, col: 2 } })

  assert.equal(maze.setStart('2', '2'), false, "문자열 '2','2'가 goal과 같은 칸인데 통과했다")
  assert.equal(maze.setStart('1', '1'), false)
  assert.equal(maze.setGoal('1', '1'), false)
  assert.equal(maze.setStart(1.5, 1), false)
  assert.equal(maze.setStart(true, 0), false)
  assert.equal(maze.setStart(null, 0), false)
  assert.equal(maze.setStart(NaN, 0), false)

  assert.deepEqual(maze.start, { row: 0, col: 0 }, '거부됐는데 start가 오염됐다')
  assert.deepEqual(maze.goal, { row: 2, col: 2 })
})

// ---------------------------------------------------------------------------
// 직렬화 왕복
// ---------------------------------------------------------------------------

test('직렬화 왕복: 프리셋 미로가 grid까지 완전히 같다', () => {
  const original = createPresetMaze()
  const restored = deserializeMaze(serializeMaze(original))

  assert.equal(restored.rows, original.rows)
  assert.equal(restored.cols, original.cols)
  assert.equal(restored.cellSize, original.cellSize)
  assert.deepEqual(restored.start, original.start)
  assert.deepEqual(restored.goal, original.goal)

  for (let row = 0; row < original.rows; row++) {
    for (let col = 0; col < original.cols; col++) {
      for (const dir of DIRECTIONS) {
        assert.equal(
          restored.hasWall(row, col, dir),
          original.hasWall(row, col, dir),
          `(${row},${col}) ${dir}벽이 왕복에서 달라졌다`,
        )
      }
    }
  }
})

test('직렬화 왕복: 벽 선분 개수가 정확히 같다 (키 누락이 "벽 없음"으로 새지 않는다)', () => {
  // hasWall은 !!cell[dir]이라 키가 없으면 조용히 "벽 없음"이 된다.
  // grid deep-equal만으로는 이 사고를 못 잡을 수 있어서 선분 수까지 비교한다.
  for (const maze of [createPresetMaze(), generateDfsMaze({ rows: 8, cols: 8, cellSize: 30, seed: 1234 })]) {
    const restored = deserializeMaze(serializeMaze(maze))
    assert.equal(getAllWallSegments(restored).length, getAllWallSegments(maze).length)
  }
})

test('직렬화 왕복: 편집한 미로도 그대로 복원된다', () => {
  const maze = createPresetMaze()

  // 기대값을 원본에서 읽지 않고 직접 못 박는다 - 원본과 비교만 하면 toggleWall이
  // 완전한 no-op이어도 이 테스트가 통과해버린다.
  maze.addWallBetween(1, 1, 'E')
  maze.removeWallBetween(2, 3, 'S')
  maze.setStart(0, 1)
  maze.setGoal(4, 4)

  const restored = deserializeMaze(serializeMaze(maze))
  assert.equal(restored.hasWall(1, 1, 'E'), true)
  assert.equal(restored.hasWall(1, 2, 'W'), true, '대칭 벽이 왕복에서 깨졌다')
  assert.equal(restored.hasWall(2, 3, 'S'), false)
  assert.equal(restored.hasWall(3, 3, 'N'), false, '대칭 벽이 왕복에서 깨졌다')
  assert.deepEqual(restored.start, { row: 0, col: 1 })
  assert.deepEqual(restored.goal, { row: 4, col: 4 })
})

test('역직렬화는 입력 data의 start/goal 객체를 공유하지 않는다', () => {
  const data = serializeMaze(createPresetMaze())
  const a = deserializeMaze(data)
  const b = deserializeMaze(data)

  assert.notEqual(a.start, b.start, '두 Maze가 같은 start 객체를 공유한다')
  a.start.row = 99
  assert.notEqual(b.start.row, 99)
  assert.notEqual(data.start.row, 99, '입력 data가 오염됐다')
})

test('grid가 배열이 아니거나 행이 문자열이 아니면 던진다', () => {
  const valid = serializeMaze(createPresetMaze())
  const withGrid = (grid) => ({ ...JSON.parse(JSON.stringify(valid)), grid })

  assert.throws(() => deserializeMaze(withGrid('ffffff')), MazeDataError)
  assert.throws(() => deserializeMaze(withGrid(null)), MazeDataError)
  assert.throws(() => deserializeMaze(withGrid([1, 2, 3, 4, 5, 6])), MazeDataError)
})

test('cloneMaze는 cellSize와 start/goal 객체 독립성까지 보존한다', () => {
  const original = createPresetMaze()
  const copy = cloneMaze(original)

  assert.equal(copy.cellSize, original.cellSize)
  assert.deepEqual(copy.start, original.start)
  assert.notEqual(copy.start, original.start, 'start 객체가 공유되고 있다')
  assert.notEqual(copy.grid, original.grid)
  assert.notEqual(copy.grid[0][0], original.grid[0][0], '셀 객체가 공유되고 있다')
})

test('직렬화 결과는 JSON 왕복(localStorage 경로)을 견딘다', () => {
  const maze = createPresetMaze()
  const restored = deserializeMaze(JSON.parse(JSON.stringify(serializeMaze(maze))))
  assert.equal(getAllWallSegments(restored).length, getAllWallSegments(maze).length)
})

test('visited는 저장되지 않고, 복원된 셀은 항상 visited:false를 갖는다', () => {
  const maze = createPresetMaze()
  maze.grid[0][0].visited = true

  const data = serializeMaze(maze)
  assert.equal(JSON.stringify(data).includes('visited'), false)
  assert.equal(deserializeMaze(data).grid[0][0].visited, false)
})

test('cloneMaze는 원본과 독립적인 깊은 복사본을 만든다', () => {
  const original = createPresetMaze()
  const copy = cloneMaze(original)

  copy.toggleWall(1, 1, 'E')
  assert.notEqual(copy.hasWall(1, 1, 'E'), original.hasWall(1, 1, 'E'))
  copy.setStart(1, 0)
  assert.deepEqual(original.start, { row: 0, col: 0 })
})

test('grid는 행당 한 줄의 16진수 문자열이다 (localStorage 용량 절약)', () => {
  const data = serializeMaze(new Maze({ rows: 3, cols: 3, cellSize: 40 }))
  assert.equal(data.version, MAZE_SCHEMA_VERSION)
  assert.equal(data.grid.length, 3)
  // 사방이 막힌 기본 셀 = N|E|S|W = 15 = 'f'
  assert.deepEqual(data.grid, ['fff', 'fff', 'fff'])
})

// ---------------------------------------------------------------------------
// 역직렬화 방어 - 손상된 데이터는 조용히 통과하지 않고 던진다
// ---------------------------------------------------------------------------

test('손상된 데이터는 MazeDataError로 던진다', () => {
  const valid = serializeMaze(createPresetMaze())
  const broken = (mutate) => {
    const copy = JSON.parse(JSON.stringify(valid))
    mutate(copy)
    return copy
  }

  const cases = [
    ['null', null],
    ['버전 없음', broken((d) => delete d.version)],
    ['모르는 버전', broken((d) => (d.version = 99))],
    ['rows 0', broken((d) => (d.rows = 0))],
    ['cellSize 음수', broken((d) => (d.cellSize = -10))],
    ['grid 행 수 부족', broken((d) => d.grid.pop())],
    ['grid 행 길이 불일치', broken((d) => (d.grid[0] = d.grid[0].slice(1)))],
    ['16진수 아닌 문자', broken((d) => (d.grid[1] = 'z' + d.grid[1].slice(1)))],
    ['start 범위 밖', broken((d) => (d.start = { row: 99, col: 0 }))],
    ['goal 좌표 누락', broken((d) => (d.goal = { row: 1 }))],
    ['start === goal', broken((d) => (d.goal = { ...d.start }))],
  ]

  for (const [label, data] of cases) {
    assert.throws(() => deserializeMaze(data), MazeDataError, `"${label}"이 통과했다`)
  }
})

test('벽 대칭성이 깨진 데이터는 던진다', () => {
  const data = serializeMaze(new Maze({ rows: 2, cols: 2, cellSize: 40 }))
  // (0,0)의 E벽(비트 2)만 지우고 (0,1)의 W벽(비트 8)은 그대로 둔다 -> 비대칭
  data.grid[0] = (15 & ~2).toString(16) + data.grid[0][1]
  assert.throws(() => deserializeMaze(data), MazeDataError)
})

test('바깥 경계가 열린 데이터는 던진다', () => {
  const data = serializeMaze(new Maze({ rows: 2, cols: 2, cellSize: 40 }))
  // (0,0)의 N벽(비트 1)을 지운다 -> 북쪽 바깥 경계가 열림
  data.grid[0] = (15 & ~1).toString(16) + data.grid[0][1]
  assert.throws(() => deserializeMaze(data), MazeDataError)
})

// ---------------------------------------------------------------------------
// 편집된 미로의 주행 가능성 검사
// ---------------------------------------------------------------------------

test('프리셋 미로는 도착점에 도달할 수 있고 문제가 없다', () => {
  const maze = createPresetMaze()
  assert.equal(isGoalReachable(maze), true)
  assert.deepEqual(findMazeProblems(maze), [])
  assert.equal(isDrivableMaze(maze), true)
})

test('도착점을 벽으로 완전히 둘러싸면 goal-unreachable로 잡힌다', () => {
  const maze = createPresetMaze()
  const { row, col } = maze.goal
  for (const dir of DIRECTIONS) maze.addWallBetween(row, col, dir)

  assert.equal(isGoalReachable(maze), false)
  assert.equal(
    findMazeProblems(maze).some((p) => p.code === 'goal-unreachable'),
    true,
  )
  assert.equal(isDrivableMaze(maze), false)
})

test('출발점을 벽으로 둘러싸면 start-sealed로 잡힌다', () => {
  const maze = createPresetMaze()
  const { row, col } = maze.start
  for (const dir of DIRECTIONS) maze.addWallBetween(row, col, dir)

  const codes = findMazeProblems(maze).map((p) => p.code)
  assert.equal(codes.includes('start-sealed'), true)
  // 프리셋 시드가 바뀌면 이웃 셀도 함께 고립될 수 있으므로 "포함"만 확인한다.
  assert.equal(
    findSealedCells(maze).some((cell) => cell.row === row && cell.col === col),
    true,
  )
})

test('start === goal인 미로는 주행 가능으로 통과되지 않는다', () => {
  // Maze.setStart와 deserializeMaze가 각각 이걸 막지만, 그 방어선을 우회해 만들어진
  // Maze 인스턴스(직접 조립 등)가 "주행 시작 직전 최종 게이트"까지 새어나가면 안 된다.
  const maze = createPresetMaze()
  maze.goal = { row: maze.start.row, col: maze.start.col }

  assert.equal(isGoalReachable(maze), true, 'BFS 자체는 같은 칸을 도달 가능으로 본다')
  assert.equal(
    findMazeProblems(maze).some((p) => p.code === 'start-equals-goal'),
    true,
  )
  assert.equal(isDrivableMaze(maze), false, '0초 완주 미로가 주행 가능으로 통과했다')
})

test('기본 생성된 미로(전부 벽)는 모든 셀이 고립 셀이다', () => {
  const maze = new Maze({ rows: 3, cols: 3, cellSize: 40 })
  assert.equal(findSealedCells(maze).length, 9)
  assert.equal(isDrivableMaze(maze), false)
})

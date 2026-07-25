import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { Maze } from '../src/maze/Maze.js'
import { generateDfsMaze } from '../src/maze/generateMaze.js'
import { computeStageLayout } from '../src/ui/canvasFit.js'
import {
  MAZE_TOOLS,
  DEFAULT_MAZE_TOOL,
  normalizeMazeTool,
  isKnownMazeTool,
  canvasPointToMazePoint,
  locateMazeCell,
  pickNearestWallDirection,
  resolveMazeEdit,
  applyMazeEdit,
  describeMazeEdit,
  describeMazeEditRejection,
  assertMazeToolCoverage,
} from '../src/ui/mazeEditing.js'

// ---------------------------------------------------------------------------
// 도구 목록
// ---------------------------------------------------------------------------

test('기본 도구는 편집 꺼짐이다 (클릭이 실수로 미로를 바꾸지 않게)', () => {
  assert.equal(DEFAULT_MAZE_TOOL, 'none')
  assert.ok(MAZE_TOOLS.includes('none'))
})

test('모르는 도구 값은 편집 꺼짐으로 폴백한다', () => {
  assert.equal(isKnownMazeTool('wall'), true)
  assert.equal(isKnownMazeTool('paint'), false)
  assert.equal(normalizeMazeTool('paint'), 'none')
  assert.equal(normalizeMazeTool(undefined), 'none')
  assert.equal(normalizeMazeTool(''), 'none')
})

test('index.html의 도구 버튼과 MAZE_TOOLS가 일치한다', () => {
  const html = readFileSync(fileURLToPath(new URL('../index.html', import.meta.url)), 'utf8')
  const wired = [...html.matchAll(/data-maze-tool="([^"]*)"/g)].map((m) => m[1])

  assert.ok(wired.length > 0, 'index.html에 [data-maze-tool] 버튼이 하나도 없다')
  assert.deepEqual(wired.slice().sort(), MAZE_TOOLS.slice().sort())
  assert.doesNotThrow(() => assertMazeToolCoverage(wired))
})

test('도구 배선이 어긋나면 던진다', () => {
  assert.throws(() => assertMazeToolCoverage(['none', 'wall']), /버튼 없는 도구/)
  assert.throws(() => assertMazeToolCoverage([...MAZE_TOOLS, 'paint']), /없는 도구: paint/)
})

// ---------------------------------------------------------------------------
// 좌표 역변환 - 이 태스크에서 가장 틀리기 쉬운 곳
// ---------------------------------------------------------------------------

test('CSS 픽셀 좌표를 미로 좌표로 되돌린다', () => {
  const point = canvasPointToMazePoint({
    offsetX: 50,
    offsetY: 25,
    rectWidth: 200, // 미로 400px가 화면에 200px로 축소돼 있다 (cssScale 0.5)
    rectHeight: 200,
    mazePixelWidth: 400,
    mazePixelHeight: 400,
  })
  assert.deepEqual(point, { x: 100, y: 50 })
})

test('devicePixelRatio가 얼마든 rect 기준이면 좌표가 흔들리지 않는다', () => {
  // canvasFit이 실제로 만드는 레이아웃을 그대로 써서 검증한다.
  // canvas.width(물리 픽셀)로 나누면 dpr 2에서 정확히 2배 어긋난다 - 그 실수를 여기서 잡는다.
  const maze = generateDfsMaze({ rows: 16, cols: 16, cellSize: 26, seed: 7 })
  const clickAt = { x: 3.5 * 26, y: 5.5 * 26 } // (5,3) 칸의 중앙

  for (const dpr of [1, 2, 3]) {
    const layout = computeStageLayout({
      availableWidth: 620,
      availableHeight: 540,
      mazePixelWidth: maze.pixelWidth,
      mazePixelHeight: maze.pixelHeight,
      dpr,
    })

    const point = canvasPointToMazePoint({
      offsetX: clickAt.x * layout.cssScale,
      offsetY: clickAt.y * layout.cssScale,
      rectWidth: layout.cssCanvasWidth,
      rectHeight: layout.cssCanvasHeight,
      mazePixelWidth: maze.pixelWidth,
      mazePixelHeight: maze.pixelHeight,
    })

    const cell = locateMazeCell({ x: point.x, y: point.y, cellSize: maze.cellSize, rows: maze.rows, cols: maze.cols })
    assert.deepEqual({ row: cell.row, col: cell.col }, { row: 5, col: 3 }, `dpr ${dpr}에서 셀이 어긋났다`)
  }
})

test('rect가 0이면(코드 탭에서 display:none) null을 반환한다 - 0으로 나누지 않는다', () => {
  assert.equal(
    canvasPointToMazePoint({
      offsetX: 10,
      offsetY: 10,
      rectWidth: 0,
      rectHeight: 0,
      mazePixelWidth: 400,
      mazePixelHeight: 400,
    }),
    null,
  )
})

test('좌표 값이 비정상이면 null을 반환한다', () => {
  const base = { offsetX: 10, offsetY: 10, rectWidth: 200, rectHeight: 200, mazePixelWidth: 400, mazePixelHeight: 400 }
  assert.equal(canvasPointToMazePoint({ ...base, offsetX: Number.NaN }), null)
  assert.equal(canvasPointToMazePoint({ ...base, rectWidth: Number.POSITIVE_INFINITY }), null)
  assert.equal(canvasPointToMazePoint({ ...base, mazePixelWidth: 0 }), null)
  assert.equal(canvasPointToMazePoint({ ...base, offsetY: undefined }), null)
})

test('미로 밖 좌표는 셀이 없다', () => {
  const size = { cellSize: 40, rows: 3, cols: 3 }
  assert.equal(locateMazeCell({ x: -1, y: 10, ...size }), null)
  assert.equal(locateMazeCell({ x: 10, y: -0.5, ...size }), null)
  assert.equal(locateMazeCell({ x: 120, y: 10, ...size }), null) // 3 * 40 = 120은 이미 밖
  assert.equal(locateMazeCell({ x: 10, y: 119.9, ...size }).row, 2)
})

test('셀 좌표와 셀 안 상대 위치를 함께 돌려준다', () => {
  const cell = locateMazeCell({ x: 95, y: 50, cellSize: 40, rows: 3, cols: 3 })
  assert.equal(cell.row, 1)
  assert.equal(cell.col, 2)
  assert.ok(Math.abs(cell.fx - 0.375) < 1e-9)
  assert.ok(Math.abs(cell.fy - 0.25) < 1e-9)
})

// ---------------------------------------------------------------------------
// 셀 안 어디를 눌렀는지 → 어느 벽인지
// ---------------------------------------------------------------------------

test('셀을 네 삼각형으로 나눠 가장 가까운 변을 고른다', () => {
  assert.equal(pickNearestWallDirection(0.5, 0.05), 'N')
  assert.equal(pickNearestWallDirection(0.5, 0.95), 'S')
  assert.equal(pickNearestWallDirection(0.05, 0.5), 'W')
  assert.equal(pickNearestWallDirection(0.95, 0.5), 'E')
})

test('경계 바로 안쪽(1px 수준)에서도 의도한 변이 잡힌다', () => {
  // cellSize 26에서 1px = 0.038. 히트존을 20%로 잡는 방식이라면 잡히지 않는 위치들이다.
  assert.equal(pickNearestWallDirection(0.5, 0.038), 'N')
  assert.equal(pickNearestWallDirection(0.962, 0.5), 'E')
})

test('동률(셀 중앙·대각선)은 결정론적으로 정해진다', () => {
  assert.equal(pickNearestWallDirection(0.5, 0.5), 'N')
  assert.equal(pickNearestWallDirection(0.25, 0.25), 'N') // N과 W가 동률
  assert.equal(pickNearestWallDirection(0.25, 0.75), 'S') // S와 W가 동률
})

// ---------------------------------------------------------------------------
// resolveMazeEdit / applyMazeEdit
// ---------------------------------------------------------------------------

function walledMaze() {
  return new Maze({ rows: 4, cols: 4, cellSize: 40 })
}

test('편집이 꺼져 있으면 어떤 클릭도 아무 일을 하지 않는다', () => {
  const maze = walledMaze()
  assert.equal(resolveMazeEdit({ maze, tool: 'none', x: 50, y: 50 }), null)
  assert.equal(resolveMazeEdit({ maze, tool: '오타', x: 50, y: 50 }), null)
})

test('미로 밖을 클릭하면 null (편집으로 취급하지 않는다)', () => {
  const maze = walledMaze()
  assert.equal(resolveMazeEdit({ maze, tool: 'wall', x: 999, y: 50 }), null)
})

test('벽 지우기는 클릭한 칸에서 가장 가까운 벽을 없앤다 (양쪽 셀 대칭)', () => {
  const maze = walledMaze()
  // (1,1) 칸의 동쪽 변 근처
  const edit = resolveMazeEdit({ maze, tool: 'erase', x: 40 + 39, y: 40 + 20 })
  assert.deepEqual(edit, { type: 'wall', row: 1, col: 1, direction: 'E', hasWall: false })

  assert.equal(applyMazeEdit(maze, edit), true)
  assert.equal(maze.hasWall(1, 1, 'E'), false)
  assert.equal(maze.hasWall(1, 2, 'W'), false, '이웃 셀의 짝 벽도 함께 없어져야 한다')
})

test('같은 편집을 두 번 적용하면 두 번째는 false (편집됨 표시가 헛되게 켜지지 않는다)', () => {
  const maze = walledMaze()
  const edit = resolveMazeEdit({ maze, tool: 'erase', x: 79, y: 60 })
  assert.equal(applyMazeEdit(maze, edit), true)
  assert.equal(applyMazeEdit(maze, edit), false)
})

test('벽 그리기는 다시 벽을 세운다', () => {
  const maze = walledMaze()
  maze.removeWallBetween(1, 1, 'S')
  const edit = resolveMazeEdit({ maze, tool: 'wall', x: 60, y: 40 + 39 })
  assert.deepEqual(edit, { type: 'wall', row: 1, col: 1, direction: 'S', hasWall: true })
  assert.equal(applyMazeEdit(maze, edit), true)
  assert.equal(maze.hasWall(1, 1, 'S'), true)
  assert.equal(maze.hasWall(2, 1, 'N'), true)
})

test('외곽 경계 클릭은 거부한다 (열리면 화면과 충돌 판정이 어긋난다)', () => {
  const maze = walledMaze()
  const edit = resolveMazeEdit({ maze, tool: 'erase', x: 20, y: 1 }) // (0,0)의 북쪽 = 외곽
  assert.equal(edit.type, 'rejected')
  assert.equal(edit.reason, 'boundary')
  assert.equal(applyMazeEdit(maze, edit), false)
  assert.equal(maze.hasWall(0, 0, 'N'), true)
  assert.match(describeMazeEditRejection(edit.reason), /바깥 경계/)
})

test('출발점/도착점을 옮긴다', () => {
  const maze = walledMaze()
  const startEdit = resolveMazeEdit({ maze, tool: 'start', x: 60, y: 60 })
  assert.deepEqual(startEdit, { type: 'start', row: 1, col: 1 })
  assert.equal(applyMazeEdit(maze, startEdit), true)
  assert.deepEqual(maze.start, { row: 1, col: 1 })

  const goalEdit = resolveMazeEdit({ maze, tool: 'goal', x: 20, y: 20 })
  assert.equal(applyMazeEdit(maze, goalEdit), true)
  assert.deepEqual(maze.goal, { row: 0, col: 0 })
})

test('출발점을 도착점 위에 놓으려 하면 거부한다 (0초 완주 방어)', () => {
  const maze = walledMaze() // goal = (3,3)
  const edit = resolveMazeEdit({ maze, tool: 'start', x: 3 * 40 + 20, y: 3 * 40 + 20 })
  assert.equal(edit.type, 'rejected')
  assert.equal(edit.reason, 'start-equals-goal')
  assert.deepEqual(maze.start, { row: 0, col: 0 })

  const goalEdit = resolveMazeEdit({ maze, tool: 'goal', x: 20, y: 20 })
  assert.equal(goalEdit.type, 'rejected')
  assert.equal(goalEdit.reason, 'goal-equals-start')
})

test('이미 그 칸이 출발점이면 변화 없음으로 본다', () => {
  const maze = walledMaze()
  const edit = resolveMazeEdit({ maze, tool: 'start', x: 20, y: 20 })
  assert.equal(applyMazeEdit(maze, edit), false)
})

test('편집 결과 문구에 좌표와 방향이 들어간다', () => {
  assert.match(describeMazeEdit({ type: 'wall', row: 1, col: 2, direction: 'E', hasWall: true }), /1, 2.*E/)
  assert.match(describeMazeEdit({ type: 'start', row: 0, col: 0 }), /출발점/)
  assert.match(describeMazeEdit({ type: 'goal', row: 2, col: 2 }), /도착점/)
  assert.equal(describeMazeEdit(null), '')
})

// ---------------------------------------------------------------------------
// 클릭 → 편집 전체 경로 (좌표 변환까지 묶어서)
// ---------------------------------------------------------------------------

test('화면 클릭 한 번이 의도한 벽 하나만 바꾼다 (축소 배율 + 레티나)', () => {
  const maze = generateDfsMaze({ rows: 12, cols: 12, cellSize: 32, seed: 99 })
  const layout = computeStageLayout({
    availableWidth: 500,
    availableHeight: 500,
    mazePixelWidth: maze.pixelWidth,
    mazePixelHeight: maze.pixelHeight,
    dpr: 2,
  })

  // (4,6) 칸의 남쪽 변 근처를 화면에서 클릭했다고 가정
  const mazeX = (6 + 0.5) * 32
  const mazeY = (4 + 0.97) * 32
  const point = canvasPointToMazePoint({
    offsetX: mazeX * layout.cssScale,
    offsetY: mazeY * layout.cssScale,
    rectWidth: layout.cssCanvasWidth,
    rectHeight: layout.cssCanvasHeight,
    mazePixelWidth: maze.pixelWidth,
    mazePixelHeight: maze.pixelHeight,
  })

  const edit = resolveMazeEdit({ maze, tool: 'wall', x: point.x, y: point.y })
  assert.deepEqual({ row: edit.row, col: edit.col, direction: edit.direction }, { row: 4, col: 6, direction: 'S' })
})

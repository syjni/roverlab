/**
 * 미로 편집(캔버스 클릭 → 벽/출발/도착 변경)의 순수 로직.
 *
 * DOM도 캔버스도 모른다 - 좌표 숫자와 Maze 인스턴스만 다룬다. 그래서 "경계 근처를 클릭하면
 * 어느 벽이 잡히는가", "레티나 화면에서 좌표가 어긋나지 않는가" 같은 가장 틀리기 쉬운 부분을
 * Node 테스트로 고정할 수 있다(canvasFit.computeStageLayout과 같은 방식).
 *
 * ## 좌표계가 세 개다 - 여기서 확실히 구분한다
 *  1. 클라이언트 좌표: 마우스 이벤트의 clientX/clientY (viewport 기준)
 *  2. CSS 픽셀 좌표: 캔버스 좌상단 기준 (clientX - rect.left)
 *  3. 미로 좌표: 렌더러/엔진이 쓰는 좌표 (0 ~ maze.pixelWidth)
 *
 * 2 → 3 변환에 쓸 배율은 **`rect.width` 기준**이다. `canvas.width`는 devicePixelRatio가
 * 곱해진 물리 픽셀이라 레티나에서 정확히 2배 어긋난다(canvasFit.js의 scale = cssScale × dpr).
 * 코드 탭에 있는 동안 `.maze-stage`는 display:none이라 rect가 0이 되므로 0으로 나누기도
 * 반드시 막아야 한다 - 그 경우 이 모듈은 null을 반환하고, 호출부는 클릭을 무시하면 된다.
 */

/**
 * 편집 도구 목록. 'none'(편집 끄기)이 기본값인 이유: 도구가 항상 켜져 있으면 미로를 보려고
 * 누른 클릭이 조용히 벽을 바꿔버린다. 편집은 사용자가 명시적으로 켜는 모드여야 한다.
 *
 * index.html의 `[data-maze-tool]` 값과 반드시 일치해야 한다(테스트로 강제).
 */
export const MAZE_TOOLS = ['none', 'wall', 'erase', 'start', 'goal']

export const DEFAULT_MAZE_TOOL = 'none'

/** 도구별 짧은 이름 (상태 문구 조립용). */
export const MAZE_TOOL_LABEL = {
  none: '편집 끄기',
  wall: '벽 그리기',
  erase: '벽 지우기',
  start: '출발점 지정',
  goal: '도착점 지정',
}

export function isKnownMazeTool(tool) {
  return MAZE_TOOLS.includes(tool)
}

/** 모르는 도구 값(오래된 저장 설정, 오타)이 들어오면 "편집 꺼짐"으로 되돌린다 - 가장 안전한 폴백. */
export function normalizeMazeTool(tool) {
  return isKnownMazeTool(tool) ? tool : DEFAULT_MAZE_TOOL
}

/** 거부 이유 코드 → 사용자에게 보여줄 문구. */
export const EDIT_REJECTION_MESSAGE = {
  boundary: '미로 바깥 경계는 바꿀 수 없습니다. 여기가 열리면 화면과 충돌 판정이 어긋납니다.',
  'start-equals-goal': '출발점과 도착점을 같은 칸에 둘 수 없습니다.',
  'goal-equals-start': '도착점과 출발점을 같은 칸에 둘 수 없습니다.',
}

export function describeMazeEditRejection(reason) {
  return EDIT_REJECTION_MESSAGE[reason] ?? '이 위치는 편집할 수 없습니다.'
}

/**
 * 캔버스 CSS 픽셀 좌표 → 미로 좌표.
 *
 * @param {{offsetX:number, offsetY:number, rectWidth:number, rectHeight:number,
 *          mazePixelWidth:number, mazePixelHeight:number}} input
 *   offsetX/Y: clientX - rect.left, clientY - rect.top
 *   rectWidth/Height: canvas.getBoundingClientRect()의 크기 (CSS 픽셀)
 * @returns {{x:number, y:number}|null} 좌표를 믿을 수 없으면(rect가 0이거나 값이 비정상) null
 */
export function canvasPointToMazePoint({
  offsetX,
  offsetY,
  rectWidth,
  rectHeight,
  mazePixelWidth,
  mazePixelHeight,
}) {
  const numbers = [offsetX, offsetY, rectWidth, rectHeight, mazePixelWidth, mazePixelHeight]
  if (numbers.some((value) => typeof value !== 'number' || !Number.isFinite(value))) return null
  // 코드 탭(display:none)이나 레이아웃 미확정 상태. 여기서 나누면 Infinity/NaN 좌표가 나온다.
  if (rectWidth <= 0 || rectHeight <= 0) return null
  if (mazePixelWidth <= 0 || mazePixelHeight <= 0) return null

  return {
    x: (offsetX * mazePixelWidth) / rectWidth,
    y: (offsetY * mazePixelHeight) / rectHeight,
  }
}

/**
 * 미로 좌표 → 셀 + 셀 안에서의 상대 위치(0~1).
 *
 * @returns {{row:number, col:number, fx:number, fy:number}|null} 미로 밖이면 null
 */
export function locateMazeCell({ x, y, cellSize, rows, cols }) {
  if (!(cellSize > 0) || !(rows > 0) || !(cols > 0)) return null
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null
  if (x < 0 || y < 0) return null

  const col = Math.floor(x / cellSize)
  const row = Math.floor(y / cellSize)
  if (row >= rows || col >= cols) return null

  return {
    row,
    col,
    fx: x / cellSize - col,
    fy: y / cellSize - row,
  }
}

/**
 * 셀 안의 상대 위치 → 가장 가까운 변의 방향.
 *
 * 경계선을 직접 클릭시키지 않는 이유: 16x16 미로의 cellSize는 26이고, 화면 배율까지 걸리면
 * 경계 히트존을 셀의 20%로 잡아도 실제로는 몇 CSS px밖에 안 된다. 그래서 셀을 네 삼각형으로
 * 나눠 "클릭한 지점에서 가장 가까운 변"을 고른다 - 셀 어디를 눌러도 반드시 하나가 잡힌다.
 *
 * 동률(정확히 중앙, 대각선 위)은 N → S → W → E 순으로 결정론적으로 고른다.
 */
export function pickNearestWallDirection(fx, fy) {
  const distances = [
    ['N', fy],
    ['S', 1 - fy],
    ['W', fx],
    ['E', 1 - fx],
  ]

  let best = distances[0]
  for (const candidate of distances.slice(1)) {
    if (candidate[1] < best[1]) best = candidate
  }
  return best[0]
}

/**
 * "이 도구로 이 좌표를 클릭하면 무엇이 바뀌는가"를 계산한다. **미로를 수정하지 않는다.**
 *
 * @param {{maze: import('../maze/Maze.js').Maze, tool: string, x: number, y: number}} input
 * @returns {null
 *   | {type:'wall', row:number, col:number, direction:string, hasWall:boolean}
 *   | {type:'start'|'goal', row:number, col:number}
 *   | {type:'rejected', reason:string, row:number, col:number, direction?:string}}
 *   편집 꺼짐/미로 밖 클릭이면 null (아무 일도 없어야 하는 클릭).
 */
export function resolveMazeEdit({ maze, tool, x, y }) {
  const activeTool = normalizeMazeTool(tool)
  if (activeTool === 'none' || !maze) return null

  const cell = locateMazeCell({ x, y, cellSize: maze.cellSize, rows: maze.rows, cols: maze.cols })
  if (!cell) return null

  const { row, col, fx, fy } = cell

  if (activeTool === 'wall' || activeTool === 'erase') {
    const direction = pickNearestWallDirection(fx, fy)
    // 외곽 경계는 벽 값과 무관하게 collision.js가 항상 충돌로 처리하고, 센서 레이도 여기에
    // 의존한다. 열어주면 "화면상 열려 있는데 차가 멈추는" 상태가 된다.
    if (maze.isBoundary(row, col, direction)) {
      return { type: 'rejected', reason: 'boundary', row, col, direction }
    }
    return { type: 'wall', row, col, direction, hasWall: activeTool === 'wall' }
  }

  if (activeTool === 'start') {
    if (maze.isGoal(row, col)) return { type: 'rejected', reason: 'start-equals-goal', row, col }
    return { type: 'start', row, col }
  }

  // goal
  if (maze.isStart(row, col)) return { type: 'rejected', reason: 'goal-equals-start', row, col }
  return { type: 'goal', row, col }
}

/**
 * resolveMazeEdit의 결과를 실제로 미로에 반영한다.
 *
 * @returns {boolean} 값이 실제로 바뀌었으면 true. 이미 같은 상태였거나(같은 벽을 두 번 그리기)
 *   Maze가 거부했으면 false - 호출부는 이때 "편집됨" 표시나 리셋을 하지 않아야 한다.
 */
export function applyMazeEdit(maze, edit) {
  if (!maze || !edit) return false

  if (edit.type === 'wall') {
    if (maze.hasWall(edit.row, edit.col, edit.direction) === edit.hasWall) return false
    return maze.setWallBetween(edit.row, edit.col, edit.direction, edit.hasWall)
  }

  if (edit.type === 'start') {
    if (maze.isStart(edit.row, edit.col)) return false
    return maze.setStart(edit.row, edit.col)
  }

  if (edit.type === 'goal') {
    if (maze.isGoal(edit.row, edit.col)) return false
    return maze.setGoal(edit.row, edit.col)
  }

  return false
}

/** 반영된 편집 → 상태 문구. */
export function describeMazeEdit(edit) {
  if (!edit) return ''
  if (edit.type === 'wall') {
    const action = edit.hasWall ? '세웠습니다' : '지웠습니다'
    return `(${edit.row}, ${edit.col}) 칸의 ${edit.direction} 벽을 ${action}.`
  }
  if (edit.type === 'start') return `출발점을 (${edit.row}, ${edit.col})로 옮겼습니다.`
  if (edit.type === 'goal') return `도착점을 (${edit.row}, ${edit.col})로 옮겼습니다.`
  return ''
}

/**
 * index.html의 도구 버튼 목록과 MAZE_TOOLS가 갈라지지 않았는지 확인한다.
 * (mazeModes.assertMazeModeCoverage와 같은 역할 - 배선 누락을 마운트 시점에 터뜨린다.)
 *
 * @param {string[]} wiredTools DOM에서 실제로 찾은 data-maze-tool 값 목록
 * @throws {Error} 어느 한쪽이라도 빠지거나 남으면
 */
export function assertMazeToolCoverage(wiredTools) {
  const missing = MAZE_TOOLS.filter((tool) => !wiredTools.includes(tool))
  const stray = wiredTools.filter((tool) => !MAZE_TOOLS.includes(tool))

  const problems = []
  if (missing.length) problems.push(`버튼 없는 도구: ${missing.join(', ')}`)
  if (stray.length) problems.push(`mazeEditing.js에 없는 도구: ${stray.join(', ')}`)

  if (problems.length > 0) {
    throw new Error(`미로 도구 배선이 mazeEditing.js와 어긋났습니다 - ${problems.join(' / ')}`)
  }
}

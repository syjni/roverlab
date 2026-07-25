import { Maze, DIRECTIONS } from './Maze.js'

/**
 * Maze <-> JSON 변환 (스펙 4-3). localStorage 저장/복원에 쓴다.
 *
 * ## 왜 역직렬화가 이렇게 깐깐한가
 *
 * `Maze.hasWall`은 `!!cell[direction]`이다. 즉 **키가 없으면 예외가 아니라 "벽 없음"으로
 * 조용히 통과한다.** 포맷을 조금만 잘못 만들거나 저장된 데이터가 한 글자 깨지면, 에러 대신
 * "벽이 군데군데 사라진 미로"가 나오고 그 상태로 주행/센서/충돌이 전부 돌아간다 - 원인을
 * 찾기가 매우 어렵다.
 *
 * 그래서 이 모듈은 복원할 때 아래를 전부 검사하고, 하나라도 어긋나면 던진다.
 * 호출부(localStorage 로더)가 잡아서 손상된 항목을 버리면 된다.
 *  1. 스키마 버전 / rows / cols / cellSize / start / goal 타입·범위
 *  2. grid 크기와 각 칸의 값 범위 (0~15의 4비트)
 *  3. 인접한 두 셀의 공유 벽이 서로 일치하는지 (대칭성)
 *  4. 바깥 경계의 벽이 전부 살아 있는지 (Maze.setWallBetween 주석 참고)
 *
 * ## grid 포맷
 * 한 셀을 4비트 정수로 표현하고(N=1, E=2, S=4, W=8 - 비트가 켜져 있으면 그쪽에 벽이 있다),
 * 한 행을 16진수 문자열 하나로 이어 붙인다. 16x16 미로가 16줄 x 16글자로 끝나서
 * localStorage에 여러 개를 넣어도 부담이 없다.
 *
 * `visited`는 저장하지 않는다 - DFS 생성 과정에서만 쓰이는 임시 플래그이고,
 * generateMaze가 생성 직후 resetVisited로 이미 초기화한다.
 */

export const MAZE_SCHEMA_VERSION = 1

const WALL_BITS = { N: 1, E: 2, S: 4, W: 8 }

class MazeDataError extends Error {
  constructor(message) {
    super(`미로 데이터가 손상되었습니다: ${message}`)
    this.name = 'MazeDataError'
  }
}

function check(condition, message) {
  if (!condition) throw new MazeDataError(message)
}

function isPositiveInt(value) {
  return Number.isInteger(value) && value > 0
}

function checkPoint(point, rows, cols, name) {
  check(point && typeof point === 'object', `${name}가 없습니다`)
  check(Number.isInteger(point.row) && Number.isInteger(point.col), `${name} 좌표가 정수가 아닙니다`)
  check(
    point.row >= 0 && point.row < rows && point.col >= 0 && point.col < cols,
    `${name}(${point.row}, ${point.col})가 미로 범위(${rows}x${cols}) 밖입니다`,
  )
}

/** 셀 하나를 4비트 정수로. */
function cellToBits(cell) {
  let bits = 0
  for (const dir of DIRECTIONS) {
    if (cell[dir]) bits |= WALL_BITS[dir]
  }
  return bits
}

/**
 * @param {import('./Maze.js').Maze} maze
 * @returns {{version:number, rows:number, cols:number, cellSize:number,
 *            start:{row:number,col:number}, goal:{row:number,col:number}, grid:string[]}}
 */
export function serializeMaze(maze) {
  const grid = []
  for (let row = 0; row < maze.rows; row++) {
    let line = ''
    for (let col = 0; col < maze.cols; col++) {
      line += cellToBits(maze.grid[row][col]).toString(16)
    }
    grid.push(line)
  }

  return {
    version: MAZE_SCHEMA_VERSION,
    rows: maze.rows,
    cols: maze.cols,
    cellSize: maze.cellSize,
    start: { row: maze.start.row, col: maze.start.col },
    goal: { row: maze.goal.row, col: maze.goal.col },
    grid,
  }
}

/**
 * @param {object} data serializeMaze가 만든 형태 (JSON.parse 결과 그대로)
 * @returns {Maze}
 * @throws {MazeDataError} 스키마/범위/대칭성/외곽 경계 중 하나라도 어긋나면
 */
export function deserializeMaze(data) {
  check(data && typeof data === 'object', '객체가 아닙니다')
  check(
    data.version === MAZE_SCHEMA_VERSION,
    `모르는 스키마 버전입니다 (기대: ${MAZE_SCHEMA_VERSION}, 실제: ${data.version})`,
  )

  const { rows, cols, cellSize } = data
  check(isPositiveInt(rows) && isPositiveInt(cols), 'rows/cols가 양의 정수가 아닙니다')
  check(typeof cellSize === 'number' && Number.isFinite(cellSize) && cellSize > 0, 'cellSize가 양수가 아닙니다')

  checkPoint(data.start, rows, cols, 'start')
  checkPoint(data.goal, rows, cols, 'goal')
  check(
    !(data.start.row === data.goal.row && data.start.col === data.goal.col),
    'start와 goal이 같은 칸입니다 (주행이 0초 만에 완주 처리됩니다)',
  )

  check(Array.isArray(data.grid), 'grid가 배열이 아닙니다')
  check(data.grid.length === rows, `grid 행 수가 rows와 다릅니다 (${data.grid.length} != ${rows})`)

  // 1) 각 칸을 벽 객체로 되돌린다. 이 시점에 N/E/S/W 네 키가 항상 채워지므로,
  //    이후 hasWall이 "키 없음 -> 벽 없음"으로 조용히 새는 경로가 사라진다.
  const grid = []
  for (let row = 0; row < rows; row++) {
    const line = data.grid[row]
    check(typeof line === 'string', `grid[${row}]이 문자열이 아닙니다`)
    check(line.length === cols, `grid[${row}] 길이가 cols와 다릅니다 (${line.length} != ${cols})`)

    const cells = []
    for (let col = 0; col < cols; col++) {
      const bits = Number.parseInt(line[col], 16)
      check(Number.isInteger(bits) && bits >= 0 && bits <= 15, `grid[${row}][${col}]="${line[col]}"이 16진수 한 자리가 아닙니다`)
      cells.push({
        N: (bits & WALL_BITS.N) !== 0,
        E: (bits & WALL_BITS.E) !== 0,
        S: (bits & WALL_BITS.S) !== 0,
        W: (bits & WALL_BITS.W) !== 0,
        visited: false,
      })
    }
    grid.push(cells)
  }

  // start/goal은 복사해서 넣는다 - 참조를 그대로 쓰면 같은 data로 두 번 복원했을 때 두 Maze가
  // 같은 객체를 공유하고, 입력 data까지 오염된다.
  const maze = new Maze({
    rows,
    cols,
    cellSize,
    start: { row: data.start.row, col: data.start.col },
    goal: { row: data.goal.row, col: data.goal.col },
    grid,
  })

  // 2) 인접 셀의 공유 벽 대칭성. 어긋나 있으면 차가 어느 셀에 있느냐에 따라 충돌 판정이
  //    달라지는, 재현이 아주 어려운 버그가 된다.
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      if (col + 1 < cols) {
        check(
          maze.hasWall(row, col, 'E') === maze.hasWall(row, col + 1, 'W'),
          `(${row},${col})의 E벽과 (${row},${col + 1})의 W벽이 서로 다릅니다`,
        )
      }
      if (row + 1 < rows) {
        check(
          maze.hasWall(row, col, 'S') === maze.hasWall(row + 1, col, 'N'),
          `(${row},${col})의 S벽과 (${row + 1},${col})의 N벽이 서로 다릅니다`,
        )
      }
    }
  }

  // 3) 바깥 경계는 반드시 막혀 있어야 한다 (Maze.setWallBetween 주석 참고).
  for (let col = 0; col < cols; col++) {
    check(maze.hasWall(0, col, 'N'), `북쪽 바깥 경계 (0,${col})가 열려 있습니다`)
    check(maze.hasWall(rows - 1, col, 'S'), `남쪽 바깥 경계 (${rows - 1},${col})가 열려 있습니다`)
  }
  for (let row = 0; row < rows; row++) {
    check(maze.hasWall(row, 0, 'W'), `서쪽 바깥 경계 (${row},0)가 열려 있습니다`)
    check(maze.hasWall(row, cols - 1, 'E'), `동쪽 바깥 경계 (${row},${cols - 1})가 열려 있습니다`)
  }

  return maze
}

/** 직렬화 왕복으로 미로를 깊은 복사한다 (RunResult의 mazeSnapshot 등에 쓸 수 있다). */
export function cloneMaze(maze) {
  return deserializeMaze(serializeMaze(maze))
}

export { MazeDataError }

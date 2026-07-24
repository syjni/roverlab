import { Maze } from './Maze.js'

const DIRECTIONS = ['N', 'E', 'S', 'W']
const NEIGHBOR_DELTA = {
  N: [-1, 0],
  S: [1, 0],
  E: [0, 1],
  W: [0, -1],
}

/** mulberry32 - 결정론적 시드 랜덤 (같은 seed면 항상 같은 미로가 나오게 하기 위함, 테스트 용이) */
export function createSeededRandom(seed) {
  let a = seed >>> 0
  return function () {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function shuffle(items, random) {
  const result = items.slice()
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[result[i], result[j]] = [result[j], result[i]]
  }
  return result
}

function resetVisited(maze) {
  for (let row = 0; row < maze.rows; row++) {
    for (let col = 0; col < maze.cols; col++) {
      maze.grid[row][col].visited = false
    }
  }
}

/**
 * DFS(재귀 백트래커) 알고리즘으로 "완벽한 미로"를 생성한다.
 * 완벽한 미로 = 모든 셀이 다른 모든 셀과 정확히 하나의 경로로만 연결됨 (루프/고립된 영역 없음).
 * 재귀 호출 대신 명시적 스택을 사용해서 큰 미로에서도 콜스택 오버플로우 없이 동작한다.
 *
 * @param {{rows:number, cols:number, cellSize?:number, seed?:number, start?:object, goal?:object}} options
 *   seed를 주면 항상 같은 미로가 생성된다 (프리셋/테스트용). 안 주면 Math.random으로 매번 다르게 생성.
 */
export function generateDfsMaze({ rows, cols, cellSize = 40, seed, start, goal } = {}) {
  const random = seed === undefined ? Math.random : createSeededRandom(seed)

  const maze = new Maze({
    rows,
    cols,
    cellSize,
    start: start ?? { row: 0, col: 0 },
    goal: goal ?? { row: rows - 1, col: cols - 1 },
  })

  const stack = [{ row: 0, col: 0 }]
  maze.getCell(0, 0).visited = true

  while (stack.length > 0) {
    const current = stack[stack.length - 1]

    const candidates = shuffle(DIRECTIONS, random)
      .map((dir) => {
        const [dRow, dCol] = NEIGHBOR_DELTA[dir]
        return { dir, row: current.row + dRow, col: current.col + dCol }
      })
      .filter(({ row, col }) => maze.inBounds(row, col) && !maze.getCell(row, col).visited)

    if (candidates.length === 0) {
      stack.pop()
      continue
    }

    const next = candidates[0]
    maze.removeWallBetween(current.row, current.col, next.dir)
    maze.getCell(next.row, next.col).visited = true
    stack.push({ row: next.row, col: next.col })
  }

  resetVisited(maze) // 이후 (충돌/센서 로직 등에서) visited 플래그가 다른 용도로 오해되지 않도록 초기화
  return maze
}

/**
 * Braiding 패스 (8일차 개선 #8): DFS로 만든 "완벽한 미로"(루프 없음, 막다른 길이 많음)에서
 * 막다른 길(dead-end, 열린 방향이 정확히 1개인 셀) 일부를 골라 닫혀 있는 벽 하나를 추가로
 * 뚫어 loop를 만든다. 벽을 "추가로 여는" 동작만 하므로 이미 100% 연결된 미로의 연결성은
 * 절대 깨지지 않는다(고립 셀이 새로 생기지 않음) - 오히려 막다른 길만 줄어든다.
 *
 * 연습용 미로는 "사방이 막힌 고립 블록"이 많으면 초보자에게 불친절하다는 문제(#8)가 있었는데,
 * DFS 생성 자체가 고립 셀을 만들지 않고, braiding으로 막다른 길까지 줄여 더 연습하기 좋게 한다.
 *
 * @param {import('./Maze.js').Maze} maze DFS 등으로 이미 연결된 미로
 * @param {() => number} random 0~1 난수 함수 (createSeededRandom 등, 결정론적 생성을 위해 주입)
 * @param {number} extraOpenRatio 각 막다른 길을 열 확률 (0~1, 기본 0.5)
 */
export function braidMaze(maze, random, extraOpenRatio = 0.5) {
  for (let row = 0; row < maze.rows; row++) {
    for (let col = 0; col < maze.cols; col++) {
      const cell = maze.getCell(row, col)
      const openCount = DIRECTIONS.filter((dir) => !cell[dir]).length
      if (openCount !== 1) continue // 막다른 길(열린 방향 1개)만 대상으로 한다
      if (random() > extraOpenRatio) continue // 전부 다 열면 미로가 너무 쉬워지므로 확률적으로만

      const closedDirs = shuffle(
        DIRECTIONS.filter((dir) => cell[dir]),
        random
      )
      for (const dir of closedDirs) {
        const { row: dRow, col: dCol } = { row: row + NEIGHBOR_DELTA[dir][0], col: col + NEIGHBOR_DELTA[dir][1] }
        if (maze.inBounds(dRow, dCol)) {
          maze.removeWallBetween(row, col, dir)
          break // 이 막다른 길은 하나만 더 열어준다 (계속 열면 다시 막다른 길이 아니게 됨)
        }
      }
    }
  }
}

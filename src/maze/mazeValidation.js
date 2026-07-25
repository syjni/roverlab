import { DIRECTIONS } from './Maze.js'

/**
 * 편집된 미로의 "고장은 아니지만 주행이 성립하지 않는" 상태를 찾아낸다.
 *
 * Maze.setStart/setGoal은 하드 불변식(범위 밖, start === goal)만 거부한다. 사용자가 벽을
 * 그리는 도중에는 잠깐 도착점이 막힐 수도 있으니 그때마다 편집을 거부하면 오히려 쓰기 나쁘다.
 * 대신 여기서 문제를 "경고"로 모아 UI가 표시하고, 주행 시작 시점에 막는다.
 *
 * 각 문제는 { code, message } 형태다.
 */

const DELTA = {
  N: { row: -1, col: 0 },
  S: { row: 1, col: 0 },
  E: { row: 0, col: 1 },
  W: { row: 0, col: -1 },
}

/** 셀에서 벽 없이 갈 수 있는 이웃 좌표들. */
export function getOpenNeighbors(maze, row, col) {
  const neighbors = []
  for (const dir of DIRECTIONS) {
    if (maze.hasWall(row, col, dir)) continue
    const next = { row: row + DELTA[dir].row, col: col + DELTA[dir].col }
    if (maze.inBounds(next.row, next.col)) neighbors.push(next)
  }
  return neighbors
}

/**
 * 출발점에서 도착점까지 벽을 넘지 않고 갈 수 있는지 (BFS).
 * 벽을 몇 개만 그려도 도착점이 통째로 갇히는 일이 흔해서, 에디터에는 사실상 필수인 검사다.
 */
export function isGoalReachable(maze) {
  const { start, goal } = maze
  // 같은 칸이면 "도달 가능"은 맞다 - 하지만 그건 정상 미로가 아니라 0초 완주 미로다.
  // 그 판단은 findMazeProblems의 start-equals-goal이 따로 한다(여기서 통과시켜도 안전하도록).
  if (start.row === goal.row && start.col === goal.col) return true

  const seen = new Set([`${start.row},${start.col}`])
  const queue = [start]

  while (queue.length > 0) {
    const current = queue.shift()
    for (const next of getOpenNeighbors(maze, current.row, current.col)) {
      if (next.row === goal.row && next.col === goal.col) return true
      const key = `${next.row},${next.col}`
      if (seen.has(key)) continue
      seen.add(key)
      queue.push(next)
    }
  }
  return false
}

/** 사방이 전부 막힌 셀 좌표 목록. */
export function findSealedCells(maze) {
  const sealed = []
  for (let row = 0; row < maze.rows; row++) {
    for (let col = 0; col < maze.cols; col++) {
      if (DIRECTIONS.every((dir) => maze.hasWall(row, col, dir))) sealed.push({ row, col })
    }
  }
  return sealed
}

/**
 * @param {import('./Maze.js').Maze} maze
 * @returns {Array<{code:string, message:string}>} 문제가 없으면 빈 배열
 */
export function findMazeProblems(maze) {
  const problems = []

  // Maze.setStart/setGoal과 deserializeMaze가 각각 이걸 막지만, 여기가 "주행 시작 직전
  // 최종 게이트"이므로 스스로도 검사한다 - 앞의 두 방어선을 우회해 만들어진 미로
  // (직접 조립한 Maze 인스턴스 등)가 0초 완주로 새어나가지 않게.
  if (maze.start.row === maze.goal.row && maze.start.col === maze.goal.col) {
    problems.push({
      code: 'start-equals-goal',
      message: '출발점과 도착점이 같은 칸이라 주행이 0초 만에 끝납니다.',
    })
  }

  // 출발 셀이 사방으로 막혀 있으면 getStartFacingAngle이 폴백 0(동쪽)을 반환해서
  // 차가 벽을 향한 채 그 자리에 갇힌다 (startFacing.js).
  const startSealed = DIRECTIONS.every((dir) => maze.hasWall(maze.start.row, maze.start.col, dir))
  if (startSealed) {
    problems.push({
      code: 'start-sealed',
      message: '출발점이 사방으로 막혀 있어 차가 움직일 수 없습니다.',
    })
  }

  if (!isGoalReachable(maze)) {
    problems.push({
      code: 'goal-unreachable',
      message: '출발점에서 도착점까지 갈 수 있는 길이 없습니다.',
    })
  }

  return problems
}

/** 주행을 시작해도 되는 미로인지. */
export function isDrivableMaze(maze) {
  return findMazeProblems(maze).length === 0
}

// 테스트 전용 헬퍼. 프로덕션 코드에는 포함되지 않는다.

/** (0,0)에서 시작해 BFS로 각 셀에 방문 가능한지 확인한다. 미로 연결성 검증에 사용. */
export function bfsReachableCount(maze, from = { row: 0, col: 0 }) {
  const DIRS = { N: [-1, 0], E: [0, 1], S: [1, 0], W: [0, -1] }
  const seen = new Set([`${from.row},${from.col}`])
  const queue = [[from.row, from.col]]
  while (queue.length) {
    const [row, col] = queue.shift()
    for (const dir of Object.keys(DIRS)) {
      if (maze.hasWall(row, col, dir)) continue
      const [dRow, dCol] = DIRS[dir]
      const nRow = row + dRow
      const nCol = col + dCol
      const key = `${nRow},${nCol}`
      if (maze.inBounds(nRow, nCol) && !seen.has(key)) {
        seen.add(key)
        queue.push([nRow, nCol])
      }
    }
  }
  return seen.size
}

export function bfsStartToGoalReachable(maze) {
  const DIRS = { N: [-1, 0], E: [0, 1], S: [1, 0], W: [0, -1] }
  const seen = new Set([`${maze.start.row},${maze.start.col}`])
  const queue = [[maze.start.row, maze.start.col]]
  while (queue.length) {
    const [row, col] = queue.shift()
    for (const dir of Object.keys(DIRS)) {
      if (maze.hasWall(row, col, dir)) continue
      const [dRow, dCol] = DIRS[dir]
      const nRow = row + dRow
      const nCol = col + dCol
      const key = `${nRow},${nCol}`
      if (maze.inBounds(nRow, nCol) && !seen.has(key)) {
        seen.add(key)
        queue.push([nRow, nCol])
      }
    }
  }
  return seen.has(`${maze.goal.row},${maze.goal.col}`)
}

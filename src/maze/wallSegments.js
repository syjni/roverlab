/**
 * 미로의 벽을 선분(segment) [x1, y1, x2, y2] 목록으로 변환하는 헬퍼.
 * 충돌 판정(car/collision.js)과 센서 레이캐스팅(car/sensors.js)이 공통으로 사용한다.
 */

/** 한 셀이 가진 벽들만 선분으로 반환한다. */
export function getCellWallSegments(maze, row, col) {
  const cell = maze.getCell(row, col)
  if (!cell) return []
  const { cellSize } = maze
  const x = col * cellSize
  const y = row * cellSize
  const segments = []
  if (cell.N) segments.push([x, y, x + cellSize, y])
  if (cell.W) segments.push([x, y, x, y + cellSize])
  if (cell.E) segments.push([x + cellSize, y, x + cellSize, y + cellSize])
  if (cell.S) segments.push([x, y + cellSize, x + cellSize, y + cellSize])
  return segments
}

/**
 * 미로 전체의 벽 선분을 반환한다 (센서 레이캐스팅처럼 먼 거리까지 검사가 필요할 때 사용).
 * 매 프레임 새로 계산하기엔 아깝지만, 현재 규모(수십x수십 셀)에서는 충분히 빠르다.
 */
export function getAllWallSegments(maze) {
  const segments = []
  for (let row = 0; row < maze.rows; row++) {
    for (let col = 0; col < maze.cols; col++) {
      segments.push(...getCellWallSegments(maze, row, col))
    }
  }
  return segments
}

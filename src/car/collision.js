/**
 * 충돌 판정 (2일차: 단순화된 버전).
 * 프로젝트 리스크 대응 방침("충돌 박스 단순화, 시각 디버그")에 따라
 * 차량은 원(circle), 벽은 셀 경계 선분(segment)으로 단순화해서 검사한다.
 */
import { getCellWallSegments } from '../maze/wallSegments.js'

function distancePointToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1
  const dy = y2 - y1
  const lengthSq = dx * dx + dy * dy
  let t = lengthSq === 0 ? 0 : ((px - x1) * dx + (py - y1) * dy) / lengthSq
  t = Math.max(0, Math.min(1, t))
  const closestX = x1 + t * dx
  const closestY = y1 + t * dy
  return Math.hypot(px - closestX, py - closestY)
}

/**
 * (x, y)를 중심으로 하는 반지름 radius의 원이 미로 벽과 겹치는지 검사한다.
 * @returns {boolean} 충돌하면 true
 */
export function checkCollision(maze, x, y, radius) {
  const { cellSize, rows, cols } = maze

  // 미로 전체 바깥 경계를 벗어나면 무조건 충돌로 처리 (안전장치)
  if (x - radius < 0 || y - radius < 0 || x + radius > cols * cellSize || y + radius > rows * cellSize) {
    return true
  }

  const centerCol = Math.floor(x / cellSize)
  const centerRow = Math.floor(y / cellSize)

  // 차량이 셀 경계에 걸쳐 있을 수 있으므로 주변 3x3 셀의 벽까지 함께 검사한다.
  for (let row = centerRow - 1; row <= centerRow + 1; row++) {
    for (let col = centerCol - 1; col <= centerCol + 1; col++) {
      if (!maze.inBounds(row, col)) continue
      for (const [x1, y1, x2, y2] of getCellWallSegments(maze, row, col)) {
        if (distancePointToSegment(x, y, x1, y1, x2, y2) <= radius) {
          return true
        }
      }
    }
  }

  return false
}

/**
 * 직사각형 차체(width x length) 충돌 판정 (8일차 개선 #3).
 * 진짜 회전 사각형(OBB) 대 선분 충돌 대신, 차체 길이 방향을 따라 반지름 width/2인
 * 원 두 개(앞/뒤 축)를 놓는 "캡슐 근사"를 쓴다 - 기존 checkCollision(원)을 그대로
 * 재사용할 수 있어서 구현/검증이 간단하고, 길쭉한 차체의 충돌 형태를 꽤 정확히 흉내낸다.
 *
 * length <= width면 두 원의 중심 간격(halfSpan)이 0이 되어 자연히 반지름 width/2인
 * 원 하나로 수렴한다 (정사각형에 가까운 차체에 대한 안전한 폴백).
 *
 * @param {import('../maze/Maze.js').Maze} maze
 * @param {number} x 차량 중심 x
 * @param {number} y 차량 중심 y
 * @param {number} angle 차량 진행 방향(라디안) - 캡슐의 축 방향
 * @param {number} width 차폭(px)
 * @param {number} length 차체 길이(px)
 * @returns {boolean} 충돌하면 true
 */
export function checkCarCollision(maze, x, y, angle, width, length) {
  const capsuleRadius = width / 2
  const halfSpan = Math.max(length / 2 - capsuleRadius, 0)
  const dx = Math.cos(angle) * halfSpan
  const dy = Math.sin(angle) * halfSpan

  return (
    checkCollision(maze, x + dx, y + dy, capsuleRadius) || checkCollision(maze, x - dx, y - dy, capsuleRadius)
  )
}

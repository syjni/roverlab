/**
 * 시작 직후 막힌 상황 대응 (8일차 개선 #1).
 *
 * 문제: main.js의 resetCarToMazeStart()가 시작 각도를 항상 East(0라디안, 오른쪽)로 고정했다.
 * 시작 셀의 열린 통로가 남/서쪽뿐이면 전방(동쪽)이 바로 벽이라, front-blocked 대응 로직이
 * 없는 사용자 커스텀 코드는 출발부터 그 자리에 갇힌다.
 *
 * 해결: 시작 셀의 벽 상태(N/E/S/W)를 검사해 열린 방향 중 하나를 골라 초기 각도로 준다 -
 * "출발 즉시 전진 가능"을 보장한다. Car.integrate는 정지 상태에서도 회전이 가능하므로(#2),
 * 이 초기화 자체가 별도 회전 로직 없이도 성립한다.
 */

// 라디안 각도 규약: 0 = East(+x), 값이 커질수록 시계방향.
// (sensors.js/렌더러와 동일하게 angle=PI/2가 South(+y, 아래)가 되도록 맞춘다)
const DIRECTION_ANGLES = {
  E: 0,
  S: Math.PI / 2,
  W: Math.PI,
  N: -Math.PI / 2,
}

// 열린 방향이 여럿이면 이 순서로 우선 선택한다(기존 기본값이던 East를 최우선으로 유지해
// 대부분의 프리셋에서 기존 동작과 동일하게 보이도록 함).
const DIRECTION_PRIORITY = ['E', 'S', 'W', 'N']

/**
 * @param {import('./Maze.js').Maze} maze
 * @returns {number} 시작 셀에서 열려 있는 방향 중 하나에 대응하는 라디안 각도.
 *   (사방이 막힌 비정상적인 미로라면 안전하게 0을 반환)
 */
export function getStartFacingAngle(maze) {
  const cell = maze.getCell(maze.start.row, maze.start.col)
  if (!cell) return 0

  for (const dir of DIRECTION_PRIORITY) {
    if (!cell[dir]) return DIRECTION_ANGLES[dir]
  }
  return 0 // 사방이 막힌 고립 셀 - 정상적으로 연결된 미로라면 일어나지 않아야 함
}

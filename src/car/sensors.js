/**
 * 거리 센서 (3일차, 8일차에 2개 추가): 차량 기준 여러 방향으로 레이를 쏴서
 * 가장 가까운 벽까지의 거리를 계산한다. 4일차의 drive(sensor) 함수 입력으로 그대로 쓰인다.
 *
 * rightForward/rear는 8일차에 main.c(RC카 실물 주행 코드) 포팅을 위해 추가했다:
 * - rightForward: 전방 기준 55도 대각선(front-right 사이). main.c의 LD19 LiDAR
 *   ANGLE_RIGHT_FWD(전방-우측 사이 55도 지점)와 동일한 용도로, 우측 벽 레이(right)보다
 *   먼저 "우측 개구부"를 조기 감지하는 데 쓴다.
 * - rear: 정후방(180도). main.c의 후방 초음파 센서(rear_ultrasonic_cm)에 대응하며,
 *   후진 안전 확인(뒤가 막혀있지 않은지) 용도로 쓴다.
 */
import { getAllWallSegments } from '../maze/wallSegments.js'

const SENSOR_DEFS = [
  { name: 'front', relativeAngle: 0 },
  { name: 'left', relativeAngle: -Math.PI / 2 },
  { name: 'right', relativeAngle: Math.PI / 2 },
  { name: 'rightForward', relativeAngle: (55 * Math.PI) / 180 },
  { name: 'rear', relativeAngle: Math.PI },
]

/**
 * 레이(origin + t*direction, t>=0)와 선분(x1,y1)-(x2,y2)의 교차 지점까지의 거리 t를 구한다.
 * 교차하지 않으면 null.
 */
function raySegmentDistance(ox, oy, dx, dy, x1, y1, x2, y2) {
  const sx = x2 - x1
  const sy = y2 - y1
  const denom = dx * sy - dy * sx
  if (Math.abs(denom) < 1e-9) return null // 평행 (또는 겹침) - 사용하지 않음

  const t = ((x1 - ox) * sy - (y1 - oy) * sx) / denom
  const s = ((x1 - ox) * dy - (y1 - oy) * dx) / denom

  if (t < 0 || s < 0 || s > 1) return null
  return t
}

/**
 * 주의: 거리는 차량 "중심"(car.x, car.y)에서 벽까지 측정한다. 충돌 판정은 차량을 반지름 r의
 * 원으로 보므로, 실제로 부딪히기까지 남은 여유는 (센서 거리 - r)에 가깝다. drive(sensor)에서
 * 아주 빠듯한 문턱값을 쓰면 센서가 "아직 여유 있음"이라고 할 때 이미 충돌할 수 있으니,
 * 예제들은 셀 크기의 0.6배처럼 반지름보다 넉넉한 문턱값을 사용한다.
 *
 * @param {import('../maze/Maze.js').Maze} maze
 * @param {import('./Car.js').Car} car
 * @param {{maxRange?: number}} options maxRange를 넘으면 그 값으로 잘라서 보고한다 (기본: 무제한)
 * @returns {{front: SensorReading, left: SensorReading, right: SensorReading}}
 *   SensorReading = { distance, angle, endX, endY }
 */
export function computeSensors(maze, car, { maxRange = Infinity } = {}) {
  const segments = getAllWallSegments(maze)
  const readings = {}

  for (const { name, relativeAngle } of SENSOR_DEFS) {
    const angle = car.angle + relativeAngle
    const dx = Math.cos(angle)
    const dy = Math.sin(angle)

    let minDist = maxRange
    for (const [x1, y1, x2, y2] of segments) {
      const t = raySegmentDistance(car.x, car.y, dx, dy, x1, y1, x2, y2)
      if (t !== null && t < minDist) minDist = t
    }

    readings[name] = {
      distance: minDist,
      angle,
      endX: car.x + dx * minDist,
      endY: car.y + dy * minDist,
    }
  }

  return readings
}

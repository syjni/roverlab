/**
 * 거리 센서 (3일차, 8일차에 2개 추가, F3/F4(4-13/4-12)에서 배치·on/off 설정 가능해짐):
 * 차량 기준 여러 방향으로 레이를 쏴서 가장 가까운 벽까지의 거리를 계산한다.
 * 4일차의 drive(sensor) 함수 입력으로 그대로 쓰인다.
 *
 * rightForward/rear는 8일차에 main.c(RC카 실물 주행 코드) 포팅을 위해 추가했다:
 * - rightForward: 전방 기준 55도 대각선(front-right 사이). main.c의 LD19 LiDAR
 *   ANGLE_RIGHT_FWD(전방-우측 사이 55도 지점)와 동일한 용도로, 우측 벽 레이(right)보다
 *   먼저 "우측 개구부"를 조기 감지하는 데 쓴다.
 * - rear: 정후방(180도). main.c의 후방 초음파 센서(rear_ultrasonic_cm)에 대응하며,
 *   후진 안전 확인(뒤가 막혀있지 않은지) 용도로 쓴다.
 *
 * F3(4-13): 센서 각도·장착 오프셋을 sensorConfig로 받는다. 기본값(DEFAULT_SENSOR_CONFIG)은
 * 오프셋이 전부 0이라, 레이 원점이 항상 car.x/car.y와 같다 - 즉 기본 설정에서는 F3 이전과
 * 계산이 완전히 동일하다(default-behavior-golden.test.mjs가 이 전제를 고정한다).
 * F4(4-12): sensorConfig[name].enabled가 false면 레이캐스팅 자체를 건너뛰고 null을 반환한다
 * ("계산은 하고 값만 감춘다"가 아니다 - PRD 6-2/6-4).
 */
import { getAllWallSegments } from '../maze/wallSegments.js'
import { checkCollision } from './collision.js'
import { SENSOR_NAMES, DEFAULT_SENSOR_CONFIG, degToRad, normalizeSensorConfig } from './sensorConfig.js'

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
 * 센서 로컬 오프셋(차체 치수 비율) -> 월드 좌표 원점. PRD 5-3 변환식 그대로:
 * 차량 진행 방향이 로컬 +x, 오른쪽이 로컬 +y이므로 car.angle만큼 회전시켜 월드로 옮긴다.
 * offsetX/offsetY가 둘 다 0이면(기본값) 항상 (car.x, car.y)로 정확히 수렴한다 - cos/sin 값과
 * 무관하게 0 * anything = 0이기 때문이다.
 */
function resolveSensorOrigin(car, offsetX, offsetY) {
  const length = car.length ?? 0
  const width = car.width ?? 0
  const cosA = Math.cos(car.angle)
  const sinA = Math.sin(car.angle)
  return {
    ox: car.x + offsetX * length * cosA - offsetY * width * sinA,
    oy: car.y + offsetX * length * sinA + offsetY * width * cosA,
  }
}

/**
 * 주의: 거리는 (오프셋이 0이면) 차량 "중심"에서, 오프셋이 있으면 그 장착 위치에서 벽까지
 * 측정한다. 충돌 판정은 차량을 반지름 r의 원으로 보므로, 실제로 부딪히기까지 남은 여유는
 * 대략 (센서 거리 - r)이다. drive(sensor)에서 아주 빠듯한 문턱값을 쓰면 센서가 "아직 여유
 * 있음"이라고 할 때 이미 충돌할 수 있으니, 예제들은 셀 크기의 0.6배처럼 반지름보다 넉넉한
 * 문턱값을 사용한다.
 *
 * @param {import('../maze/Maze.js').Maze} maze
 * @param {import('./Car.js').Car} car
 * @param {{maxRange?: number, sensorConfig?: object, raycast?: Function}} options
 *   maxRange: 넘으면 그 값으로 잘라서 보고한다 (기본: 무제한)
 *   sensorConfig: 센서별 { angle(도), offsetX, offsetY, enabled }. 생략하면 DEFAULT_SENSOR_CONFIG
 *   (현행 SENSOR_DEFS와 동일한 각도, 오프셋 0, 전부 활성)를 쓴다.
 * @returns {Record<string, {distance:number, angle:number, originX:number, originY:number,
 *   endX:number, endY:number} | null>}
 *   비활성 센서(enabled: false)는 값 자체가 null이다(F4, PRD 6-2) - undefined(조용한 오작동)나
 *   Infinity(벽으로 돌진)가 아니라 명시적으로 "없음"을 나타내는 null을 쓴다.
 */
export function computeSensors(
  maze,
  car,
  { maxRange = Infinity, sensorConfig = DEFAULT_SENSOR_CONFIG, raycast = raySegmentDistance } = {},
) {
  const segments = getAllWallSegments(maze)
  const readings = {}
  const normalizedConfig = normalizeSensorConfig(sensorConfig)

  for (const name of SENSOR_NAMES) {
    const entry = normalizedConfig[name]

    if (!entry.enabled) {
      // F4: 계산 자체를 하지 않는다 - raySegmentDistance를 단 한 번도 부르지 않는다
      // (tests/sensor-config.test.mjs의 스파이 테스트가 이를 확인한다).
      readings[name] = null
      continue
    }

    const dir = car.angle + degToRad(entry.angle)
    const { ox, oy } = resolveSensorOrigin(car, entry.offsetX, entry.offsetY)

    // PRD 5-5: 오프셋으로 센서 원점이 벽 안쪽(또는 미로 바깥)으로 넘어간 경우, 원점 자체가
    // 이미 "막힌 지점"이므로 레이캐스팅 없이 distance 0을 바로 돌려준다.
    if (checkCollision(maze, ox, oy, 0)) {
      readings[name] = { distance: 0, angle: dir, originX: ox, originY: oy, endX: ox, endY: oy }
      continue
    }

    const dx = Math.cos(dir)
    const dy = Math.sin(dir)

    let minDist = maxRange
    for (const [x1, y1, x2, y2] of segments) {
      const t = raycast(ox, oy, dx, dy, x1, y1, x2, y2)
      if (t !== null && t < minDist) minDist = t
    }

    readings[name] = {
      distance: minDist,
      angle: dir,
      originX: ox,
      originY: oy,
      endX: ox + dx * minDist,
      endY: oy + dy * minDist,
    }
  }

  return readings
}

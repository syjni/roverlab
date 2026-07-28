export const SENSOR_STATE = {
  CLEAR: 'clear',
  NEAR: 'near',
  BLOCKED: 'blocked',
  UNKNOWN: 'unknown',
  DISABLED: 'disabled', // F4(4-12): 센서가 꺼져 있어 값 자체가 null인 상태(UNKNOWN과는 다른 사유)
}

export const SENSOR_STATE_LABEL = {
  [SENSOR_STATE.CLEAR]: 'CLEAR',
  [SENSOR_STATE.NEAR]: 'NEAR',
  [SENSOR_STATE.BLOCKED]: 'BLOCKED',
  [SENSOR_STATE.UNKNOWN]: 'UNKNOWN',
  [SENSOR_STATE.DISABLED]: '꺼짐',
}

/** front/left/right/rear(0°/±90°/180°, 축 정렬) 기준 기본 문턱. exampleAlgorithms.js의
 * WALL(cellSize*0.6)/OPEN(cellSize*1.3)과 맞춘 값이다. */
const DEFAULT_BLOCKED_RATIO = 0.6
const DEFAULT_CLEAR_RATIO = 1.3

/**
 * 4-2 판단(1): rightForward(55° 대각선)는 위 기본 문턱을 그대로 쓰면 안 된다.
 *
 * front/left/right/rear는 차량 진행축(0°) 또는 그 수직/반대축(±90°/180°)이라, "벽까지 거리"가
 * 곧 "그 방향으로 실제 이동 가능한 여유"와 같다. 반면 rightForward는 55° 대각으로 쏘는
 * 레이라 같은 통로에서도 원리적으로 짧게 나온다 - 폭이 cellSize인 직선 통로 한가운데를
 * 달릴 때 근처 옆벽까지의 대각 거리는 (cellSize/2) / sin(55°) ≈ 0.61×cellSize다. 이 값은
 * DEFAULT_BLOCKED_RATIO(0.6)와 사실상 같아서, 아무 문제 없는 평범한 직진 중에도 HUD가
 * 계속 BLOCKED/NEAR 경계에서 깜빡이게 된다 - 실제 코드가 하는 일과 무관한 잘못된 경고다.
 *
 * 그래서 대각선을 기하로 보정하는 대신(디스플레이 전용 함수에 삼각함수 보정을 넣는 건
 * "물리에 절대 반영되지 않는다"는 이 모듈의 원칙과 어긋나고 과한 엔지니어링이다), rightForward를
 * 실제로 참조하는 예제(right-hand-p, obstacle-avoid)가 쓰는 그대로의 문턱을 가져다 쓴다:
 * 두 예제 모두 `rightForward > cellSize * 1.1`을 "우측 개구부 조기 감지"로 취급하고, 그 외엔
 * rightForward에 "막힘"을 따로 정의하지 않는다. 그래서 CLEAR 경계만 1.1로 낮추고(사용자 코드의
 * rightOpen 조건과 HUD가 CLEAR로 바뀌는 시점이 일치하게), BLOCKED 경계는 그대로 둔다 - 어떤
 * 예제도 그 경계를 쓰지 않고, 이 문턱은 실제로 거의 도달하지 않는 구간이라 정밀도 비용이 낮다.
 */
const CLEAR_RATIO_BY_SENSOR = {
  rightForward: 1.1,
}

/**
 * Display-only proximity classification. The thresholds mirror the wall and
 * opening checks used by the bundled drive(sensor) examples; they never feed
 * back into physics, collision, sensor measurement, or autonomous control.
 *
 * @param {number} distance
 * @param {number} cellSize
 * @param {string} [sensorName] 생략하면 front/left/right/rear와 같은 축 정렬 기본 문턱을 쓴다.
 *   CLEAR_RATIO_BY_SENSOR에 있는 이름(현재 'rightForward')만 다른 문턱을 쓴다.
 */
export function getSensorState(distance, cellSize, sensorName) {
  // F4(4-12): null은 "꺼진 센서"라는 명시적 신호다(sensors.js computeSensors 참고) - 다른
  // 비정상 값(NaN/undefined 등, UNKNOWN)과 구분해서 표시해야 사용자가 "센서가 없다"와
  // "값을 읽을 수 없다"를 헷갈리지 않는다. Number.isFinite(null)도 false라 아래 UNKNOWN
  // 분기보다 먼저 검사해야 한다.
  if (distance === null) return SENSOR_STATE.DISABLED

  if (!Number.isFinite(distance) || !Number.isFinite(cellSize) || cellSize <= 0) {
    return SENSOR_STATE.UNKNOWN
  }

  const clearRatio = CLEAR_RATIO_BY_SENSOR[sensorName] ?? DEFAULT_CLEAR_RATIO

  if (distance <= cellSize * DEFAULT_BLOCKED_RATIO) return SENSOR_STATE.BLOCKED
  if (distance < cellSize * clearRatio) return SENSOR_STATE.NEAR
  return SENSOR_STATE.CLEAR
}

export function formatSensorDistance(distance) {
  return Number.isFinite(distance) ? String(Math.round(distance)) : '-'
}

export function formatHeading(angle) {
  if (!Number.isFinite(angle)) return '-'
  const degrees = ((angle * 180) / Math.PI + 360) % 360
  return `${Math.round(degrees)}°`
}

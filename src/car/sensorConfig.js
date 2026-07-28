/**
 * 센서 배치 설정 (F3/F4, 4-13/4-12). PRD 07.27_4차_기능개선안.md 5장·6장.
 *
 * 이 모듈이 "센서 이름/기본값/유효 범위/정규화"의 유일한 출처다. sensors.js(실제 레이캐스팅),
 * SimulationEngine.js(엔진 상태), sensorConfigPanel.js(UI), uiSettingsStore.js(영속화 - 여기
 * 값을 재수출만 한다), RunHistory.js(기록 스냅샷)가 전부 이 모듈의 상수/함수를 공유한다.
 * 정의를 두 곳에 두면(예: uiSettingsStore.js가 자기만의 사본을 갖는 것) 한쪽만 고치고 잊는
 * 사고가 난다 - 4-11 시점엔 uiSettingsStore.js가 임시로 자체 사본을 갖고 있었는데, 이번에
 * 여기로 옮기고 uiSettingsStore.js는 재수출만 하도록 정리했다(아래 참고).
 *
 * 좌표계(PRD 5-3): 차량 로컬 좌표계에서 진행 방향이 +x, 오른쪽이 +y. 오프셋은 차체 "치수 대비
 * 비율"로 표현한다 - offsetX는 차체 길이(length) 대비, offsetY는 차폭(width) 대비. 이래야
 * F1(차체 크기 슬라이더)로 차체가 커지거나 작아져도 "차체의 앞쪽 절반 지점" 같은 상대 위치가
 * 그대로 유지된다(절대 px였다면 차체가 작아졌을 때 오프셋이 차체 밖으로 튀어나갈 수 있다).
 *
 * 각도 단위: 저장/UI는 도(degree) - JSON 가독성과 슬라이더 step(5°)에 맞춘다. 실제 레이 방향
 * 계산(sensors.js)만 라디안으로 변환해서 쓴다(PRD 8-1).
 */

/** 센서 5종의 이름과 순서. 추가/삭제는 범위 밖(PRD 12장) - 사용자 코드가 sensor.<고정이름>에 의존한다. */
export const SENSOR_NAMES = ['front', 'left', 'right', 'rightForward', 'rear']

/** front는 끌 수 없다(PRD 6-3) - 예제 알고리즘 5종이 전부 sensor.front에 의존한다. */
export const ALWAYS_ENABLED_SENSOR = 'front'

export const ANGLE_MIN_DEG = -180
export const ANGLE_MAX_DEG = 180
export const ANGLE_STEP_DEG = 5

export const OFFSET_MIN = -0.5
export const OFFSET_MAX = 0.5
export const OFFSET_STEP = 0.05

/**
 * 기본 센서 배치 - 현재(F3/F4 이전) SENSOR_DEFS와 정확히 같은 각도, 오프셋은 전부 0(PRD 5-4).
 * 오프셋이 전부 0이라는 것은 "차량 중심에서 레이가 나간다"는 뜻이라, 이 기본값에서는 F3
 * 도입 이전과 센서 계산이 바이트 단위로 동일하다(default-behavior-golden.test.mjs가 고정).
 */
export const DEFAULT_SENSOR_CONFIG = {
  front: { angle: 0, offsetX: 0, offsetY: 0, enabled: true },
  left: { angle: -90, offsetX: 0, offsetY: 0, enabled: true },
  right: { angle: 90, offsetX: 0, offsetY: 0, enabled: true },
  rightForward: { angle: 55, offsetX: 0, offsetY: 0, enabled: true },
  rear: { angle: 180, offsetX: 0, offsetY: 0, enabled: true },
}

function clampNumber(value, min, max, fallback) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, value))
}

/**
 * 센서 하나(예: front)의 저장값을 검증·보정한다. 범위를 벗어난 숫자는 clamp하고, 타입이
 * 안 맞으면 fallback(보통 DEFAULT_SENSOR_CONFIG[name])으로 채운다 - RunHistory.js의
 * normalizeTuning과 같은 화이트리스트 + fallback 원칙.
 *
 * name이 ALWAYS_ENABLED_SENSOR('front')면 enabled를 무조건 true로 강제한다(PRD 6-3) -
 * 이 계층에서 강제해야 손상되거나 조작된 localStorage 값으로도 front가 꺼지는 경로가
 * 원천 차단된다(UI 체크박스의 disabled 속성은 "정상적인 조작"만 막을 뿐이다).
 *
 * @param {*} raw
 * @param {{angle:number, offsetX:number, offsetY:number, enabled:boolean}} fallback
 * @param {{name?: string}} [options]
 */
export function clampSensorEntry(raw, fallback, { name } = {}) {
  const source = raw && typeof raw === 'object' ? raw : {}
  const angle = clampNumber(source.angle, ANGLE_MIN_DEG, ANGLE_MAX_DEG, fallback.angle)
  const offsetX = clampNumber(source.offsetX, OFFSET_MIN, OFFSET_MAX, fallback.offsetX)
  const offsetY = clampNumber(source.offsetY, OFFSET_MIN, OFFSET_MAX, fallback.offsetY)
  const enabledRaw = typeof source.enabled === 'boolean' ? source.enabled : fallback.enabled
  const enabled = name === ALWAYS_ENABLED_SENSOR ? true : enabledRaw
  return { angle, offsetX, offsetY, enabled }
}

/**
 * sensorConfig 전체(5개 센서)를 검증·보정한다. 알려진 센서 키/필드만 살아남고, 없거나 타입이
 * 안 맞는 값은 DEFAULT_SENSOR_CONFIG로 채운 완전한 객체를 돌려준다 - 절대 예외를 던지지 않는다.
 * @param {*} raw
 * @returns {Record<string, {angle:number, offsetX:number, offsetY:number, enabled:boolean}>}
 */
export function normalizeSensorConfig(raw) {
  const normalized = {}
  for (const name of SENSOR_NAMES) {
    const entry = raw && typeof raw === 'object' ? raw[name] : undefined
    normalized[name] = clampSensorEntry(entry, DEFAULT_SENSOR_CONFIG[name], { name })
  }
  return normalized
}

/** 도(degree) -> 라디안. sensors.js가 실제 레이 방향을 계산할 때만 쓴다(저장/UI는 항상 degree). */
export function degToRad(deg) {
  return (deg * Math.PI) / 180
}

/** 차량 로컬 오프셋(차체 치수 비율)을 캔버스의 월드 좌표로 바꾼다. */
export function resolveSensorOrigin(car, offsetX = 0, offsetY = 0) {
  const length = car.length ?? 0
  const width = car.width ?? 0
  const cosA = Math.cos(car.angle)
  const sinA = Math.sin(car.angle)
  return {
    x: car.x + offsetX * length * cosA - offsetY * width * sinA,
    y: car.y + offsetX * length * sinA + offsetY * width * cosA,
  }
}

/** 캔버스의 월드 좌표를 차량 로컬 오프셋으로 되돌리고 0.05 단위로 맞춘다. */
export function resolveSensorOffsets(car, x, y) {
  const length = car.length || 1
  const width = car.width || 1
  const dx = x - car.x
  const dy = y - car.y
  const cosA = Math.cos(car.angle)
  const sinA = Math.sin(car.angle)
  const snap = (value) => {
    const clamped = Math.min(OFFSET_MAX, Math.max(OFFSET_MIN, value))
    return Number((Math.round(clamped / OFFSET_STEP) * OFFSET_STEP).toFixed(2))
  }
  return {
    offsetX: snap((dx * cosA + dy * sinA) / length),
    offsetY: snap((-dx * sinA + dy * cosA) / width),
  }
}

/**
 * config가 DEFAULT_SENSOR_CONFIG와 값이 같은지(깊은 비교). F5(RunResult.tuning.sensorConfig)가
 * "기본값과 같으면 null로 저장한다"는 PRD 7-3 규칙을 지키는 데 쓴다 - 5센서 × 4필드를 매
 * 기록마다 통째로 저장하면 localStorage 용량이 불필요하게 커진다.
 */
export function isDefaultSensorConfig(config) {
  if (!config || typeof config !== 'object') return false
  for (const name of SENSOR_NAMES) {
    const entry = config[name]
    const def = DEFAULT_SENSOR_CONFIG[name]
    if (!entry || typeof entry !== 'object') return false
    if (entry.angle !== def.angle || entry.offsetX !== def.offsetX || entry.offsetY !== def.offsetY || entry.enabled !== def.enabled) {
      return false
    }
  }
  return true
}

/** 활성(enabled) 센서 개수. HUD 요약(`기본 배치 · 5개 활성`) · 배지 표시에 쓴다. */
export function countEnabledSensors(config) {
  const normalized = normalizeSensorConfig(config)
  return SENSOR_NAMES.filter((name) => normalized[name].enabled).length
}

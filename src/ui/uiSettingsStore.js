/**
 * UI 설정 영속화 (Phase 5). 차체 비율 · 차체 폭 · 바닥 재질 · 모터 튜닝 슬라이더 3종 · 센서
 * 설정 · 미로 모드/선택 · 활성 스테이지 탭을 새로고침 후에도 복원한다.
 *
 * ## 이 모듈이 하지 않는 일
 * "저장된 값이 지금도 유효한가"는 여기서 판단하지 않는다(예: 저장된 프리셋 id가 아직도
 * 존재하는지는 mazeCatalog.getPresetById가, 삭제된 '내 미로'인지는 customMazeStore.get이
 * 이미 안전하게 판단한다). 이 모듈은 세 가지만 한다: (1) 손상 없이 읽고 쓰기, (2) v1→v2 키
 * 마이그레이션(아래 참고), (3) 도메인 모듈에 기대지 않는 아주 일반적인 순수 계산(모드 폴백
 * 여부, 슬라이더 값 clamp, sensorConfig 화이트리스트 정규화).
 *
 * ## 왜 부팅 경로에서 절대 던지지 않는가
 * customMazeStore.js/RunHistoryStore.js와 같은 이유다 - 저장소 읽기는 SimulatorPage 마운트
 * 중에 일어나고, 여기서 예외가 새면 main.js의 showFatalError가 배너만 띄운 채 시뮬레이터가
 * 통째로 안 뜬다. 손상된 값은 조용히 버리고 null을 돌려줘 호출부가 기본값으로 채우게 한다.
 *
 * ## v1 → v2 (4-11, PRD 8-1/8-2)
 * RunHistory의 RUN_RESULT_VERSION(레코드 내부 `version` 필드만 올리고 키는 그대로 두는 방식)과
 * 다르다 - 이건 로컬스토리지 **키 자체**를 `roverlab.settings.v1` → `roverlab.settings.v2`로
 * 바꾼다(PRD 9장 방침: "저장 형태가 실제로 달라지면(필드 구성이 아니라 의미가) 키를 올린다").
 * v2가 v1과 다른 점은 `sensorConfig`가 항상 채워진 실제 5센서 객체라는 것 - v1 시절에는 그런
 * 필드 자체가 없었다. load()가 v2 키에 아무 것도 없으면 v1 키를 읽어 한 번만 승격시키고(v2로
 * 저장 + v1 키 삭제) v1 키는 그대로 둔 채 승격된 값을 돌려준다. **왜 sensorConfig를 단순히
 * 기본값으로 덮지 않고 normalizeSensorConfig를 거치는가** - v1 레코드엔 sensorConfig가 없으니
 * `raw.sensorConfig`는 `undefined`다. 이걸 곧이곧대로 다루면(예: `Boolean(undefined)`류 암묵
 * 변환, 혹은 "필드가 있으면 그 값, 없으면 false"류의 얕은 병합) 센서가 전부 꺼진 상태로
 * 잘못 복원되는 사고가 난다 - sensorConfig를 v2에 넣는 이유 자체가 이 사고를 미리 막기
 * 위해서다(PRD 8-1). normalizeSensorConfig는 필드 하나하나를 타입 검사해서 없거나 잘못된
 * 값만 기본값(전부 on)으로 채우므로, "없음"이 안전하게 "기본값(켜짐)"으로 해석된다.
 */

/** v1 시절 키. 승격 후에는 읽기 전용(존재 확인 + 삭제)으로만 쓰인다. */
export const UI_SETTINGS_KEY_V1 = 'roverlab.settings.v1'
/** 현재 키. 이 이름은 유지하되(기존 임포트가 깨지지 않게) 가리키는 값만 v2로 옮겼다. */
export const UI_SETTINGS_KEY = 'roverlab.settings.v2'
/** 레코드에 남기는 스키마 세대 표시(참고용 - 승격 여부 판단 자체는 "어느 키에 있었는가"로 한다). */
export const UI_SETTINGS_VERSION = 2

/**
 * 센서 5종 기본 설정. F2(4-2) HUD가 이미 쓰고 있는 각도(sensors.js의 SENSOR_DEFS)와 맞춘
 * identity 값 - F3/F4(각도/오프셋 조작, on/off 토글)가 아직 없어 사용자가 실제로 바꿀 방법은
 * 없지만, PRD 8-1 스키마가 이 자리를 요구하므로 지금부터 온전한 기본 객체를 왕복 저장해 둔다
 * (4-12/4-13이 실제 UI만 붙이면 되고, 스키마를 v3로 또 올릴 필요가 없다).
 */
export const DEFAULT_SENSOR_CONFIG = {
  front: { angle: 0, offsetX: 0, offsetY: 0, enabled: true },
  left: { angle: -90, offsetX: 0, offsetY: 0, enabled: true },
  right: { angle: 90, offsetX: 0, offsetY: 0, enabled: true },
  rightForward: { angle: 55, offsetX: 0, offsetY: 0, enabled: true },
  rear: { angle: 180, offsetX: 0, offsetY: 0, enabled: true },
}

const SENSOR_ENTRY_FIELD_TYPE = { angle: 'number', offsetX: 'number', offsetY: 'number', enabled: 'boolean' }

/** 센서 하나(예: front)의 저장값을 필드 단위로 검증·보정한다(RunHistory.js normalizeTuning과 같은 화이트리스트 방식). */
function normalizeSensorEntry(raw, fallback) {
  const normalized = {}
  for (const [field, type] of Object.entries(SENSOR_ENTRY_FIELD_TYPE)) {
    const value = raw && typeof raw === 'object' ? raw[field] : undefined
    if (type === 'number') {
      normalized[field] = typeof value === 'number' && Number.isFinite(value) ? value : fallback[field]
    } else {
      // enabled: 정확히 boolean일 때만 그 값을 믿는다. undefined/null/0/''을 "꺼짐"으로 오인하면
      // - 이 정규화 함수가 막으려는 바로 그 사고("센서가 전부 꺼진 상태로 복원")가 재현된다.
      normalized[field] = typeof value === 'boolean' ? value : fallback[field]
    }
  }
  return normalized
}

/**
 * sensorConfig 전체(5개 센서)를 검증·보정한다. 알려진 센서 키/필드만 살아남고, 없거나 타입이
 * 안 맞는 값은 DEFAULT_SENSOR_CONFIG로 채운 완전한 객체를 돌려준다 - 절대 예외를 던지지 않는다.
 *
 * RunHistory.js의 normalizeTuning이 sensorConfig를 다루는 방식(있으면 얕게 "object인가"만
 * 확인)과 의도적으로 다르다 - 거긴 F3/F4 전까지 tuning.sensorConfig가 항상 null이라 얕은
 * 검사로 충분했지만, 여기 UI 설정 v2는 이번 커밋부터 실제 기본 객체가 채워진 채로 왕복
 * 저장되므로 센서 하나·필드 하나까지 들여다보지 않으면 "일부만 저장된 손상 값"이 그대로
 * 새 나갈 수 있다.
 */
export function normalizeSensorConfig(raw) {
  const normalized = {}
  for (const key of Object.keys(DEFAULT_SENSOR_CONFIG)) {
    const entry = raw && typeof raw === 'object' ? raw[key] : undefined
    normalized[key] = normalizeSensorEntry(entry, DEFAULT_SENSOR_CONFIG[key])
  }
  return normalized
}

/** storage에서 key로 읽은 값을 파싱한다. 없거나 손상됐거나 배열/비객체면 null(호출부가 폴백). */
function readSettingsObject(storage, key) {
  let raw = null
  try {
    raw = storage.getItem(key)
  } catch {
    return null // 읽기 자체가 던지는 환경
  }
  if (!raw) return null

  try {
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
    return parsed
  } catch {
    return null // 손상된 JSON - 조용히 버린다(지우지는 않는다, 다음 저장 때 덮어써진다)
  }
}

/**
 * @param {{storage?: {getItem:Function, setItem:Function, removeItem?:Function}|null, key?: string, legacyKey?: string}} options
 *   storage가 null이면(사용 불가 환경) load()는 항상 null, save()는 항상 false를 돌려준다.
 */
export function createUiSettingsStore({ storage = null, key = UI_SETTINGS_KEY, legacyKey = UI_SETTINGS_KEY_V1 } = {}) {
  return {
    /**
     * 저장된 설정 객체. 없거나 손상됐으면 null - 호출부가 필드별로 기본값과 병합한다.
     *
     * v2 키에 값이 있으면 그대로 돌려준다(정규화하지 않는다 - 이미 v2 형태로 저장된 값을
     * 매 로드마다 다시 가공하면, 저장한 그대로를 돌려받는다는 이 저장소의 기본 계약이
     * 깨진다). v2가 비어 있고 v1에 값이 있을 때만 승격 경로를 탄다(아래 참고).
     */
    load() {
      if (!storage) return null

      const v2 = readSettingsObject(storage, key)
      if (v2 !== null) return v2

      const v1 = readSettingsObject(storage, legacyKey)
      if (v1 === null) return null

      // v1 → v2 승격(일회성): sensorConfig가 없던 스키마이므로 normalizeSensorConfig(undefined)로
      // "온전한 기본값(전부 on)"을 채워 넣는다 - 그 외 필드는 그대로 들고 온다.
      const upgraded = {
        ...v1,
        version: UI_SETTINGS_VERSION,
        sensorConfig: normalizeSensorConfig(v1.sensorConfig),
      }

      try {
        storage.setItem(key, JSON.stringify(upgraded))
        if (typeof storage.removeItem === 'function') storage.removeItem(legacyKey)
      } catch {
        // 승격 결과를 저장하거나 v1 키를 지우는 데 실패해도(저장소 용량 초과 등) 이번 세션은
        // 이미 승격된 객체를 메모리로 돌려주므로 동작에는 지장이 없다 - 다음 저장 때 다시 시도된다.
      }
      return upgraded
    },

    /**
     * 설정 전체를 덮어쓴다. 실패해도 던지지 않는다 - 설정 저장 실패로 앱이 멈춰서는 안 된다
     * (기록/미로 저장과 달리 이건 "실패해도 조용히 넘어가도 괜찮은" 부가 기능이다).
     * @returns {boolean} 저장 성공 여부
     */
    save(settings) {
      if (!storage) return false
      try {
        storage.setItem(key, JSON.stringify(settings))
        return true
      } catch {
        return false
      }
    },

    get isPersistent() {
      return Boolean(storage)
    },
  }
}

/**
 * 저장된 미로 모드에서 실제로 적용할 모드를 결정한다(순수 함수).
 *
 * 핵심 안전장치: 모드가 'custom'인데 그 저장 미로가 이미 삭제된 상태(hasCustomMaze === false)면
 * 기본 모드로 내려앉는다. customMazeStore.get은 의도적으로 폴백하지 않고 null을 돌려주므로
 * (customMazeStore.js 참고), 이 폴백 없이 복원 코드가 null을 그대로 밀어붙이면 loadMaze가
 * null 미로로 던지고 - 부팅 중 예외라 main.js의 showFatalError가 배너만 띄운 채 시뮬레이터
 * 전체가 안 뜬다. mazeMode 자체가 모르는 값이면 normalizeMazeMode와 동일하게 기본 모드로 간다.
 *
 * @param {string} mode 저장된 mazeMode 값(모르는 문자열일 수 있음)
 * @param {{hasCustomMaze: boolean, normalizeMazeMode: (mode: string) => string, defaultMode: string}} options
 * @returns {string}
 */
export function resolveRestoredMazeMode(mode, { hasCustomMaze, normalizeMazeMode, defaultMode }) {
  const normalized = normalizeMazeMode(mode)
  if (normalized === 'custom' && !hasCustomMaze) return defaultMode
  return normalized
}

/**
 * 저장된 슬라이더 값을 min/max 범위로 눌러 담는다. 숫자가 아니거나 없으면 null(호출부가
 * 현재 슬라이더 값을 그대로 둔다).
 *
 * @param {*} value
 * @param {{min: number, max: number}} range
 * @returns {number|null}
 */
export function clampSliderValue(value, { min, max }) {
  // Number(null) === 0, Number(true) === 1 - 이런 암묵적 형변환으로 "숫자가 아닌 값"이
  // 조용히 유효한 슬라이더 값으로 둔갑하는 것을 막는다.
  if (value === null || value === undefined || typeof value === 'boolean') return null
  const num = Number(value)
  if (!Number.isFinite(num)) return null
  return Math.min(max, Math.max(min, num))
}

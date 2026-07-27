/**
 * UI 설정 영속화 (Phase 5). 차체 비율 · 바닥 재질 · 모터 튜닝 슬라이더 3종 · 미로 모드/선택 ·
 * 활성 스테이지 탭을 새로고침 후에도 복원한다.
 *
 * ## 이 모듈이 하지 않는 일
 * "저장된 값이 지금도 유효한가"는 여기서 판단하지 않는다(예: 저장된 프리셋 id가 아직도
 * 존재하는지는 mazeCatalog.getPresetById가, 삭제된 '내 미로'인지는 customMazeStore.get이
 * 이미 안전하게 판단한다). 이 모듈은 두 가지만 한다: (1) 손상 없이 읽고 쓰기, (2) 도메인
 * 모듈에 기대지 않는 아주 일반적인 순수 계산(모드 폴백 여부, 슬라이더 값 clamp).
 *
 * ## 왜 부팅 경로에서 절대 던지지 않는가
 * customMazeStore.js/RunHistoryStore.js와 같은 이유다 - 저장소 읽기는 SimulatorPage 마운트
 * 중에 일어나고, 여기서 예외가 새면 main.js의 showFatalError가 배너만 띄운 채 시뮬레이터가
 * 통째로 안 뜬다. 손상된 값은 조용히 버리고 null을 돌려줘 호출부가 기본값으로 채우게 한다.
 */

// RoverLab_개발_스펙.md 4-5절에 적힌 키 이름과 정확히 맞춘다.
export const UI_SETTINGS_KEY = 'roverlab.settings.v1'

/**
 * @param {{storage?: {getItem:Function, setItem:Function}|null, key?: string}} options
 *   storage가 null이면(사용 불가 환경) load()는 항상 null, save()는 항상 false를 돌려준다.
 */
export function createUiSettingsStore({ storage = null, key = UI_SETTINGS_KEY } = {}) {
  return {
    /** 저장된 설정 객체. 없거나 손상됐으면 null - 호출부가 필드별로 기본값과 병합한다. */
    load() {
      if (!storage) return null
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

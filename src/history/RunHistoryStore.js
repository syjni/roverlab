/**
 * RunResult 영속 저장소 (스펙 4-5의 `roverlab.runHistory.v1`).
 *
 * `RunHistory.js`의 `createSessionRunHistoryStore`와 **완전히 같은 인터페이스**
 * (`save / list / remove / clear` + `size`)를 구현한다. 그래서 SimulatorPage는 스토어를
 * 만드는 두 줄만 바꾸면 되고, 나머지 호출부(runHistoryPanel 포함)는 손대지 않는다.
 *
 * ## 왜 키가 두 개인가
 * 스펙 4-5에는 `roverlab.runHistory.v1` 하나만 적혀 있지만, 실제 화면은 컬렉션을 **두 개**
 * 쓴다 - 자동으로 쌓이는 "실행 로그"와 사용자가 직접 담는 "비교 목록". 둘을 한 키에 넣으면
 * 서로를 덮어쓴다. 그래서 비교 목록은 `roverlab.compare.v1`로 분리했다(같은 구현체, 키만 다름).
 *
 * ## 저장 실패를 어떻게 다루는가
 * RunResult 하나에는 미로 스냅샷과 최대 500포인트의 궤적, 코드 전문이 들어 있어 항목당 수 KB다.
 * 용량이 차면 `setItem`이 던지는데, 여기서는 던지고 끝내는 대신 **가장 오래된 기록부터 버리고
 * 다시 시도한다.** 기록은 "최근 것이 중요한" 데이터이고, 저장 실패로 지금 막 끝난 주행을
 * 잃는 쪽이 사용자에게 더 나쁘다. 끝까지 실패하면 메모리 전용으로 강등하고 그 사실을 알린다.
 *
 * ## 손상된 값
 * 부팅 경로에서 절대 던지지 않는다(mountSimulatorPage에서 예외가 나면 시뮬레이터가 통째로
 * 안 뜬다). JSON 파싱 실패, 배열 아님, 스키마 세대 불일치, 종료 상태가 아닌 항목은 조용히
 * 버리고 버린 개수만 남긴다.
 */

import {
  DEFAULT_HISTORY_LIMIT,
  isRecordableStatus,
  isSupportedRunResultVersion,
  upgradeRunResult,
} from '../game/RunHistory.js'

export const RUN_HISTORY_KEY = 'roverlab.runHistory.v1'
export const COMPARE_KEY = 'roverlab.compare.v1'

/** 저장 실패 시 한 번에 버리는 오래된 기록 수. */
const TRIM_STEP = 2

/**
 * 저장된 항목 하나가 쓸 만한지. `deserializeMaze` 같은 강한 검증은 하지 않는다 -
 * mazeSnapshot이 깨졌더라도 지표/시간 비교는 여전히 유효하고, 미로 복원은 재실행 시점에
 * 따로 검증하기 때문이다.
 *
 * F5: 버전을 정확히 일치시키지 않고 `isSupportedRunResultVersion`(1~RUN_RESULT_VERSION)으로
 * 완화했다 - v1 기록을 여기서 버리면 load()가 승격(upgradeRunResult)할 기회 자체가 없어져
 * PRD 7-4 "v1 기록을 조용히 날리지 않는다" 방침이 깨진다. 범위 밖 버전(0, 99 등 미래/손상
 * 값)은 여전히 거부한다.
 */
function isUsableResult(result) {
  if (!result || typeof result !== 'object') return false
  if (!isSupportedRunResultVersion(result.version)) return false
  if (typeof result.id !== 'string' || result.id === '') return false
  if (!isRecordableStatus(result.status)) return false
  if (!result.metrics || typeof result.metrics !== 'object') return false
  return true
}

/**
 * @param {{storage?: object|null, key?: string, limit?: number}} options
 *   storage가 null이면 이번 세션 메모리에만 유지된다(isPersistent === false).
 */
export function createLocalRunHistoryStore({
  storage = null,
  key = RUN_HISTORY_KEY,
  limit = DEFAULT_HISTORY_LIMIT,
} = {}) {
  /** @type {object[]} 최신 항목이 앞에 온다. */
  let entries = []
  let droppedOnLoad = 0
  /** 저장이 끝까지 실패해 메모리 전용으로 내려앉았는지. */
  let degraded = false

  function canPersist() {
    return Boolean(storage) && !degraded
  }

  function load() {
    if (!storage) return
    let raw = null
    try {
      raw = storage.getItem(key)
    } catch {
      return // 읽기 자체가 던지는 환경
    }
    if (!raw) return

    let parsed = null
    try {
      parsed = JSON.parse(raw)
    } catch {
      droppedOnLoad = 1
      return
    }
    if (!Array.isArray(parsed)) {
      droppedOnLoad = 1
      return
    }

    const seen = new Set()
    const usable = []
    for (const item of parsed) {
      if (!isUsableResult(item) || seen.has(item.id)) {
        droppedOnLoad += 1
        continue
      }
      seen.add(item.id)
      // v1 기록은 여기서 tuning:null을 채워 v2로 승격한다 - "버리지 않는다"는 PRD 7-4
      // 방침의 실제 지점. 이미 최신 버전이면 upgradeRunResult가 입력을 그대로 돌려준다.
      usable.push(upgradeRunResult(item))
    }
    entries = usable.slice(0, limit)
  }

  /**
   * 목록을 저장한다. 용량 초과면 오래된 항목부터 버리며 재시도하고, 그래도 안 되면
   * 메모리 전용으로 강등한다(호출부는 isPersistent로 그 사실을 알 수 있다).
   *
   * @returns {boolean} 영속화에 성공했으면 true
   */
  function persist() {
    if (!canPersist()) return false

    // 실패했을 때 되돌릴 원본. 용량 문제가 아니라 저장소 자체를 못 쓰는 경우에는 화면에서
    // 기록이 사라지지 않도록 메모리 목록을 그대로 지켜야 한다.
    const original = entries
    let attempt = entries

    // 최신 기록은 마지막까지 지킨다 - 앞쪽이 최신이므로 뒤에서부터 잘라낸다.
    while (attempt.length > 1) {
      try {
        storage.setItem(key, JSON.stringify(attempt))
        entries = attempt
        return true
      } catch {
        attempt = attempt.slice(0, Math.max(1, attempt.length - TRIM_STEP))
      }
    }

    try {
      storage.setItem(key, JSON.stringify(attempt))
      entries = attempt
      return true
    } catch {
      // 한 건도 저장할 수 없다 = 저장소를 쓸 수 없는 상태(시크릿 모드 등). 메모리 전용으로
      // 내려앉되 목록은 유지한다. isPersistent가 false가 되어 UI가 알릴 수 있다.
      degraded = true
      entries = original
      return false
    }
  }

  load()

  return {
    save(result) {
      if (!isUsableResult(result)) return null
      entries = [result, ...entries.filter((entry) => entry.id !== result.id)].slice(0, limit)
      persist()
      // trim으로 방금 저장한 항목까지 밀려났으면 저장 실패로 본다(호출부가 오해하지 않게).
      return entries.some((entry) => entry.id === result.id) ? result : null
    },

    list() {
      return entries.slice()
    },

    remove(id) {
      const before = entries.length
      entries = entries.filter((entry) => entry.id !== id)
      if (entries.length === before) return false
      persist()
      return true
    },

    clear() {
      entries = []
      if (!storage) return
      try {
        storage.removeItem(key)
        degraded = false // 공간이 비었으니 다시 시도해볼 수 있다
      } catch {
        /* 지우지 못해도 메모리 목록은 비어 있다 */
      }
    },

    get size() {
      return entries.length
    },

    /** 새로고침 후에도 남는 저장소인지. */
    get isPersistent() {
      return canPersist()
    },

    /** 로드 중 버린 항목 수. */
    get droppedOnLoad() {
      return droppedOnLoad
    },
  }
}

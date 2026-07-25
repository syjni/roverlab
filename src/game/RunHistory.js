/**
 * RunResult / RunHistory — "이번 실행의 결과"를 비교 가능한 저장 단위로 만드는 모델 레이어.
 *
 * 개발 스펙 4-4의 RunResult 스키마를 그대로 담는다(Phase 4에서 mazeSnapshot / trail 완성).
 * 스펙에 없지만 추가한 것:
 *   - `version`: 스키마 세대. localStorage에 남은 지난 세대 기록을 로더가 골라 버릴 수 있게 한다
 *     (키의 `.v1`만으로는 mazeSnapshot/trail이 없던 기록과 있는 기록이 한 키에 섞인다).
 *   - `code`: 그 주행에 실제로 쓴 drive(sensor) 코드 전문. algorithmId만 남기면 예제를 고쳐서
 *     낸 결과를 "다시 실행"할 때 예제 원본이 로드되어 **다른 결과가 나온다.**
 *
 * 저장소는 `save / list / remove / clear` 인터페이스만 노출한다. 이 파일의 세션 스토어와
 * `history/RunHistoryStore.js`의 localStorage 구현체가 같은 인터페이스를 공유하므로,
 * 호출부(SimulatorPage)는 어느 쪽을 쓰든 코드가 같다.
 *
 * 이 파일은 DOM과 엔진 어디에도 의존하지 않는다 — 순수 데이터만 다룬다.
 */

/** 결과가 확정된(기록으로 남길 수 있는) 종료 상태들. */
export const RECORDABLE_STATUSES = ['finished', 'crashed', 'timeout']

/** RunResult 스키마 세대. 필드 구성이 바뀌면 올린다(로더가 다른 세대를 버린다). */
export const RUN_RESULT_VERSION = 1

/**
 * 저장할 trail 최대 포인트 수 (스펙 4-4: "필요시 다운샘플링(최대 500포인트)해 저장 용량 절약").
 * 엔진의 실시간 trail은 최대 1500포인트이므로 대략 1/3로 줄어든다.
 */
export const MAX_TRAIL_POINTS = 500

/** 저장할 코드 길이 상한. 붙여넣기 사고로 localStorage를 통째로 날려먹지 않게 자른다. */
export const MAX_CODE_LENGTH = 20000

/** 좌표를 소수 첫째 자리로 반올림한다 - 렌더링에는 충분하고 JSON 크기는 절반 이하가 된다. */
function roundCoord(value) {
  return Math.round(value * 10) / 10
}

/**
 * 궤적을 최대 max개로 균등 다운샘플링한다. **입력 배열을 수정하지 않고 새 배열을 만든다.**
 *
 * 참조를 그대로 담으면 안 되는 이유: `SimulationEngine.tick()`의 trail push는 "실행 중"
 * 가드 밖에 있어서, 주행이 끝난 뒤에도 차가 움직이면 계속 자란다. 저장된 RunResult가 나중에
 * 변하고, 저장 시점 길이도 500을 넘길 수 있다.
 *
 * 첫 점과 마지막 점은 반드시 남긴다(출발 위치와 최종 위치가 궤적의 의미를 결정하므로).
 */
export function downsampleTrail(points, max = MAX_TRAIL_POINTS) {
  if (!Array.isArray(points) || points.length === 0) return []

  const clean = points
    .filter((point) => point && Number.isFinite(point.x) && Number.isFinite(point.y))
    .map((point) => ({ x: roundCoord(point.x), y: roundCoord(point.y) }))

  if (clean.length <= max) return clean
  if (max <= 1) return [clean[0]]

  const sampled = []
  const step = (clean.length - 1) / (max - 1)
  for (let i = 0; i < max; i += 1) {
    sampled.push(clean[Math.round(i * step)])
  }
  return sampled
}

/** SerializedMaze를 얕게 깊이 복사한다(grid는 문자열 배열이므로 slice로 충분하다). */
function copySerializedMaze(snapshot) {
  if (!snapshot || typeof snapshot !== 'object' || !Array.isArray(snapshot.grid)) return null
  return {
    ...snapshot,
    start: { ...snapshot.start },
    goal: { ...snapshot.goal },
    grid: snapshot.grid.slice(),
  }
}

/** 세션 스토어가 유지하는 최대 기록 수. 넘치면 가장 오래된 것부터 버린다. */
export const DEFAULT_HISTORY_LIMIT = 12

function randomId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `run-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

function finiteOr(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

/** 기록으로 남길 수 있는 상태인지(= 주행이 끝났는지). */
export function isRecordableStatus(status) {
  return RECORDABLE_STATUSES.includes(status)
}

/**
 * engine.getRunSnapshot()의 결과 + 실행 당시 선택값(알고리즘/미로)을 합쳐 RunResult를 만든다.
 *
 * 지표를 다시 계산하지 않는다 — snapshot에 있는 값을 그대로 옮겨 담기만 한다.
 * 항상 새 plain object를 반환하므로, 반환값을 나중에 수정해도 snapshot에 영향이 없다.
 *
 * @param {{
 *   snapshot: object,
 *   algorithmId?: string,
 *   algorithmLabel?: string,
 *   mazeId?: string,
 *   mazeLabel?: string,
 *   mazeSnapshot?: object,
 *   trail?: {x:number, y:number}[],
 *   code?: string,
 *   id?: string,
 *   createdAt?: number,
 * }} input
 * @returns {object|null} 종료 상태가 아니면 null (실행 중/대기 중 결과는 기록하지 않는다).
 */
export function createRunResult({
  snapshot,
  algorithmId = 'unknown',
  algorithmLabel = '알 수 없는 알고리즘',
  mazeId = 'unknown',
  mazeLabel = '',
  mazeSnapshot = null,
  trail = [],
  code = '',
  id,
  createdAt,
} = {}) {
  const s = snapshot && typeof snapshot === 'object' ? snapshot : null
  if (!s || !isRecordableStatus(s.status)) return null

  return {
    version: RUN_RESULT_VERSION,
    id: id ?? randomId(),
    createdAt: finiteOr(createdAt, Date.now()),
    algorithmId,
    algorithmLabel,
    mazeId,
    mazeLabel,
    status: s.status,
    success: s.success === true || s.success === false ? s.success : null,
    runMode: typeof s.runMode === 'string' ? s.runMode : null,
    controlMode: typeof s.controlMode === 'string' ? s.controlMode : null,
    elapsedMs: finiteOr(s.elapsedMs, 0),
    mazeSize: s.mazeSize ? { rows: s.mazeSize.rows, cols: s.mazeSize.cols } : null,
    // 미로 썸네일 렌더링·재실행용. 스냅샷이 없으면(직렬화 불가한 미로 등) null로 두고,
    // 호출부가 "이 기록은 재실행할 수 없다"로 처리한다.
    mazeSnapshot: copySerializedMaze(mazeSnapshot),
    // 살아 있는 배열을 그대로 담지 않는다(downsampleTrail이 항상 새 배열을 만든다).
    trail: downsampleTrail(trail),
    code: typeof code === 'string' ? code.slice(0, MAX_CODE_LENGTH) : '',
    metrics: {
      // 스펙 이름(distanceTraveled = px 누적 이동거리)을 유지하고, UI가 바로 쓰는 셀 환산값을 함께 담는다.
      distanceTraveled: finiteOr(s.distancePx, 0),
      distanceCells: finiteOr(s.distanceCells, 0),
      collisionCount: finiteOr(s.collisions, 0),
      turnCount: finiteOr(s.turns, 0),
    },
  }
}

/**
 * 이번 세션 동안만 유지되는 RunHistoryStore 구현체.
 *
 * 새로고침하면 사라진다 — 영속 저장(localStorage `roverlab.runHistory.v1`)은 같은
 * save/list/remove/clear 인터페이스를 구현하는 다른 구현체로 갈아끼우면 된다.
 *
 * @param {{limit?: number}} options
 */
export function createSessionRunHistoryStore({ limit = DEFAULT_HISTORY_LIMIT } = {}) {
  /** @type {object[]} 최신 항목이 배열 앞에 온다. */
  let entries = []

  return {
    /** 저장하고 저장된 항목을 반환한다. null/비종료 결과는 무시하고 null을 반환한다. */
    save(result) {
      if (!result || typeof result !== 'object' || !isRecordableStatus(result.status)) return null
      entries = [result, ...entries].slice(0, limit)
      return result
    },

    /** 최신순 복사본. 호출자가 배열을 수정해도 저장소에는 영향이 없다. */
    list() {
      return entries.slice()
    },

    /** id로 하나 제거. 제거했으면 true. */
    remove(id) {
      const before = entries.length
      entries = entries.filter((entry) => entry.id !== id)
      return entries.length !== before
    },

    clear() {
      entries = []
    },

    get size() {
      return entries.length
    },
  }
}

/**
 * RunResult / RunHistory — "이번 실행의 결과"를 비교 가능한 저장 단위로 만드는 모델 레이어.
 *
 * 개발 스펙 4-4의 RunResult 스키마를 그대로 담는다(Phase 4에서 mazeSnapshot / trail 완성).
 * 스펙에 없지만 추가한 것:
 *   - `version`: 스키마 세대. localStorage에 남은 지난 세대 기록을 로더가 골라 버릴 수 있게 한다
 *     (키의 `.v1`만으로는 mazeSnapshot/trail이 없던 기록과 있는 기록이 한 키에 섞인다).
 *   - `code`: 그 주행에 실제로 쓴 drive(sensor) 코드 전문. algorithmId만 남기면 예제를 고쳐서
 *     낸 결과를 "다시 실행"할 때 예제 원본이 로드되어 **다른 결과가 나온다.**
 *   - `tuning`(F5, v2): 그 주행에 실제로 쓰인 하이퍼파라미터 스냅샷. 7장(PRD) 참고 — 같은
 *     미로·같은 코드라도 바닥 재질/모터 배율이 다르면 결과가 달라지는데, v1까지는 이 정보가
 *     전혀 저장되지 않아 비교표가 서로 다른 조건의 기록을 같은 조건처럼 보여줬다.
 *
 * 저장소는 `save / list / remove / clear` 인터페이스만 노출한다. 이 파일의 세션 스토어와
 * `history/RunHistoryStore.js`의 localStorage 구현체가 같은 인터페이스를 공유하므로,
 * 호출부(SimulatorPage)는 어느 쪽을 쓰든 코드가 같다.
 *
 * 이 파일은 DOM과 엔진 어디에도 의존하지 않는다 — 순수 데이터만 다룬다(carRatioOptions.js/
 * floorMaterials.js도 DOM 없는 데이터 모듈이라 기본값 상수를 그대로 재사용해도 이 원칙이 깨지지 않는다).
 */

import { DEFAULT_CAR_RATIO_ID, getCarRatioById } from '../car/carRatioOptions.js'
import { DEFAULT_FLOOR_MATERIAL_ID } from '../car/floorMaterials.js'

/** 결과가 확정된(기록으로 남길 수 있는) 종료 상태들. */
export const RECORDABLE_STATUSES = ['finished', 'crashed', 'timeout']

/**
 * RunResult 스키마 세대. 필드 구성이 바뀌면 올린다(로더가 다른 세대를 버린다).
 *
 * 1 → 2 (F5): `tuning` 필드 추가. 로컬스토리지 키(roverlab.runHistory.v1)는 그대로 두고
 * 레코드 내부 이 값만 올린다 - PRD 9장 "키는 최소한으로 올린다" 방침. 앞으로 F1/F3/F4가
 * tuning 안에 필드를 더 채워도(carWidthScale 실사용, sensorConfig 실값 등) **이 숫자를 또
 * 올리지 않는다** - normalizeTuning()이 없는 필드를 기본값으로 채워 넣으므로 스키마 자체의
 * "세대"가 바뀌는 게 아니라 "그 세대 안에서 필드가 늘어나는" 것으로 취급한다(아래
 * normalizeTuning 주석 참고). 이 숫자는 "레코드의 필드 구성 자체가 통째로 바뀌어 이전 세대를
 * 기계적으로 걸러내야 할 때"만 올린다.
 */
export const RUN_RESULT_VERSION = 2

/** RunHistoryStore가 로드 시 골라낼 수 있는 버전 범위. v1도 버리지 않고 승격 대상으로 남긴다. */
export function isSupportedRunResultVersion(version) {
  return Number.isInteger(version) && version >= 1 && version <= RUN_RESULT_VERSION
}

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

/**
 * tuning 필드의 기본값(PRD 7-3·8-3 "기본값 = 현행 동작"). formatTuningBadge/isDifferentTuning
 * (runHistoryUi.js)이 "기본값에서 얼마나 달라졌는가"를 판단하는 기준이자, normalizeTuning이
 * 개별 필드가 빠졌을 때 채우는 값이다.
 *
 * F1(차체 폭 슬라이더)·F3/F4(센서 각도/오프셋/on-off)가 아직 없어서, 지금은 carWidthScale이
 * 항상 "선택된 차체 비율이 요구하는 고정 폭"(carRatioOptions.widthScale)이고 sensorConfig는
 * 항상 null이다 - 사용자가 직접 조작할 수 있는 값이 아직 없기 때문이다. F1/F3/F4가 들어오면
 * SimulatorPage의 currentTuning()이 실제 슬라이더/패널 값을 그대로 흘려보내면 된다(아래
 * normalizeTuning은 이미 그 값을 받을 준비가 되어 있다).
 */
export const DEFAULT_TUNING = {
  carRatioId: DEFAULT_CAR_RATIO_ID,
  carWidthScale: getCarRatioById(DEFAULT_CAR_RATIO_ID).widthScale,
  bodyWidthPx: null, // 파생값 - 미로 cellSize에 따라 달라지므로 "기본"이 하나로 정해지지 않는다.
  bodyLengthPx: null, // 위와 동일한 이유로 기본값 없음(비교 판정에서 제외 - 아래 normalizeTuning 참고)
  floorMaterialId: DEFAULT_FLOOR_MATERIAL_ID,
  motorPowerScale: 1,
  turnPowerScale: 1,
  dragScale: 1,
  cellSize: null, // bodyWidthPx/bodyLengthPx와 같은 이유로 기본값 없음(표시/재현용 정보일 뿐)
  sensorConfig: null, // F3/F4 이전에는 "기본값이면 null" 규칙(PRD 7-3)이 자연히 성립한다.
}

/**
 * tuning 원본을 검증·보정한다.
 *
 * @param {*} raw createRunResult에 넘어온 tuning 입력(SimulatorPage의 currentTuning() 등)
 * @returns {object|null} raw가 없으면(null/undefined/객체가 아님) null - "이 기록에는 설정
 *   정보가 없다"는 뜻이다(v1 승격 기록이 대표적). raw가 있으면 알려진 필드만 골라 타입을
 *   검증하고, 없거나 잘못된 필드는 DEFAULT_TUNING으로 채운 **완전한** 객체를 돌려준다.
 *
 * ## 미지의 키를 어떻게 다루는가 (중요 - 지시사항 판단 기준)
 * `raw`에 있지만 아래 화이트리스트(TUNING_FIELD_TYPE)에 없는 키는 **조용히 버린다.**
 * 의도된 설계다: F1/F3/F4가 새 하이퍼파라미터를 추가할 때는 DEFAULT_TUNING과
 * TUNING_FIELD_TYPE에 필드 하나만 추가하면 되고, **RUN_RESULT_VERSION을 올릴 필요가 없다.**
 * 이유는 이렇다 - normalizeTuning은 항상 알려진 필드 전부를 채워서 돌려주므로(없으면 기본값),
 * "예전에 저장된 tuning 객체에 새 필드가 없다"는 상황이 read 시점에 자연히 사라진다. 그리고
 * 그 해석("이 필드가 그때는 기본값이었다")은 실제로 정확하다 - F1/F3/F4가 도입되기 전 세대의
 * 기록은 애초에 그 값을 조작할 방법이 없었으므로 기본값이었던 게 사실이다. 반대로 새 코드가
 * "예전 코드가 몰랐던 키"를 받는 상황(다운그레이드해서 열람하는 경우 등)에서도, 그 키가
 * 화이트리스트에 없으니 조용히 버려질 뿐 예외가 나지 않는다. 즉 화이트리스트 + 기본값 채움
 * 조합이 스키마 진화를 "버전 세대"가 아니라 "필드 추가"로 흡수한다.
 */
const TUNING_FIELD_TYPE = {
  carRatioId: 'string',
  carWidthScale: 'number',
  bodyWidthPx: 'number',
  bodyLengthPx: 'number',
  floorMaterialId: 'string',
  motorPowerScale: 'number',
  turnPowerScale: 'number',
  dragScale: 'number',
  cellSize: 'number',
  sensorConfig: 'object', // F3/F4가 들어오면 { front: {...}, ... } 형태의 실제 객체가 된다.
}

export function normalizeTuning(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null

  const normalized = {}
  for (const [field, expectedType] of Object.entries(TUNING_FIELD_TYPE)) {
    const value = raw[field]
    const fallback = DEFAULT_TUNING[field]
    if (expectedType === 'number') {
      normalized[field] = typeof value === 'number' && Number.isFinite(value) ? value : fallback
    } else if (expectedType === 'string') {
      normalized[field] = typeof value === 'string' && value ? value : fallback
    } else {
      // 'object' (sensorConfig 전용): F3/F4 이전에는 항상 fallback(null)로 떨어진다.
      normalized[field] = value && typeof value === 'object' && !Array.isArray(value) ? value : fallback
    }
  }
  return normalized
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
 *   tuning?: object,
 *   id?: string,
 *   createdAt?: number,
 * }} input
 *   tuning(F5): 그 주행 당시 실제로 쓰인 하이퍼파라미터(SimulatorPage.currentTuning() 등).
 *   생략하거나 형식이 잘못되면 DEFAULT_TUNING(모든 값이 기본값)으로 채워진다 - createRunResult가
 *   호출됐다는 것 자체가 "이번 실행이 있었다"는 뜻이므로, 이 함수를 거쳐 만들어지는 기록은
 *   tuning이 절대 null이 되지 않는다("정보 자체가 없다"는 null은 v1 기록을 승격할 때만
 *   나온다 - upgradeRunResult는 이 함수를 거치지 않고 tuning: null을 직접 넣는다).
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
  tuning,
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
    // F5(v2): 실행 당시 하이퍼파라미터. 지금 시점엔 F1/F3/F4가 없어 사실상 항상
    // DEFAULT_TUNING과 같은 값이 들어오지만, 필드 자체와 경로는 미리 뚫어둔다.
    // normalizeTuning이 null을 돌려줄 수 있는 경우(입력이 없거나 잘못됨)는 여기서 항상
    // DEFAULT_TUNING으로 덮는다 - "정보 없음"(null)은 v1 승격 기록만의 것으로 남겨둔다.
    tuning: normalizeTuning(tuning) ?? { ...DEFAULT_TUNING },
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
 * 이전 세대 RunResult를 현재 스키마로 승격한다(로더가 호출 - RunHistoryStore.load 참고).
 * 이미 현재 버전이면 그대로 돌려준다(불필요한 복사를 피한다).
 *
 * v1 → v2: `tuning: null`을 채운다("승격이냐 폐기냐" 중 승격을 택함 - PRD 7-4 방침. v1
 * 시절에는 어떤 하이퍼파라미터로 뛰었는지 정보 자체가 없었으므로, DEFAULT_TUNING으로
 * 채우면 "실제로는 몰랐던 것"을 "기본값이었다"로 거짓 확정하게 된다 - 그래서 tuning
 * 필드만은 normalizeTuning(null)과 동일하게 null로 두고, UI가 "설정 정보 없음"으로
 * 구분해서 보여준다).
 *
 * @param {object} result isUsableResult를 통과한(= isSupportedRunResultVersion인) 레코드
 * @returns {object} 항상 새 객체(입력을 변경하지 않는다)
 */
export function upgradeRunResult(result) {
  if (!result || typeof result !== 'object') return result
  if (result.version === RUN_RESULT_VERSION) return result
  if (result.version === 1) {
    return { ...result, version: RUN_RESULT_VERSION, tuning: null }
  }
  // 알려지지 않은 다른 버전(이론상 isSupportedRunResultVersion을 통과한 시점엔 없어야 함) -
  // 승격 방법을 모르니 손대지 않고 그대로 돌려준다.
  return result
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

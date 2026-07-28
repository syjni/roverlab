/**
 * RunHistory 표시용 순수 포맷/매핑 모듈 (runMetricsUi.js와 같은 역할, 대상이 RunResult).
 *
 * DOM을 만지지 않고 엔진에 접근하지 않는다 — RunResult 배열을 받아 "표시용 뷰모델"만 만든다.
 * 지표를 다시 계산하지 않으며, 입력 배열/객체를 수정하지 않는다.
 */

import { formatElapsed, formatRunMode, formatStatus } from './runMetricsUi.js'
import { DEFAULT_TUNING } from '../game/RunHistory.js'
import { getCarRatioById } from '../car/carRatioOptions.js'
import { getFloorMaterialById } from '../car/floorMaterials.js'
import { countEnabledSensors } from '../car/sensorConfig.js'

/** 알고리즘 구분색으로 쓸 CSS 변수 목록 (style.css의 --algo-* 와 1:1). */
export const ALGO_COLOR_VARS = [
  'var(--algo-b)',
  'var(--algo-c)',
  'var(--algo-d)',
  'var(--algo-e)',
  'var(--algo-f)',
  'var(--algo-g)',
  'var(--algo-a)',
]

/** 비교표에서 "낮을수록 좋은" 열들. 최소값에 별표를 붙이는 기준이 된다. */
export const LOWER_IS_BETTER_KEYS = ['elapsedMs', 'distanceCells', 'collisions', 'turns']

/**
 * 알고리즘 id → 안정적인 구분색.
 * 알려진 id 목록(예제 알고리즘 순서)에 있으면 그 순서를 쓰고, 없으면 문자열 해시로 정한다.
 * 같은 id는 언제 호출해도 항상 같은 색을 받는다.
 */
export function getAlgorithmColor(algorithmId, knownIds = []) {
  const index = knownIds.indexOf(algorithmId)
  if (index >= 0) return ALGO_COLOR_VARS[index % ALGO_COLOR_VARS.length]

  const key = String(algorithmId ?? '')
  let hash = 0
  for (let i = 0; i < key.length; i += 1) hash = (hash * 31 + key.charCodeAt(i)) % 9973
  return ALGO_COLOR_VARS[hash % ALGO_COLOR_VARS.length]
}

/** 미로 크기 {rows, cols} → "12 × 12". */
export function formatMazeDimensions(mazeSize) {
  if (!mazeSize) return '—'
  const { rows, cols } = mazeSize
  if (!Number.isFinite(rows) || !Number.isFinite(cols)) return '—'
  return `${rows} × ${cols}`
}

/** 저장 시각 → "07.25 14:32" (같은 세션 안에서 순서를 알아보는 용도라 연도는 생략). */
export function formatRecordedAt(createdAt) {
  if (!Number.isFinite(createdAt)) return '—'
  const date = new Date(createdAt)
  const pad = (n) => String(n).padStart(2, '0')
  return `${pad(date.getMonth() + 1)}.${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** 종료 상태 → 결과 배지 문구. */
export function formatOutcome(status) {
  if (status === 'finished') return '완주'
  if (status === 'crashed') return '충돌'
  if (status === 'timeout') return '시간 초과'
  return '—'
}

// ── F5: 설정(tuning) 배지 ──────────────────────────────────────────────────
//
// 두 가지를 구분해야 한다(둘 다 PRD 7-5):
//   1) formatTuningBadge(tuning) - 이 기록 "하나"가 전역 기본값(DEFAULT_TUNING)에서
//      얼마나 달라졌는지. 다른 행과 무관하게 항상 같은 결과를 낸다("기본" / "미끄러움 ·
//      모터150%" / "설정 정보 없음").
//   2) isDifferentTuning(a, b) - 두 기록의 설정이 서로 같은지. toCompareView가 "기준(가장
//      최근) 행"과 비교해 경고 배너·★ 조건에 쓴다.
//
// bodyWidthPx/bodyLengthPx/cellSize는 배지 비교에서 뺀다 - 미로(cellSize)만 바뀌어도
// 값이 달라지는 파생/표시용 정보라, 여기 넣으면 "미로만 바꿨는데 설정이 바뀐 것"으로
// 오판한다. carWidthScale은 F1(4-10) 이전에는 carRatioId가 정하는 종속값이라 뺐었지만,
// 차폭 슬라이더가 들어와 carRatioId와 독립적으로 바뀌는 값이 된 이상 빼두면 "차폭만 다른
// 두 기록"이 배지/★ 비교에서 "같은 설정"으로 오판된다 - 그래서 다시 넣는다.
const TUNING_DIFF_FIELDS = [
  'carRatioId',
  'carWidthScale',
  'floorMaterialId',
  'motorPowerScale',
  'turnPowerScale',
  'dragScale',
  'sensorConfig',
]

/** 두 tuning 값이 사실상 같은 필드값을 갖는지(참조 동일성이 아니라 값 비교). */
function tuningFieldEquals(a, b) {
  if (a === b) return true
  if (a && typeof a === 'object' && b && typeof b === 'object') return JSON.stringify(a) === JSON.stringify(b)
  return false
}

/**
 * 두 tuning이 다른지 판단한다. 비교 대상 필드는 TUNING_DIFF_FIELDS만 본다.
 *
 * 하나라도 null(= 설정 정보 없음, v1 승격 기록)이면 **다르다고 본다** - "모르는 것"과
 * "같다고 확인된 것"은 다르다. sensor.js의 null(꺼진 센서) 처리와 같은 fail-safe 원칙:
 * 확인할 수 없으면 "같다"고 낙관하지 않는다.
 */
export function isDifferentTuning(a, b) {
  if (a === null || b === null || a === undefined || b === undefined) return true
  return TUNING_DIFF_FIELDS.some((field) => !tuningFieldEquals(a[field], b[field]))
}

const FLOOR_SHORT_LABEL = { concrete: '콘크리트', slippery: '미끄러움' }

/** tuning 하나 → 비교표 "설정" 컬럼 배지 뷰모델 { text, variant, title }. */
export function formatTuningBadge(tuning) {
  if (tuning === null || tuning === undefined) {
    return { text: '설정 정보 없음', variant: 'unknown', title: '이전 버전에서 저장된 기록이라 설정 정보가 없습니다.' }
  }

  const parts = []
  if (tuning.carRatioId && tuning.carRatioId !== DEFAULT_TUNING.carRatioId) {
    parts.push(`차체 ${getCarRatioById(tuning.carRatioId).label}`)
  }
  // F1(4-10): 차폭은 이제 슬라이더로 carRatioId와 독립적으로 바뀐다 - TUNING_DIFF_FIELDS에
  // 추가한 것과 같은 이유로, 배지 문구에도 반영해야 "차폭만 다른" 기록이 "기본"으로 보이지 않는다.
  if (Number.isFinite(tuning.carWidthScale) && tuning.carWidthScale !== DEFAULT_TUNING.carWidthScale) {
    parts.push(`차폭${Math.round(tuning.carWidthScale * 100)}%`)
  }
  if (tuning.floorMaterialId && tuning.floorMaterialId !== DEFAULT_TUNING.floorMaterialId) {
    parts.push(FLOOR_SHORT_LABEL[tuning.floorMaterialId] ?? getFloorMaterialById(tuning.floorMaterialId).label)
  }
  if (Number.isFinite(tuning.motorPowerScale) && tuning.motorPowerScale !== DEFAULT_TUNING.motorPowerScale) {
    parts.push(`모터${Math.round(tuning.motorPowerScale * 100)}%`)
  }
  if (Number.isFinite(tuning.turnPowerScale) && tuning.turnPowerScale !== DEFAULT_TUNING.turnPowerScale) {
    parts.push(`회전${Math.round(tuning.turnPowerScale * 100)}%`)
  }
  if (Number.isFinite(tuning.dragScale) && tuning.dragScale !== DEFAULT_TUNING.dragScale) {
    parts.push(`저항${Math.round(tuning.dragScale * 100)}%`)
  }
  if (tuning.sensorConfig && typeof tuning.sensorConfig === 'object') {
    parts.push(`센서 ${countEnabledSensors(tuning.sensorConfig)}/5`)
  }

  if (parts.length === 0) {
    return { text: '기본', variant: 'default', title: '모든 설정이 기본값입니다.' }
  }
  return { text: parts.join(' · '), variant: 'modified', title: parts.join(' · ') }
}

/** RunResult 하나 → 비교표/기록 목록이 공통으로 쓰는 행 뷰모델. */
export function toRunResultRow(result, knownAlgorithmIds = []) {
  const metrics = result?.metrics ?? {}
  const elapsedMs = Number.isFinite(result?.elapsedMs) ? result.elapsedMs : 0
  const distanceCells = Number.isFinite(metrics.distanceCells) ? metrics.distanceCells : 0
  const collisions = Number.isFinite(metrics.collisionCount) ? metrics.collisionCount : 0
  const turns = Number.isFinite(metrics.turnCount) ? metrics.turnCount : 0
  const tuning = result?.tuning ?? null
  const tuningBadge = formatTuningBadge(tuning)

  return {
    id: result?.id ?? '',
    algorithmLabel: result?.algorithmLabel ?? '—',
    color: getAlgorithmColor(result?.algorithmId, knownAlgorithmIds),
    status: result?.status ?? 'idle',
    statusText: formatStatus(result?.status),
    outcomeText: formatOutcome(result?.status),
    runModeText: formatRunMode(result?.runMode),
    mazeLabel: result?.mazeLabel || formatMazeDimensions(result?.mazeSize),
    mazeId: result?.mazeId ?? 'unknown',
    mazeText: formatMazeDimensions(result?.mazeSize),
    recordedAtText: formatRecordedAt(result?.createdAt),
    // 정렬/최소값 비교용 원시값
    elapsedMs,
    distanceCells,
    collisions,
    turns,
    // 표시용 문자열
    elapsedText: formatElapsed(elapsedMs),
    distanceText: `${distanceCells.toFixed(1)}칸`,
    collisionsText: `${collisions}회`,
    turnsText: `${turns}회`,
    // F5: 설정(tuning) - 원본 객체(비교용)와 배지 표시 문구를 함께 담는다.
    tuning,
    tuningText: tuningBadge.text,
    tuningTitle: tuningBadge.title,
    tuningVariant: tuningBadge.variant,
  }
}

/**
 * RunResult 배열 → 비교표 뷰모델.
 *
 * - 행은 저장된 순서(최신 우선)를 그대로 유지한다. 같은 알고리즘을 설정만 바꿔 여러 번
 *   돌려보는 것도 유효한 실험이므로 알고리즘 단위로 합치지 않는다.
 * - 별표(최소값)는 "완주한 결과들"끼리만 비교한다. 충돌/시간초과로 끝난 실행의 시간이
 *   더 짧다고 더 좋은 것은 아니기 때문.
 * - 기준 미로는 가장 최근 결과의 미로다. 미로가 다른 행은 isDifferentMaze로 표시해
 *   "같은 조건 비교"가 아님을 UI가 알려줄 수 있게 한다.
 * - **별표는 기준 미로 행들끼리만 비교한다.** 예전에는 완주한 모든 행에서 최소값을 찾았기
 *   때문에, 더 쉬운 다른 미로에서 나온 기록이 최소값을 가져가면 그 행에 ★가 붙고 기준 미로의
 *   진짜 1등에는 안 붙었다. "낮을수록 좋다"는 표시가 조건이 다른 실행끼리 붙으면 거짓말이 된다.
 * - **(F5) 별표는 기준 tuning과 같은 행들끼리만 비교한다.** 미로와 같은 이유 - 나무 바닥
 *   기록과 모터 150% 기록을 나란히 두고 최소값을 매기면 "설정이 다른 기록끼리 최고를 매기는"
 *   원래 결함이 그대로 재현된다. tuning이 null(설정 정보 없음)인 행은 기준과 같은지 확인할
 *   방법이 없으므로 항상 "다르다"로 본다(isDifferentTuning 참고).
 */
export function toCompareView(results, knownAlgorithmIds = []) {
  const list = Array.isArray(results) ? results : []
  const rows = list.map((result) => toRunResultRow(result, knownAlgorithmIds))

  const baselineMazeId = rows.length > 0 ? rows[0].mazeId : null
  const baselineMazeText = rows.length > 0 ? rows[0].mazeText : '—'
  const baselineTuning = rows.length > 0 ? rows[0].tuning : null

  const isBaseline = (row) => row.mazeId === baselineMazeId
  const matchesBaselineTuning = (row) => !isDifferentTuning(row.tuning, baselineTuning)
  // 별표 후보: 기준 미로 + 기준 tuning에서 완주한 행들만.
  const finished = rows.filter((row) => isBaseline(row) && row.status === 'finished' && matchesBaselineTuning(row))
  const best = {}
  for (const key of LOWER_IS_BETTER_KEYS) {
    best[key] = finished.length > 0 ? Math.min(...finished.map((row) => row[key])) : null
  }
  // 완주 결과가 하나뿐이면 별표를 달지 않는다(비교 대상이 없으므로 정보가 없다).
  const comparable = finished.length > 1

  return {
    count: rows.length,
    isEmpty: rows.length === 0,
    baselineMazeText,
    hasMixedMazes: rows.some((row) => !isBaseline(row)),
    // F5: 미로는 같아도 설정이 섞여 있으면 비교 결과 해석에 주의가 필요하다(PRD 7-5 (2)).
    hasMixedTuning: rows.some((row) => isDifferentTuning(row.tuning, baselineTuning)),
    rows: rows.map((row) => {
      const scored = comparable && isBaseline(row) && row.status === 'finished' && matchesBaselineTuning(row)
      return {
        ...row,
        isDifferentMaze: !isBaseline(row),
        isDifferentTuning: isDifferentTuning(row.tuning, baselineTuning),
        bestElapsed: scored && row.elapsedMs === best.elapsedMs,
        bestDistance: scored && row.distanceCells === best.distanceCells,
        bestCollisions: scored && row.collisions === best.collisions,
        bestTurns: scored && row.turns === best.turns,
      }
    }),
  }
}

/** RunResult 하나 → 최근 실행 기록 항목 뷰모델. */
export function toHistoryItemView(result, knownAlgorithmIds = []) {
  const row = toRunResultRow(result, knownAlgorithmIds)
  return {
    ...row,
    metaText: [row.elapsedText, row.distanceText, `충돌 ${row.collisions}`, row.recordedAtText].join(' · '),
  }
}

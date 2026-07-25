/**
 * RunHistory 표시용 순수 포맷/매핑 모듈 (runMetricsUi.js와 같은 역할, 대상이 RunResult).
 *
 * DOM을 만지지 않고 엔진에 접근하지 않는다 — RunResult 배열을 받아 "표시용 뷰모델"만 만든다.
 * 지표를 다시 계산하지 않으며, 입력 배열/객체를 수정하지 않는다.
 */

import { formatElapsed, formatRunMode, formatStatus } from './runMetricsUi.js'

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

/** RunResult 하나 → 비교표/기록 목록이 공통으로 쓰는 행 뷰모델. */
export function toRunResultRow(result, knownAlgorithmIds = []) {
  const metrics = result?.metrics ?? {}
  const elapsedMs = Number.isFinite(result?.elapsedMs) ? result.elapsedMs : 0
  const distanceCells = Number.isFinite(metrics.distanceCells) ? metrics.distanceCells : 0
  const collisions = Number.isFinite(metrics.collisionCount) ? metrics.collisionCount : 0
  const turns = Number.isFinite(metrics.turnCount) ? metrics.turnCount : 0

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
 */
export function toCompareView(results, knownAlgorithmIds = []) {
  const list = Array.isArray(results) ? results : []
  const rows = list.map((result) => toRunResultRow(result, knownAlgorithmIds))

  const baselineMazeId = rows.length > 0 ? rows[0].mazeId : null
  const baselineMazeText = rows.length > 0 ? rows[0].mazeText : '—'

  const isBaseline = (row) => row.mazeId === baselineMazeId
  // 별표 후보: 기준 미로에서 완주한 행들만.
  const finished = rows.filter((row) => isBaseline(row) && row.status === 'finished')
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
    rows: rows.map((row) => {
      const scored = comparable && isBaseline(row) && row.status === 'finished'
      return {
        ...row,
        isDifferentMaze: !isBaseline(row),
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

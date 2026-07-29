/**
 * Phase 2C: 주행 지표(engine.getRunSnapshot())를 화면에 표시하기 위한 순수 포맷/매핑 모듈.
 *
 * 이 모듈은 DOM을 탐색하거나 엔진에 접근하지 않는다 - snapshot(plain object) 하나를 받아
 * "표시용 문자열/상태"로 바꾸기만 한다. 지표를 다시 계산하지 않으며, 입력 snapshot을 수정하지 않는다.
 * (실제 지표 계산은 src/game/RunMetrics.js, 수집은 SimulationEngine이 담당한다.)
 */

/** RunManager/RunMetrics status → Run Metrics 패널 표시 문구 (헤더 배지와 의미를 공유하되 더 명시적). */
export const RUN_STATUS_TEXT = {
  idle: '실행 전',
  running: '실행 중',
  finished: '주행 완료',
  crashed: '충돌 종료',
  timeout: '시간 초과',
}

/** controlMode → 읽기 쉬운 표기. mixed는 경고가 아니라 "수동+자동 함께 사용"의 중립 상태. */
export const CONTROL_MODE_TEXT = {
  manual: 'MANUAL',
  auto: 'AUTO',
  mixed: 'MIXED',
}

/** 결과가 확정된(요약을 보여줄) 종료 상태들. */
export const TERMINAL_STATUSES = ['finished', 'crashed', 'timeout']

function finiteOrNull(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

/** 셀 거리: 소수점 1자리. 값이 없으면 대시. */
export function formatDistanceCells(value) {
  const n = finiteOrNull(value)
  return n === null ? '—' : n.toFixed(1)
}

/** px 거리: 소수점 1자리(보조 정보). 값이 없으면 대시. */
export function formatDistancePx(value) {
  const n = finiteOrNull(value)
  return n === null ? '—' : n.toFixed(1)
}

/** 충돌/회전 등 개수: 정수. 값이 없으면 0. */
export function formatCount(value) {
  const n = finiteOrNull(value)
  return n === null ? '0' : String(Math.round(n))
}

/** 제어 방식: manual/auto/mixed → 대문자 표기, 그 외(null 포함) → 대시. */
export function formatControlMode(value) {
  return CONTROL_MODE_TEXT[value] ?? '—'
}

/** 실행 상태 문구. 알 수 없으면 대시. */
export function formatStatus(value) {
  return RUN_STATUS_TEXT[value] ?? '—'
}

/** 성공 여부: true→성공 / false→실패 / null(그 외)→결과 없음. 색 없이도 읽을 수 있는 텍스트. */
export function formatSuccess(value) {
  if (value === true) return '성공'
  if (value === false) return '실패'
  return '결과 없음'
}

/** 주행 모드: easy→Easy / hard→Hard / 그 외→대시. */
export function formatRunMode(value) {
  if (value === 'easy') return 'Easy'
  if (value === 'hard') return 'Hard'
  return '—'
}

/** 미로 크기 {rows, cols} → "6 × 6". 값이 없거나 이상하면 대시. (모델은 객체를 유지, 문자열은 UI에서만) */
export function formatMazeSize(mazeSize) {
  if (!mazeSize || typeof mazeSize !== 'object') return '—'
  const rows = finiteOrNull(mazeSize.rows)
  const cols = finiteOrNull(mazeSize.cols)
  if (rows === null || cols === null) return '—'
  return `${rows} × ${cols}`
}

/** 경과 시간(ms) → "12.34초" (헤더 타이머와 동일한 소수점 2자리). */
export function formatElapsed(elapsedMs) {
  const n = finiteOrNull(elapsedMs)
  return `${((n ?? 0) / 1000).toFixed(2)}초`
}

/** 결과가 확정된 종료 상태인지. */
export function isTerminalStatus(status) {
  return TERMINAL_STATUSES.includes(status)
}

/**
 * snapshot을 표시용 뷰모델로 변환한다(순수 함수 - 입력을 수정하지 않는다).
 * snapshot이 null/이상값이어도 안전한 기본값(idle/대시/0)으로 폴백한다.
 */
export function toRunMetricsView(snapshot) {
  const s = snapshot && typeof snapshot === 'object' ? snapshot : {}
  const status = typeof s.status === 'string' ? s.status : 'idle'
  return {
    status,
    statusText: formatStatus(status),
    success: s.success === true || s.success === false ? s.success : null,
    successText: formatSuccess(s.success),
    isTerminal: isTerminalStatus(status),
    distanceCells: formatDistanceCells(s.distanceCells),
    distancePx: formatDistancePx(s.distancePx),
    collisions: formatCount(s.collisions),
    turns: formatCount(s.turns),
    controlMode: formatControlMode(s.controlMode),
    runMode: formatRunMode(s.runMode),
    mazeSize: formatMazeSize(s.mazeSize),
    elapsed: formatElapsed(s.elapsedMs),
  }
}

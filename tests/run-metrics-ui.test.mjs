import test from 'node:test'
import assert from 'node:assert/strict'

import {
  formatDistanceCells,
  formatDistancePx,
  formatCount,
  formatControlMode,
  formatStatus,
  formatSuccess,
  formatRunMode,
  formatMazeSize,
  formatElapsed,
  isTerminalStatus,
  toRunMetricsView,
} from '../src/ui/runMetricsUi.js'

/**
 * Phase 2C: Run Metrics 표시용 순수 포맷/매핑 모듈 단위 테스트.
 * DOM/엔진 없이 snapshot → 표시 문자열 변환만 검증한다.
 */

// --- 거리 포맷 ---

test('거리(cells): 소수점 1자리로 표시, 값 없으면 대시', () => {
  assert.equal(formatDistanceCells(12.44), '12.4')
  assert.equal(formatDistanceCells(0), '0.0')
  assert.equal(formatDistanceCells(null), '—')
  assert.equal(formatDistanceCells('x'), '—')
  assert.equal(formatDistanceCells(Infinity), '—')
})

test('거리(px): 소수점 1자리로 표시, 값 없으면 대시', () => {
  assert.equal(formatDistancePx(628.24), '628.2')
  assert.equal(formatDistancePx(0), '0.0')
  assert.equal(formatDistancePx(undefined), '—')
})

// --- 개수 포맷 ---

test('개수: 정수로 표시, 값 없으면 0', () => {
  assert.equal(formatCount(0), '0')
  assert.equal(formatCount(3), '3')
  assert.equal(formatCount(14.6), '15')
  assert.equal(formatCount(null), '0')
  assert.equal(formatCount('x'), '0')
})

// --- 제어 방식 매핑 ---

test('controlMode 매핑: manual/auto/mixed → 대문자, 그 외 → 대시', () => {
  assert.equal(formatControlMode('manual'), 'MANUAL')
  assert.equal(formatControlMode('auto'), 'AUTO')
  assert.equal(formatControlMode('mixed'), 'MIXED')
  assert.equal(formatControlMode(null), '—')
  assert.equal(formatControlMode('weird'), '—')
})

// --- 상태 / 성공 매핑 ---

test('status 매핑: 각 상태의 한국어 문구, 알 수 없으면 대시', () => {
  assert.equal(formatStatus('idle'), '실행 전')
  assert.equal(formatStatus('running'), '실행 중')
  assert.equal(formatStatus('finished'), '주행 완료')
  assert.equal(formatStatus('crashed'), '충돌 종료')
  assert.equal(formatStatus('timeout'), '시간 초과')
  assert.equal(formatStatus('nope'), '—')
})

test('success 매핑: true/false/null', () => {
  assert.equal(formatSuccess(true), '성공')
  assert.equal(formatSuccess(false), '실패')
  assert.equal(formatSuccess(null), '결과 없음')
  assert.equal(formatSuccess(undefined), '결과 없음')
})

test('isTerminalStatus: 종료 상태만 true', () => {
  assert.equal(isTerminalStatus('finished'), true)
  assert.equal(isTerminalStatus('crashed'), true)
  assert.equal(isTerminalStatus('timeout'), true)
  assert.equal(isTerminalStatus('running'), false)
  assert.equal(isTerminalStatus('idle'), false)
})

// --- 모드 / 미로 크기 ---

test('runMode 매핑: easy/hard, 그 외 대시', () => {
  assert.equal(formatRunMode('easy'), 'Easy')
  assert.equal(formatRunMode('hard'), 'Hard')
  assert.equal(formatRunMode(null), '—')
})

test('mazeSize 표시: {rows,cols} → "6 × 6", 값 없거나 이상하면 대시', () => {
  assert.equal(formatMazeSize({ rows: 6, cols: 6 }), '6 × 6')
  assert.equal(formatMazeSize({ rows: 12, cols: 8 }), '12 × 8')
  assert.equal(formatMazeSize(null), '—')
  assert.equal(formatMazeSize({ rows: 6 }), '—')
  assert.equal(formatMazeSize('12x12'), '—')
})

test('elapsed 표시: ms → 초 (소수점 2자리)', () => {
  assert.equal(formatElapsed(12340), '12.34초')
  assert.equal(formatElapsed(0), '0.00초')
  assert.equal(formatElapsed(null), '0.00초')
})

// --- 통합 뷰모델 & 안전성 ---

test('toRunMetricsView: 종료 스냅샷을 표시용 뷰모델로 변환', () => {
  const snap = {
    status: 'finished',
    success: true,
    elapsedMs: 12340,
    distancePx: 842.5,
    distanceCells: 16.85,
    collisions: 1,
    turns: 7,
    controlMode: 'mixed',
    runMode: 'easy',
    mazeSize: { rows: 12, cols: 12 },
  }
  const v = toRunMetricsView(snap)
  assert.equal(v.status, 'finished')
  assert.equal(v.statusText, '주행 완료')
  assert.equal(v.success, true)
  assert.equal(v.successText, '성공')
  assert.equal(v.isTerminal, true)
  assert.equal(v.distanceCells, '16.9')
  assert.equal(v.distancePx, '842.5')
  assert.equal(v.collisions, '1')
  assert.equal(v.turns, '7')
  assert.equal(v.controlMode, 'MIXED')
  assert.equal(v.runMode, 'Easy')
  assert.equal(v.mazeSize, '12 × 12')
  assert.equal(v.elapsed, '12.34초')
})

test('toRunMetricsView: null/이상 입력도 안전하게 폴백한다', () => {
  const v = toRunMetricsView(null)
  assert.equal(v.status, 'idle')
  assert.equal(v.statusText, '실행 전')
  assert.equal(v.success, null)
  assert.equal(v.isTerminal, false)
  assert.equal(v.distanceCells, '—')
  assert.equal(v.collisions, '0')
  assert.equal(v.controlMode, '—')
  assert.equal(v.mazeSize, '—')
  assert.equal(v.elapsed, '0.00초')
})

test('toRunMetricsView: 입력 snapshot을 수정하지 않는다(순수 함수)', () => {
  const snap = Object.freeze({
    status: 'running',
    success: null,
    elapsedMs: 500,
    distancePx: 10,
    distanceCells: 0.2,
    collisions: 0,
    turns: 0,
    controlMode: 'manual',
    runMode: 'hard',
    mazeSize: Object.freeze({ rows: 6, cols: 6 }),
  })
  const before = JSON.stringify(snap)
  const v = toRunMetricsView(snap) // frozen 입력이라 수정 시 예외가 났을 것
  assert.equal(JSON.stringify(snap), before)
  assert.equal(v.controlMode, 'MANUAL')
  assert.equal(v.runMode, 'Hard')
})

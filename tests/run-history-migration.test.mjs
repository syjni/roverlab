import test from 'node:test'
import assert from 'node:assert/strict'

import {
  createRunResult,
  upgradeRunResult,
  normalizeTuning,
  isSupportedRunResultVersion,
  RUN_RESULT_VERSION,
  DEFAULT_TUNING,
} from '../src/game/RunHistory.js'
import { createLocalRunHistoryStore, RUN_HISTORY_KEY } from '../src/history/RunHistoryStore.js'
import { createMemoryStorage } from '../src/history/safeStorage.js'
import { toRunResultRow } from '../src/ui/runHistoryUi.js'

/**
 * F5(4-6) — RUN_RESULT_VERSION 1→2 + tuning + v1 마이그레이션.
 * PRD 07.27_4차_기능개선안.md 7-3/7-4절, 9장.
 */

function snapshot(overrides = {}) {
  return {
    status: 'finished',
    success: true,
    elapsedMs: 4230,
    distancePx: 512.5,
    distanceCells: 11.64,
    collisions: 2,
    turns: 5,
    controlMode: 'auto',
    runMode: 'easy',
    mazeSize: { rows: 12, cols: 12 },
    ...overrides,
  }
}

/** RunHistoryStore가 로드하는 v1 시절 RunResult 모양(그때는 tuning 필드 자체가 없었다). */
function v1Record(overrides = {}) {
  return {
    version: 1,
    id: 'v1-record',
    createdAt: 1_700_000_000_000,
    algorithmId: 'left-hand',
    algorithmLabel: '좌수법',
    mazeId: 'preset-medium#abc',
    mazeLabel: '보통',
    status: 'finished',
    success: true,
    runMode: 'easy',
    controlMode: 'auto',
    elapsedMs: 5000,
    mazeSize: { rows: 10, cols: 10 },
    mazeSnapshot: null,
    trail: [],
    code: 'function drive(){return {}}',
    metrics: { distanceTraveled: 100, distanceCells: 5, collisionCount: 0, turnCount: 3 },
    // tuning 필드 자체가 없다 - v1 스키마엔 존재하지 않았다.
    ...overrides,
  }
}

// ---------------------------------------------------------------------------
// RUN_RESULT_VERSION / isSupportedRunResultVersion
// ---------------------------------------------------------------------------

test('RUN_RESULT_VERSION은 2다 (F5: tuning 필드 추가)', () => {
  assert.equal(RUN_RESULT_VERSION, 2)
})

test('isSupportedRunResultVersion: 1과 2는 지원, 0/음수/미래버전/비정수는 거부', () => {
  assert.equal(isSupportedRunResultVersion(1), true)
  assert.equal(isSupportedRunResultVersion(2), true)
  assert.equal(isSupportedRunResultVersion(0), false)
  assert.equal(isSupportedRunResultVersion(-1), false)
  assert.equal(isSupportedRunResultVersion(3), false)
  assert.equal(isSupportedRunResultVersion(99), false)
  assert.equal(isSupportedRunResultVersion(1.5), false)
  assert.equal(isSupportedRunResultVersion(undefined), false)
  assert.equal(isSupportedRunResultVersion(null), false)
  assert.equal(isSupportedRunResultVersion('1'), false)
})

// ---------------------------------------------------------------------------
// normalizeTuning
// ---------------------------------------------------------------------------

test('normalizeTuning: 없거나 객체가 아니면 null (정보 자체가 없다는 뜻)', () => {
  assert.equal(normalizeTuning(null), null)
  assert.equal(normalizeTuning(undefined), null)
  assert.equal(normalizeTuning('x'), null)
  assert.equal(normalizeTuning(42), null)
  assert.equal(normalizeTuning([1, 2, 3]), null)
})

test('normalizeTuning: 빈 객체는 DEFAULT_TUNING과 동일한 값으로 채워진다', () => {
  assert.deepEqual(normalizeTuning({}), DEFAULT_TUNING)
})

test('normalizeTuning: 알려진 필드만 타입 검증 후 반영하고, 나머지는 기본값으로 채운다', () => {
  const result = normalizeTuning({ floorMaterialId: 'slippery', motorPowerScale: 1.5 })
  assert.equal(result.floorMaterialId, 'slippery')
  assert.equal(result.motorPowerScale, 1.5)
  // 명시하지 않은 필드는 기본값
  assert.equal(result.carRatioId, DEFAULT_TUNING.carRatioId)
  assert.equal(result.turnPowerScale, 1)
  assert.equal(result.sensorConfig, null)
})

test('normalizeTuning: 타입이 잘못된 필드는 기본값으로 폴백한다(던지지 않는다)', () => {
  const result = normalizeTuning({ motorPowerScale: 'fast', floorMaterialId: 123, carRatioId: null })
  assert.equal(result.motorPowerScale, DEFAULT_TUNING.motorPowerScale)
  assert.equal(result.floorMaterialId, DEFAULT_TUNING.floorMaterialId)
  assert.equal(result.carRatioId, DEFAULT_TUNING.carRatioId)
})

test('normalizeTuning: 화이트리스트에 없는 미지의 키는 조용히 버려진다 (미래 필드 추가 대비)', () => {
  const result = normalizeTuning({ motorPowerScale: 1.2, brandNewFutureField: 'from F3' })
  assert.equal(result.motorPowerScale, 1.2)
  assert.ok(!('brandNewFutureField' in result), '화이트리스트 밖 키는 결과에 남지 않아야 한다')
})

test('normalizeTuning: sensorConfig는 F3/F4 이전엔 항상 null로 떨어진다', () => {
  assert.equal(normalizeTuning({}).sensorConfig, null)
  assert.equal(normalizeTuning({ sensorConfig: 'not-an-object' }).sensorConfig, null)
  // 객체를 주면(F3/F4 도입 후를 가정) 그대로 통과한다 - 경로는 이미 뚫려 있다.
  const withSensorConfig = normalizeTuning({ sensorConfig: { front: { enabled: true } } })
  assert.deepEqual(withSensorConfig.sensorConfig, { front: { enabled: true } })
})

// ---------------------------------------------------------------------------
// createRunResult + tuning
// ---------------------------------------------------------------------------

test('createRunResult: tuning을 생략하면 DEFAULT_TUNING으로 채워진다 (null이 아니다)', () => {
  const result = createRunResult({ snapshot: snapshot() })
  assert.notEqual(result.tuning, null)
  assert.deepEqual(result.tuning, DEFAULT_TUNING)
})

test('createRunResult: 실제 하이퍼파라미터를 넘기면 그대로(+누락 필드는 기본값으로) 저장된다', () => {
  const result = createRunResult({
    snapshot: snapshot(),
    tuning: {
      carRatioId: '2:1',
      carWidthScale: 0.45,
      bodyWidthPx: 16.2,
      bodyLengthPx: 32.4,
      floorMaterialId: 'slippery',
      motorPowerScale: 1.5,
      turnPowerScale: 1,
      dragScale: 1,
      cellSize: 36,
    },
  })
  assert.equal(result.tuning.carRatioId, '2:1')
  assert.equal(result.tuning.floorMaterialId, 'slippery')
  assert.equal(result.tuning.motorPowerScale, 1.5)
  assert.equal(result.tuning.bodyWidthPx, 16.2)
  assert.equal(result.tuning.cellSize, 36)
  assert.equal(result.tuning.sensorConfig, null)
})

test('createRunResult: version은 항상 현재(2)로 찍힌다', () => {
  const result = createRunResult({ snapshot: snapshot() })
  assert.equal(result.version, RUN_RESULT_VERSION)
})

// ---------------------------------------------------------------------------
// upgradeRunResult (v1 -> v2 승격)
// ---------------------------------------------------------------------------

test('upgradeRunResult: v1 기록은 version 2로 올라가고 tuning:null이 채워진다', () => {
  const upgraded = upgradeRunResult(v1Record())
  assert.equal(upgraded.version, 2)
  assert.equal(upgraded.tuning, null, 'v1 시절엔 실제로 어떤 설정이었는지 알 수 없다 - 기본값으로 단정하면 안 된다')
  // 나머지 필드는 그대로 보존
  assert.equal(upgraded.algorithmId, 'left-hand')
  assert.equal(upgraded.elapsedMs, 5000)
  assert.deepEqual(upgraded.metrics, { distanceTraveled: 100, distanceCells: 5, collisionCount: 0, turnCount: 3 })
})

test('upgradeRunResult: 입력을 변경하지 않는다(새 객체를 반환)', () => {
  const original = v1Record()
  const upgraded = upgradeRunResult(original)
  assert.equal(original.version, 1, '원본은 그대로 v1이어야 한다')
  assert.notEqual(upgraded, original)
})

test('upgradeRunResult: 이미 최신 버전이면 손대지 않고 그대로 돌려준다', () => {
  const current = createRunResult({ snapshot: snapshot(), id: 'already-v2' })
  assert.equal(upgradeRunResult(current), current)
})

test('upgradeRunResult: v2로 승격된 기록은 비교표에서 "설정 정보 없음"으로 표시된다', () => {
  const upgraded = upgradeRunResult(v1Record())
  const row = toRunResultRow(upgraded)
  assert.equal(row.tuningVariant, 'unknown')
  assert.equal(row.tuningText, '설정 정보 없음')
})

// ---------------------------------------------------------------------------
// RunHistoryStore: v1 기록을 버리지 않고 승격해서 로드한다
// ---------------------------------------------------------------------------

test('RunHistoryStore.load: v1 기록이 섞여 있어도 버려지지 않고 v2로 승격되어 살아남는다', () => {
  const v2 = createRunResult({ snapshot: snapshot(), id: 'v2-record' })
  const storage = createMemoryStorage({
    [RUN_HISTORY_KEY]: JSON.stringify([v2, v1Record()]),
  })

  const store = createLocalRunHistoryStore({ storage })
  assert.equal(store.size, 2, 'v1 기록도 살아남아야 한다(승격 대상이지 폐기 대상이 아니다)')
  assert.equal(store.droppedOnLoad, 0)

  const upgraded = store.list().find((r) => r.id === 'v1-record')
  assert.ok(upgraded, 'v1 기록이 목록에 남아 있어야 한다')
  assert.equal(upgraded.version, 2, '로드 시점에 v2로 승격되어야 한다')
  assert.equal(upgraded.tuning, null, '승격된 기록의 tuning은 null(정보 없음)이어야 한다')
})

test('RunHistoryStore.load: 지원 범위 밖 버전(0, 99)은 여전히 버려진다', () => {
  const storage = createMemoryStorage({
    [RUN_HISTORY_KEY]: JSON.stringify([
      { ...v1Record({ id: 'zero' }), version: 0 },
      { ...v1Record({ id: 'future' }), version: 99 },
      v1Record({ id: 'ok' }),
    ]),
  })
  const store = createLocalRunHistoryStore({ storage })
  assert.deepEqual(store.list().map((r) => r.id), ['ok'])
  assert.equal(store.droppedOnLoad, 2)
})

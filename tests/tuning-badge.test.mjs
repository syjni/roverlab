import test from 'node:test'
import assert from 'node:assert/strict'

import { createRunResult, DEFAULT_TUNING } from '../src/game/RunHistory.js'
import { formatTuningBadge, isDifferentTuning, toCompareView, toRunResultRow } from '../src/ui/runHistoryUi.js'
import { DEFAULT_SENSOR_CONFIG } from '../src/car/sensorConfig.js'

/**
 * F5(4-7) — 비교표 설정 배지 + 정합성 경고 + ★ 조건.
 * PRD 07.27_4차_기능개선안.md 7-5절.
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

// ---------------------------------------------------------------------------
// formatTuningBadge
// ---------------------------------------------------------------------------

test('formatTuningBadge: null(정보 없음)이면 "설정 정보 없음"/unknown', () => {
  const badge = formatTuningBadge(null)
  assert.equal(badge.text, '설정 정보 없음')
  assert.equal(badge.variant, 'unknown')
})

test('formatTuningBadge: DEFAULT_TUNING 그대로면 "기본"/default', () => {
  const badge = formatTuningBadge(DEFAULT_TUNING)
  assert.equal(badge.text, '기본')
  assert.equal(badge.variant, 'default')
})

test('formatTuningBadge: 바닥 재질만 바꾸면 그 변경만 압축 표기한다', () => {
  const badge = formatTuningBadge({ ...DEFAULT_TUNING, floorMaterialId: 'slippery' })
  assert.equal(badge.text, '미끄러움')
  assert.equal(badge.variant, 'modified')
})

test('formatTuningBadge: 여러 항목이 바뀌면 " · "로 이어붙인다', () => {
  const badge = formatTuningBadge({ ...DEFAULT_TUNING, floorMaterialId: 'slippery', motorPowerScale: 1.5 })
  assert.equal(badge.text, '미끄러움 · 모터150%')
  assert.equal(badge.variant, 'modified')
})

test('formatTuningBadge: bodyWidthPx/bodyLengthPx/cellSize 차이는 배지에 반영하지 않는다 (미로만 달라도 오탐하지 않게)', () => {
  const badge = formatTuningBadge({ ...DEFAULT_TUNING, bodyWidthPx: 18, bodyLengthPx: 27, cellSize: 60 })
  assert.equal(badge.text, '기본')
  assert.equal(badge.variant, 'default')
})

// F1(4-10) 선행조건: carWidthScale이 carRatioId와 독립적인 슬라이더 값이 된 이상,
// 차폭만 달라도 배지/비교 판정에서 "다른 설정"으로 잡혀야 한다(runHistoryUi.js TUNING_DIFF_FIELDS).
test('formatTuningBadge: 차폭(carWidthScale)만 달라도 "기본"이 아니라 변경으로 표시한다', () => {
  const badge = formatTuningBadge({ ...DEFAULT_TUNING, carWidthScale: 0.35 })
  assert.equal(badge.variant, 'modified')
  assert.match(badge.text, /차폭35%/)
})

test('formatTuningBadge(4-12): 센서를 끈 기록은 활성 센서 개수를 표시한다', () => {
  const sensorConfig = structuredClone(DEFAULT_SENSOR_CONFIG)
  sensorConfig.rear.enabled = false
  const badge = formatTuningBadge({ ...DEFAULT_TUNING, sensorConfig })
  assert.equal(badge.variant, 'modified')
  assert.match(badge.text, /센서 4\/5/)
})

test('isDifferentTuning: 차폭(carWidthScale)만 달라도 true (carRatioId는 같아도)', () => {
  const a = { ...DEFAULT_TUNING, carWidthScale: 0.5 }
  const b = { ...DEFAULT_TUNING, carWidthScale: 0.35 }
  assert.equal(isDifferentTuning(a, b), true)
})

test('isDifferentTuning(4-12): 센서 on/off 구성이 다르면 true', () => {
  const fourSensors = structuredClone(DEFAULT_SENSOR_CONFIG)
  fourSensors.rear.enabled = false
  assert.equal(
    isDifferentTuning(
      { ...DEFAULT_TUNING, sensorConfig: DEFAULT_SENSOR_CONFIG },
      { ...DEFAULT_TUNING, sensorConfig: fourSensors },
    ),
    true,
  )
})

test('formatTuningBadge: title에 hover용 전체 문구가 들어간다', () => {
  const badge = formatTuningBadge({ ...DEFAULT_TUNING, motorPowerScale: 1.2 })
  assert.match(badge.title, /모터120%/)
})

// ---------------------------------------------------------------------------
// isDifferentTuning
// ---------------------------------------------------------------------------

test('isDifferentTuning: 같은 값이면 false', () => {
  assert.equal(isDifferentTuning(DEFAULT_TUNING, { ...DEFAULT_TUNING }), false)
})

test('isDifferentTuning: 비교 대상 필드(예: motorPowerScale)가 다르면 true', () => {
  assert.equal(isDifferentTuning(DEFAULT_TUNING, { ...DEFAULT_TUNING, motorPowerScale: 1.2 }), true)
})

test('isDifferentTuning: bodyWidthPx 등 파생값만 다르면 false(같다고 본다)', () => {
  const a = { ...DEFAULT_TUNING, bodyWidthPx: 18, cellSize: 60 }
  const b = { ...DEFAULT_TUNING, bodyWidthPx: 21.6, cellSize: 72 }
  assert.equal(isDifferentTuning(a, b), false)
})

test('isDifferentTuning: 둘 중 하나라도 null이면 true(모르면 같다고 낙관하지 않는다)', () => {
  assert.equal(isDifferentTuning(null, DEFAULT_TUNING), true)
  assert.equal(isDifferentTuning(DEFAULT_TUNING, null), true)
  assert.equal(isDifferentTuning(null, null), true)
})

// ---------------------------------------------------------------------------
// toRunResultRow: 설정 컬럼 필드
// ---------------------------------------------------------------------------

test('toRunResultRow: tuningText/tuningVariant/tuningTitle이 채워진다', () => {
  const result = createRunResult({ snapshot: snapshot(), tuning: { floorMaterialId: 'concrete' } })
  const row = toRunResultRow(result)
  assert.equal(row.tuningText, '콘크리트')
  assert.equal(row.tuningVariant, 'modified')
  assert.equal(typeof row.tuningTitle, 'string')
})

// ---------------------------------------------------------------------------
// toCompareView: 정합성 경고 + ★ 조건 강화
// ---------------------------------------------------------------------------

test('toCompareView: 설정이 전부 같으면 hasMixedTuning은 false다', () => {
  const a = createRunResult({ snapshot: snapshot({ elapsedMs: 3000 }), id: 'a' })
  const b = createRunResult({ snapshot: snapshot({ elapsedMs: 5000 }), id: 'b' })
  const view = toCompareView([a, b])
  assert.equal(view.hasMixedTuning, false)
  assert.equal(view.rows.every((row) => row.isDifferentTuning === false), true)
})

test('toCompareView: 바닥재질/모터 배율만 다르게 두 번 실행하면 경고 플래그가 선다 (PRD 시나리오 A/B)', () => {
  const wood100 = createRunResult({
    snapshot: snapshot({ elapsedMs: 6000 }),
    tuning: { floorMaterialId: 'wood', motorPowerScale: 1 },
    id: 'wood-100',
  })
  const slippery150 = createRunResult({
    snapshot: snapshot({ elapsedMs: 4000 }),
    tuning: { floorMaterialId: 'slippery', motorPowerScale: 1.5 },
    id: 'slippery-150',
  })

  // 기준(가장 최근, rows[0])은 배열의 첫 번째 - slippery150을 최신으로 둔다.
  const view = toCompareView([slippery150, wood100])
  assert.equal(view.hasMixedTuning, true, '설정이 다른 기록이 섞이면 경고가 서야 한다')

  const byId = Object.fromEntries(view.rows.map((row) => [row.id, row]))
  assert.equal(byId['slippery-150'].isDifferentTuning, false, '기준 행 자신은 다르다고 표시되지 않는다')
  assert.equal(byId['wood-100'].isDifferentTuning, true)
})

test('toCompareView: ★는 설정까지 같은 완주 기록끼리만 붙는다 (조건 강화 핵심)', () => {
  // 나무바닥+모터100% 두 번(서로 비교 가능), 미끄러움+모터150% 한 번(더 빠르지만 조건이 다름).
  const woodSlow = createRunResult({
    snapshot: snapshot({ elapsedMs: 9000 }),
    tuning: { floorMaterialId: 'wood', motorPowerScale: 1 },
    id: 'wood-slow',
  })
  const woodFast = createRunResult({
    snapshot: snapshot({ elapsedMs: 7000 }),
    tuning: { floorMaterialId: 'wood', motorPowerScale: 1 },
    id: 'wood-fast',
  })
  const slipperyFastest = createRunResult({
    snapshot: snapshot({ elapsedMs: 2000 }), // 절대적으로는 가장 빠르다
    tuning: { floorMaterialId: 'slippery', motorPowerScale: 1.5 },
    id: 'slippery-fastest',
  })

  // 기준 행(rows[0])은 나무바닥 기록이어야 나무바닥 두 기록끼리 비교된다.
  const view = toCompareView([woodFast, woodSlow, slipperyFastest])
  const byId = Object.fromEntries(view.rows.map((row) => [row.id, row]))

  assert.equal(byId['wood-fast'].bestElapsed, true, '기준과 같은 설정끼리의 최소값에 ★가 붙어야 한다')
  assert.equal(byId['wood-slow'].bestElapsed, false)
  assert.equal(
    byId['slippery-fastest'].bestElapsed,
    false,
    '절대적으로 더 빨라도 설정이 다르면 ★가 붙으면 안 된다 (F5가 고치는 정합성 결함 그 자체)',
  )
})

test('toCompareView: 기준과 설정이 같은 완주 기록이 하나뿐이면(다른 설정 기록이 아무리 많아도) ★가 없다', () => {
  const onlyMatching = createRunResult({ snapshot: snapshot(), tuning: { floorMaterialId: 'wood' }, id: 'only' })
  const others = [
    createRunResult({ snapshot: snapshot({ elapsedMs: 100 }), tuning: { floorMaterialId: 'slippery' }, id: 'o1' }),
    createRunResult({ snapshot: snapshot({ elapsedMs: 200 }), tuning: { floorMaterialId: 'slippery' }, id: 'o2' }),
  ]
  const view = toCompareView([onlyMatching, ...others])
  assert.equal(view.rows.every((row) => row.bestElapsed === false), true)
})

test('toCompareView: v1 승격 기록(tuning:null)이 기준이면, tuning이 있는 다른 기록과도 항상 다르다고 본다', () => {
  const unknownBaseline = { ...createRunResult({ snapshot: snapshot({ elapsedMs: 1000 }), id: 'unknown' }), tuning: null }
  const known = createRunResult({ snapshot: snapshot({ elapsedMs: 2000 }), id: 'known' })
  const view = toCompareView([unknownBaseline, known])

  assert.equal(view.hasMixedTuning, true)
  const byId = Object.fromEntries(view.rows.map((row) => [row.id, row]))
  assert.equal(byId.unknown.tuningVariant, 'unknown')
  assert.equal(byId.unknown.bestElapsed, false, '설정 정보가 없는 기준 행은 비교 자체가 성립하지 않는다')
  assert.equal(byId.known.bestElapsed, false)
})

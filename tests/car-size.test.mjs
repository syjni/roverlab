import test from 'node:test'
import assert from 'node:assert/strict'

import {
  MAX_BODY_WIDTH_RATIO,
  MIN_BODY_WIDTH_RATIO,
  MAX_BODY_LENGTH_RATIO,
  validateCarSize,
  resolveMaxWidthScale,
  CAR_RATIO_OPTIONS,
  getCarRatioById,
} from '../src/car/carRatioOptions.js'

/**
 * F1(4-10) — 차체 폭 슬라이더 + 크기 검증. PRD 07.27_4차_기능개선안.md 3장.
 */

// ---------------------------------------------------------------------------
// validateCarSize
// ---------------------------------------------------------------------------

test('validateCarSize: 기본값(3:2, widthScale 0.5)은 ok이고 lengthRatio는 0.75다', () => {
  const result = validateCarSize(0.5, 1.5)
  assert.equal(result.ok, true)
  assert.ok(Math.abs(result.lengthRatio - 0.75) < 1e-9)
})

test('validateCarSize: lengthRatio(widthScale*ratio)가 MAX_BODY_LENGTH_RATIO(0.9)를 넘으면 too-long', () => {
  // widthScale 0.5 * ratio 2 = 1.0 > 0.9
  const result = validateCarSize(0.5, 2)
  assert.equal(result.ok, false)
  assert.equal(result.reason, 'too-long')
})

test('validateCarSize: widthScale 자체가 MAX_BODY_WIDTH_RATIO(0.7)를 넘으면 too-wide', () => {
  // ratio가 아주 작아 lengthRatio는 안 넘지만(0.75*0.5=0.375), widthScale 자체가 상한 초과.
  const result = validateCarSize(0.75, 0.5)
  assert.equal(result.ok, false)
  assert.equal(result.reason, 'too-wide')
})

test('validateCarSize: 경계값(lengthRatio === MAX_BODY_LENGTH_RATIO, widthScale === MAX_BODY_WIDTH_RATIO)은 ok다', () => {
  // 정확히 상한과 같으면(초과가 아니라) 안전하다고 본다.
  const atLengthLimit = validateCarSize(0.45, 2) // 0.45*2 = 0.9
  assert.equal(atLengthLimit.ok, true)
  assert.ok(Math.abs(atLengthLimit.lengthRatio - MAX_BODY_LENGTH_RATIO) < 1e-9)

  const atWidthLimit = validateCarSize(MAX_BODY_WIDTH_RATIO, 1) // 0.7*1 = 0.7 <= 0.9
  assert.equal(atWidthLimit.ok, true)
})

test('validateCarSize: MIN_BODY_WIDTH_RATIO 자체는 이 함수가 검사하지 않는다(슬라이더 min이 이미 막는다)', () => {
  // 0.25보다 훨씬 작은 값이라도 too-long/too-wide 조건에만 안 걸리면 ok다 - 하한은 UI가 막는다.
  const result = validateCarSize(0.1, 1.5)
  assert.equal(result.ok, true)
})

// ---------------------------------------------------------------------------
// resolveMaxWidthScale
// ---------------------------------------------------------------------------

test('resolveMaxWidthScale(2.0) === 0.45 (2:1 비율의 유효 상한)', () => {
  assert.ok(Math.abs(resolveMaxWidthScale(2.0) - 0.45) < 1e-9)
})

test('resolveMaxWidthScale: 하드 상한(0.7)보다 0.9/ratio가 크면 하드 상한이 이긴다', () => {
  // ratio 0.75(3:4) -> 0.9/0.75 = 1.2 > 0.7 -> 0.7
  assert.ok(Math.abs(resolveMaxWidthScale(0.75) - MAX_BODY_WIDTH_RATIO) < 1e-9)
})

test('resolveMaxWidthScale: 0.9/ratio가 하드 상한보다 작으면 그 값이 이긴다', () => {
  // ratio 1.5(3:2) -> 0.9/1.5 = 0.6 < 0.7 -> 0.6
  assert.ok(Math.abs(resolveMaxWidthScale(1.5) - 0.6) < 1e-9)
})

test('resolveMaxWidthScale: 유효하지 않은 ratio(0, 음수, NaN, 비숫자)는 하드 상한으로 안전하게 폴백한다', () => {
  assert.equal(resolveMaxWidthScale(0), MAX_BODY_WIDTH_RATIO)
  assert.equal(resolveMaxWidthScale(-1), MAX_BODY_WIDTH_RATIO)
  assert.equal(resolveMaxWidthScale(NaN), MAX_BODY_WIDTH_RATIO)
  assert.equal(resolveMaxWidthScale('2'), MAX_BODY_WIDTH_RATIO)
  assert.equal(resolveMaxWidthScale(undefined), MAX_BODY_WIDTH_RATIO)
})

test('resolveMaxWidthScale: 모든 CAR_RATIO_OPTIONS 프리셋의 기본 widthScale은 그 비율의 유효 상한 이내다', () => {
  // 프리셋이 스스로 정한 기본값이 새 F1 상한을 어기면 슬라이더가 뜨자마자 clamp되는
  // 모순이 생긴다 - 그런 일이 없어야 한다.
  for (const option of CAR_RATIO_OPTIONS) {
    const maxScale = resolveMaxWidthScale(option.ratio)
    assert.ok(
      option.widthScale <= maxScale + 1e-9,
      `${option.id}: widthScale(${option.widthScale})이 유효 상한(${maxScale})을 넘음`,
    )
  }
})

// ---------------------------------------------------------------------------
// 비율 변경 시 클램프 시나리오 (PRD 3-7 수용 기준: "비율 2:1로 바꾸면 슬라이더 max가 0.45로
// 줄고 현재 값이 clamp") - SimulatorPage.js의 실제 DOM 슬라이더 없이, 그 로직이 기대는
// 순수 계산(resolveMaxWidthScale + clamp)만 검증한다(SimulatorPage.js는 DOM 의존이라
// 이 테스트 환경에서 직접 마운트할 수 없다).
// ---------------------------------------------------------------------------

test('비율 변경 클램프 시나리오: 3:2(상한 0.6)에서 폭 0.55로 두고 2:1(상한 0.45)로 바꾸면 0.45로 눌린다', () => {
  const before = getCarRatioById('3:2')
  const currentWidth = 0.55
  assert.ok(currentWidth <= resolveMaxWidthScale(before.ratio) + 1e-9, '전제: 변경 전엔 유효했어야 함')

  const after = getCarRatioById('2:1')
  const newMax = resolveMaxWidthScale(after.ratio)
  assert.ok(Math.abs(newMax - 0.45) < 1e-9)

  const clamped = Math.min(currentWidth, newMax)
  assert.ok(Math.abs(clamped - 0.45) < 1e-9, '0.55는 새 상한 0.45를 넘으므로 눌려야 한다')
})

test('비율 변경 클램프 시나리오: 새 상한 이내로 유지되는 값은 그대로 둔다(불필요한 clamp 없음)', () => {
  const currentWidth = 0.3
  const after = getCarRatioById('2:1')
  const newMax = resolveMaxWidthScale(after.ratio)
  const clamped = Math.min(currentWidth, newMax)
  assert.equal(clamped, currentWidth)
})

test('MIN_BODY_WIDTH_RATIO(0.25) < MAX_BODY_WIDTH_RATIO(0.7)이고, 모든 비율에서 유효 구간이 최소 하나의 0.05 스텝을 포함한다', () => {
  for (const option of CAR_RATIO_OPTIONS) {
    const maxScale = resolveMaxWidthScale(option.ratio)
    assert.ok(maxScale >= MIN_BODY_WIDTH_RATIO, `${option.id}: 유효 상한(${maxScale})이 하한(${MIN_BODY_WIDTH_RATIO})보다 작으면 슬라이더를 조작할 수 없다`)
  }
})

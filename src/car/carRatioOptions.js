/**
 * 차체 비율 프리셋 (8일차 개선 #3).
 *
 * 라벨 "a:b"는 length:width 비율을 뜻하고, ratio(=length/width)는 a/b로 계산한다.
 * 기본값은 3:2(ratio 1.5) - 실제 승용차와 비슷하게 폭보다 길이가 긴 비율이다.
 *
 * ---- widthScale: 왜 옵션마다 차폭을 따로 두는가 ----
 * 통로 폭이 정확히 1칸(cellSize)인 그리드 미로에서는 차체 길이(length = cellSize *
 * widthScale * ratio)가 cellSize에 가까워질수록 "셀 중앙에 똑바로 서 있기만 해도" 이웃 벽에
 * 캡슐이 겹친다. 기본 차폭 0.5로 각 비율의 length가 셀에서 차지하는 비율을 재보면:
 *
 *     3:4  (0.750) → 38%      3:2  (1.500) → 75%
 *     16:9 (1.778) → 89%      2:1  (2.000) → 100%   ← 셀을 정확히 꽉 채운다
 *
 * 2:1은 캡슐 양 끝이 셀 경계선에 정확히 닿아서, 모든 프리셋/랜덤 미로를 각도별로 스윕해보면
 * 정지 상태의 셀 중심 절반 이상에서 충돌로 잡혔다(하드 모드면 출발 즉시 실패). 그래서 2:1만
 * 차폭을 0.45로 좁혀 length를 셀의 90%로 맞췄다 - 안전하다고 확인된 16:9(89%)와 같은 수준이다.
 * 나머지 비율은 기존 0.5를 그대로 써서 물리 거동이 전혀 바뀌지 않는다.
 *
 * (검증: tests/physics.test.mjs의 "모든 차체 비율은 정지 상태에서 충돌하지 않는다" 참고)
 */

/** 셀 대비 기본 차폭. 8일차 개선 #4에서 정한 값으로, 대부분의 비율이 이 값을 그대로 쓴다. */
export const DEFAULT_CORRIDOR_WIDTH_RATIO = 0.5

/** 차체 길이가 셀 크기에서 차지해도 안전하다고 확인된 상한(비율). 이 위로는 정지 충돌이 생긴다. */
export const MAX_BODY_LENGTH_RATIO = 0.9

export const CAR_RATIO_OPTIONS = [
  { id: '3:4', label: '3:4', ratio: 3 / 4, widthScale: DEFAULT_CORRIDOR_WIDTH_RATIO },
  { id: '3:2', label: '3:2 (기본)', ratio: 3 / 2, widthScale: DEFAULT_CORRIDOR_WIDTH_RATIO },
  { id: '16:9', label: '16:9', ratio: 16 / 9, widthScale: DEFAULT_CORRIDOR_WIDTH_RATIO },
  // 2:1은 기본 차폭이면 length가 셀을 꽉 채워 정지 충돌이 난다 - 차폭을 좁혀 90%로 맞춘다.
  { id: '2:1', label: '2:1 (길쭉)', ratio: 2, widthScale: MAX_BODY_LENGTH_RATIO / 2 },
]

export const DEFAULT_CAR_RATIO_ID = '3:2'

export function getCarRatioById(id) {
  return CAR_RATIO_OPTIONS.find((option) => option.id === id) ?? CAR_RATIO_OPTIONS.find((o) => o.id === DEFAULT_CAR_RATIO_ID)
}

/**
 * F1(4-10): 차폭 슬라이더의 하드 상한. 이 위로는 아무 비율에서도 허용하지 않는다
 * (실제 유효 상한은 비율에 따라 이보다 낮을 수 있다 - resolveMaxWidthScale 참고).
 */
export const MAX_BODY_WIDTH_RATIO = 0.7

/**
 * F1(4-10): 차폭 슬라이더의 하한. 차폭이 셀의 25% 미만이면 차량 반지름이 벽 두께 수준이 되어
 * checkCarCollision의 캡슐 근사 오차가 커지고, 시각적으로도 차가 점처럼 보인다(PRD 3-4).
 * validateCarSize는 이 값을 검사하지 않는다 - 슬라이더의 `min` 속성이 UI에서 이미 막고,
 * 유효성 검사가 필요한 쪽은 "너무 길어지거나(too-long) 너무 넓어지는(too-wide)" 상한 쪽이다.
 */
export const MIN_BODY_WIDTH_RATIO = 0.25

/**
 * 차체 크기 조합이 안전한지 검증한다(PRD 3-4).
 * @param {number} widthScale 셀 대비 차폭 비율
 * @param {number} ratio 차체 비율(length/width)
 * @returns {{ok: true, lengthRatio: number} | {ok: false, reason: 'too-long'|'too-wide', lengthRatio: number}}
 */
export function validateCarSize(widthScale, ratio) {
  const lengthRatio = widthScale * ratio
  if (lengthRatio > MAX_BODY_LENGTH_RATIO) return { ok: false, reason: 'too-long', lengthRatio }
  if (widthScale > MAX_BODY_WIDTH_RATIO) return { ok: false, reason: 'too-wide', lengthRatio }
  return { ok: true, lengthRatio }
}

/**
 * 이 비율(ratio)에서 슬라이더가 허용할 수 있는 실제 상한. 하드 상한(0.7)과
 * "차체 길이가 셀의 90%를 넘지 않는" 상한(0.9/ratio) 중 더 낮은 쪽이다(PRD 3-4).
 * 예: ratio=2.0(2:1) -> min(0.7, 0.45) = 0.45. ratio=16/9 -> min(0.7, 0.506) ≈ 0.506.
 * @param {number} ratio
 * @returns {number}
 */
export function resolveMaxWidthScale(ratio) {
  if (typeof ratio !== 'number' || !Number.isFinite(ratio) || ratio <= 0) return MAX_BODY_WIDTH_RATIO
  return Math.min(MAX_BODY_WIDTH_RATIO, MAX_BODY_LENGTH_RATIO / ratio)
}

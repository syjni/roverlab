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

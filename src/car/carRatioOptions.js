/**
 * 차체 비율 프리셋 (8일차 개선 #3).
 * 라벨 "a:b"는 length:width 비율을 뜻하고, ratio(=length/width)는 a/b로 계산한다.
 * 기본값은 3:2(ratio 1.5) - 실제 승용차와 비슷하게 폭보다 길이가 긴 비율이다.
 */
export const CAR_RATIO_OPTIONS = [
  { id: '1:2', label: '1:2', ratio: 1 / 2 },
  { id: '3:4', label: '3:4', ratio: 3 / 4 },
  { id: '3:2', label: '3:2 (기본)', ratio: 3 / 2 },
  { id: '9:16', label: '9:16', ratio: 9 / 16 },
]

export const DEFAULT_CAR_RATIO_ID = '3:2'

export function getCarRatioById(id) {
  return CAR_RATIO_OPTIONS.find((option) => option.id === id) ?? CAR_RATIO_OPTIONS.find((o) => o.id === DEFAULT_CAR_RATIO_ID)
}

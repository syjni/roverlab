/**
 * 바닥 재질 프리셋 (8일차 개선 #5).
 * 같은 모터 출력이어도 바닥 재질에 따라 반응이 달라지도록, Car의 기준(base) 물리값에 곱해질
 * 배율 세트를 정의한다. Car._recomputeEffectivePhysics()가 이 배율들을 acceleration/
 * maxSpeed/turnSpeed/friction에 적용한다.
 *
 * - traction: acceleration 배율 (그립이 좋을수록 가속이 잘 붙음)
 * - maxSpeedScale: maxSpeed 배율
 * - turnEfficiency: turnSpeed 배율 (미끄러우면 회전도 덜 먹힌다)
 * - drag: friction 배율. 미끄러운 바닥은 이 값을 낮춰 "코스팅"(관성으로 미끄러짐)을 표현한다.
 */
export const FLOOR_MATERIALS = [
  {
    id: 'wood',
    label: '나무 바닥 (기본)',
    traction: 1,
    maxSpeedScale: 1,
    turnEfficiency: 1,
    drag: 1,
  },
  {
    id: 'concrete',
    label: '콘크리트 바닥',
    traction: 1.15,
    maxSpeedScale: 1.1,
    turnEfficiency: 1.05,
    drag: 1.1,
  },
  {
    id: 'slippery',
    label: '미끄러운 바닥',
    traction: 0.6,
    maxSpeedScale: 0.9,
    turnEfficiency: 0.7,
    drag: 0.35, // 마찰(관성 감쇠)을 크게 낮춰 코스팅으로 표현
  },
]

export const DEFAULT_FLOOR_MATERIAL_ID = 'wood'

export function getFloorMaterialById(id) {
  return (
    FLOOR_MATERIALS.find((material) => material.id === id) ??
    FLOOR_MATERIALS.find((material) => material.id === DEFAULT_FLOOR_MATERIAL_ID)
  )
}

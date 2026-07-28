import { createPresetMaze } from './presetMazes.js'
import { generateDfsMaze, braidMaze } from './generateMaze.js'

/**
 * 미로 프리셋 목록 (5일차).
 * "practice"는 1일차에 손으로 만든 6x6 미로. 나머지는 시드를 고정한 DFS 생성 미로라서
 * 매번 똑같은 레이아웃이 나오는, 재현 가능한 프리셋으로 사용한다.
 * (리스크 대응: "랜덤 미로 난이도 편차 → 프리셋 미로 병행 제공")
 */
export const PRESETS = [
  { id: 'practice', label: '연습용 (6x6)', build: () => createPresetMaze() },
  {
    id: 'preset-medium',
    label: '프리셋 A (10x10)',
    build: () => generateDfsMaze({ rows: 10, cols: 10, cellSize: 36, seed: 20260728 }),
  },
  {
    id: 'preset-large',
    label: '프리셋 B (14x14)',
    build: () => generateDfsMaze({ rows: 14, cols: 14, cellSize: 28, seed: 42 }),
  },
]

/**
 * 랜덤 생성 모드에서 고를 수 있는 크기 옵션. 전체 캔버스 크기가 비슷하게 보이도록 cellSize를
 * 반비례로 조정했다(rows × cellSize ≈ 350~420, PRD 4-3 표 그대로).
 *
 * tiny/mini(F2, PRD 4장): 알고리즘을 빠르게 검증하기 위한 초소형 미로. 맨 앞에 둔다 -
 * "빠르게 여러 번 돌려본다"는 용도라 우선 노출한다(#size-select 옵션 순서 = 이 배열 순서).
 * cellSize는 물리 좌표계(센서 거리 px, 차폭 px, 예제 알고리즘 임계값)에 직접 영향을 주므로
 * PRD 표 값을 반드시 지킨다 - 임의로 조정하지 않는다.
 */
export const RANDOM_SIZE_OPTIONS = [
  { id: 'tiny', label: '아주 작게 (4x4)', rows: 4, cols: 4, cellSize: 90 },
  { id: 'mini', label: '조금 작게 (5x5)', rows: 5, cols: 5, cellSize: 72 },
  { id: 'small', label: '작게 (8x8)', rows: 8, cols: 8, cellSize: 44 },
  { id: 'medium', label: '보통 (12x12)', rows: 12, cols: 12, cellSize: 32 },
  { id: 'large', label: '크게 (16x16)', rows: 16, cols: 16, cellSize: 26 },
]

/** braidMaze를 적용할지, 얼마나 열지 판단하는 기준(rows). tiny/mini에서만 적용한다(아래 참고). */
const SMALL_MAZE_BRAID_ROW_THRESHOLD = 5
/** 초소형 미로 전용 braiding 비율. 기존 practice 프리셋의 0.5를 그대로 쓰면(PRD 4-3 실측)
 * 벽이 거의 없는 빈 방이 될 수 있어 낮춘 값이다. */
const SMALL_MAZE_BRAID_RATIO = 0.15

/**
 * 랜덤 모드가 실제로 미로를 만들 때 쓰는 함수(F2). generateDfsMaze로 완벽한 미로를 만든 뒤,
 * 초소형(rows<=5, 즉 tiny/mini)에 한해서만 낮은 비율로 braiding한다.
 *
 * **8x8 이상(small/medium/large)은 이 함수를 거쳐도 지금까지와 동작이 완전히 같다** -
 * braidMaze를 아예 호출하지 않는다. PRD 4-3은 "기존 랜덤 생성이 braidMaze(0.5)를 쓰고
 * 있었다"고 가정하고 초소형만 비율을 낮추라고 적었지만, 실제 코드를 확인해보면 랜덤 모드는
 * (연습용 프리셋과 달리) 애초에 braiding을 전혀 적용하지 않는 순수 DFS 완전 미로였다.
 * 그래서 여기서는 "초소형에 한해 braiding을 새로 도입한다"로 구현했다 - PRD가 요구하는
 * "초소형이 지나치게 빈 방이 되지 않게 한다"는 목표는 그대로 satisfy하면서, 공통 제약
 * ("기존 8x8 이상 크기의 동작을 바꾸면 안 된다")을 함께 지킨다.
 *
 * @param {{rows:number, cols:number, cellSize?:number}} sizeOption RANDOM_SIZE_OPTIONS의 항목
 * @param {{random?: () => number}} [options] braiding에 쓸 난수 함수(기본 Math.random -
 *   랜덤 모드는 애초에 시드가 없으므로 매번 다른 레이아웃이 나오는 게 맞다). 테스트에서만
 *   createSeededRandom 등으로 재현 가능한 값을 넣는다.
 */
export function generateRandomMaze(sizeOption, { random = Math.random } = {}) {
  const maze = generateDfsMaze(sizeOption)
  if (sizeOption.rows <= SMALL_MAZE_BRAID_ROW_THRESHOLD) {
    braidMaze(maze, random, SMALL_MAZE_BRAID_RATIO)
  }
  return maze
}

export function getPresetById(id) {
  return PRESETS.find((preset) => preset.id === id) ?? PRESETS[0]
}

export function getRandomSizeById(id) {
  return RANDOM_SIZE_OPTIONS.find((size) => size.id === id) ?? RANDOM_SIZE_OPTIONS[0]
}

export { generateDfsMaze }

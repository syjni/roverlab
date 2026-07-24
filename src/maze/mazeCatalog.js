import { createPresetMaze } from './presetMazes.js'
import { generateDfsMaze } from './generateMaze.js'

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

/** 랜덤 생성 모드에서 고를 수 있는 크기 옵션. 전체 캔버스 크기가 비슷하게 보이도록 cellSize를 반비례로 조정했다. */
export const RANDOM_SIZE_OPTIONS = [
  { id: 'small', label: '작게 (8x8)', rows: 8, cols: 8, cellSize: 44 },
  { id: 'medium', label: '보통 (12x12)', rows: 12, cols: 12, cellSize: 32 },
  { id: 'large', label: '크게 (16x16)', rows: 16, cols: 16, cellSize: 26 },
]

export function getPresetById(id) {
  return PRESETS.find((preset) => preset.id === id) ?? PRESETS[0]
}

export function getRandomSizeById(id) {
  return RANDOM_SIZE_OPTIONS.find((size) => size.id === id) ?? RANDOM_SIZE_OPTIONS[0]
}

export { generateDfsMaze }

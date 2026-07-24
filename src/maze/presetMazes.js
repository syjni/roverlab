import { generateDfsMaze, braidMaze, createSeededRandom } from './generateMaze.js';

// 1일차에는 이 6x6을 손으로 직접 carve했었다(정답 경로 + 막다른 길 몇 개). 8일차 점검(#8)에서
// "carve 안 된 셀은 4방 벽 그대로(고립 블록)"인 채로 남아 연습용으로 불친절하다는 문제가
// 나와서, DFS 완전 미로 + braiding으로 교체했다: 고립 셀 0개가 보장되고, 막다른 길도 줄어든다.
const PRACTICE_SEED = 60728;

/**
 * 연습용 프리셋 미로 (6x6, 8일차 개선 #8로 DFS+braiding 생성으로 교체).
 * generateDfsMaze로 "모든 셀이 연결된 완전 미로"를 만든 뒤, braidMaze로 막다른 길 일부를 열어
 * loop를 추가한다(초보자 친화). 시드를 고정해 항상 같은 레이아웃이 나온다.
 */
export function createPresetMaze() {
  const rows = 6;
  const cols = 6;
  const maze = generateDfsMaze({
    rows,
    cols,
    cellSize: 60,
    seed: PRACTICE_SEED,
    start: { row: 0, col: 0 },
    goal: { row: rows - 1, col: cols - 1 },
  });

  // braiding용 난수는 DFS 생성에 쓴 것과 다른 시드를 써서 두 단계가 서로 간섭하지 않게 한다.
  braidMaze(maze, createSeededRandom(PRACTICE_SEED + 1), 0.5);

  return maze;
}

export const PRESET_MAZES = {
  default: createPresetMaze,
};

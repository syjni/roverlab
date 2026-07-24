const OPPOSITE = { N: 'S', S: 'N', E: 'W', W: 'E' };

const DELTA = {
  N: { row: -1, col: 0 },
  S: { row: 1, col: 0 },
  E: { row: 0, col: 1 },
  W: { row: 0, col: -1 },
};

export const DIRECTIONS = ['N', 'E', 'S', 'W'];

/**
 * 미로 데이터 구조.
 * grid[row][col]는 { N, E, S, W, visited } 형태로, 각 방향 값이 true면 그쪽에 벽이 있다는 뜻이다.
 * 기본값은 사방이 벽으로 막힌 상태이며, removeWallBetween으로 통로를 뚫어 미로를 만든다.
 * (5일차 DFS 랜덤 미로 생성에서도 동일한 구조를 그대로 사용할 예정)
 */
export class Maze {
  constructor({ rows, cols, cellSize = 40, start, goal, grid }) {
    if (!rows || !cols) {
      throw new Error('Maze는 rows와 cols가 필요합니다.');
    }
    this.rows = rows;
    this.cols = cols;
    this.cellSize = cellSize;
    this.start = start ?? { row: 0, col: 0 };
    this.goal = goal ?? { row: rows - 1, col: cols - 1 };
    this.grid = grid ?? Maze.createFullyWalledGrid(rows, cols);
  }

  static createFullyWalledGrid(rows, cols) {
    const grid = [];
    for (let row = 0; row < rows; row++) {
      const line = [];
      for (let col = 0; col < cols; col++) {
        line.push({ N: true, E: true, S: true, W: true, visited: false });
      }
      grid.push(line);
    }
    return grid;
  }

  get pixelWidth() {
    return this.cols * this.cellSize;
  }

  get pixelHeight() {
    return this.rows * this.cellSize;
  }

  inBounds(row, col) {
    return row >= 0 && row < this.rows && col >= 0 && col < this.cols;
  }

  getCell(row, col) {
    return this.inBounds(row, col) ? this.grid[row][col] : null;
  }

  hasWall(row, col, direction) {
    const cell = this.getCell(row, col);
    return cell ? !!cell[direction] : true;
  }

  /** (row, col) 셀과 direction 방향 이웃 셀 사이의 벽을 허문다. 양쪽 셀 모두 갱신된다. */
  removeWallBetween(row, col, direction) {
    if (!this.inBounds(row, col)) return;
    const delta = DELTA[direction];
    const nRow = row + delta.row;
    const nCol = col + delta.col;
    if (!this.inBounds(nRow, nCol)) return;
    this.grid[row][col][direction] = false;
    this.grid[nRow][nCol][OPPOSITE[direction]] = false;
  }

  isStart(row, col) {
    return this.start.row === row && this.start.col === col;
  }

  isGoal(row, col) {
    return this.goal.row === row && this.goal.col === col;
  }
}

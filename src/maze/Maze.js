const OPPOSITE = { N: 'S', S: 'N', E: 'W', W: 'E' };

const DELTA = {
  N: { row: -1, col: 0 },
  S: { row: 1, col: 0 },
  E: { row: 0, col: 1 },
  W: { row: 0, col: -1 },
};

export const DIRECTIONS = ['N', 'E', 'S', 'W'];

/**
 * 셀 좌표로 쓸 수 있는 값인지.
 *
 * inBounds는 `>=`/`<` 비교만 하기 때문에 '4' 같은 문자열이나 true, 0.5도 통과시킨다.
 * 반면 isStart/isGoal은 `===` 비교라 '4'와 4를 다른 칸으로 본다 - 그래서 타입 검사가 없으면
 * setStart('4','4')가 도착점과 같은 칸인데도 통과해버린다("0초 완주" 방어가 뚫린다).
 * 게다가 문자열 좌표는 SimulationEngine의 `(start.col + 0.5) * cellSize`에서 문자열 연결이
 * 되어 차량이 엉뚱한 좌표에 스폰된다. 에디터 UI는 dataset이나 input에서 좌표를 읽어 오기
 * 쉬우므로(둘 다 문자열이다) 여기서 확실히 막는다.
 */
function isCellIndex(value) {
  return Number.isInteger(value);
}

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

  /**
   * 이 셀의 direction 쪽이 미로 바깥 경계인지 (= 그 방향에 이웃 셀이 없는지).
   * 에디터 UI가 "클릭해도 소용없는 벽"을 미리 걸러내는 데 쓴다.
   */
  isBoundary(row, col, direction) {
    const delta = DELTA[direction];
    if (!delta) return true;
    return !this.inBounds(row + delta.row, col + delta.col);
  }

  /**
   * (row, col)과 direction 이웃 셀 사이의 벽 상태를 설정한다. **양쪽 셀을 대칭으로 갱신한다.**
   *
   * 미로 바깥 경계(이웃 셀이 없는 방향)는 절대 바꾸지 않는다. 이게 깨지면 두 곳이 동시에 어긋난다:
   *  - checkCollision은 벽 유무와 무관하게 미로 바깥 경계를 항상 충돌로 처리한다(collision.js).
   *    → 화면상 열려 보이는 곳에서 차가 멈추고, 하드 모드면 즉시 실패 판정이 난다.
   *  - getAllWallSegments에서 외곽 선분이 빠지면 센서 레이가 아무것도 맞히지 못하고
   *    → 사용자 drive(sensor) 코드에 쓰레기 거리값이 전달된다.
   *
   * @returns {boolean} 손댈 수 있는 벽이어서 값을 반영했으면 true, 외곽 경계/잘못된 입력이면 false
   */
  setWallBetween(row, col, direction, hasWall) {
    if (!this.inBounds(row, col)) return false;
    const delta = DELTA[direction];
    if (!delta) return false;
    const nRow = row + delta.row;
    const nCol = col + delta.col;
    if (!this.inBounds(nRow, nCol)) return false; // 바깥 경계 - 손대지 않는다
    this.grid[row][col][direction] = hasWall;
    this.grid[nRow][nCol][OPPOSITE[direction]] = hasWall;
    return true;
  }

  /** (row, col) 셀과 direction 방향 이웃 셀 사이의 벽을 허문다. 양쪽 셀 모두 갱신된다. */
  removeWallBetween(row, col, direction) {
    return this.setWallBetween(row, col, direction, false);
  }

  /** 벽을 세운다. removeWallBetween의 짝 (에디터의 "벽 그리기" 도구용). */
  addWallBetween(row, col, direction) {
    return this.setWallBetween(row, col, direction, true);
  }

  /**
   * 벽을 뒤집는다 (에디터의 기본 동작).
   * @returns {boolean} 실제로 뒤집혔으면 true, 외곽 경계라 손댈 수 없으면 false
   */
  toggleWall(row, col, direction) {
    if (!this.inBounds(row, col) || !DELTA[direction]) return false;
    return this.setWallBetween(row, col, direction, !this.hasWall(row, col, direction));
  }

  /**
   * 출발점을 옮긴다.
   *
   * start === goal을 막는 이유: startRun 다음 tick에 isCarAtGoal이 곧바로 true가 되어
   * "완주 0.00초" RunResult가 저장되고, 비교표 ★ 산정에서 영구히 1등이 된다(RunManager.js).
   *
   * @returns {boolean} 옮겼으면 true, 범위 밖이거나 도착점과 같은 칸이면 false
   */
  setStart(row, col) {
    if (!isCellIndex(row) || !isCellIndex(col)) return false;
    if (!this.inBounds(row, col)) return false;
    if (this.isGoal(row, col)) return false;
    this.start = { row, col };
    return true;
  }

  /** 도착점을 옮긴다. 출발점과 같은 칸은 거부한다(setStart 주석 참고). */
  setGoal(row, col) {
    if (!isCellIndex(row) || !isCellIndex(col)) return false;
    if (!this.inBounds(row, col)) return false;
    if (this.isStart(row, col)) return false;
    this.goal = { row, col };
    return true;
  }

  isStart(row, col) {
    return this.start.row === row && this.start.col === col;
  }

  isGoal(row, col) {
    return this.goal.row === row && this.goal.col === col;
  }
}

export const RUN_STATUS = {
  IDLE: 'idle',
  RUNNING: 'running',
  FINISHED: 'finished',
  CRASHED: 'crashed',
  TIMEOUT: 'timeout',
}

/**
 * 주행 모드 (개선 요구사항 1).
 * - EASY: 벽 충돌해도 실패 판정을 내지 않는다(벽 통과 자체는 여전히 막힘 - main.js car.stop()).
 *         목표 도달(FINISHED) 또는 시간 초과(TIMEOUT)로만 주행이 끝난다.
 * - HARD: 기존 동작 그대로. 벽에 닿는 즉시 CRASHED로 종료.
 */
export const RUN_MODE = {
  EASY: 'easy',
  HARD: 'hard',
}

const DEFAULT_TIME_LIMIT_MS = 60_000
// 목표 셀 중심에서 이 비율(셀 크기 대비) 안에 차량 중심이 들어오면 "완주"로 판정한다.
const GOAL_RADIUS_FACTOR = 0.6

/** 차량이 목표 셀에 충분히 가까이 도달했는지 확인한다. */
export function isCarAtGoal(maze, car) {
  const goalX = (maze.goal.col + 0.5) * maze.cellSize
  const goalY = (maze.goal.row + 0.5) * maze.cellSize
  const threshold = maze.cellSize * GOAL_RADIUS_FACTOR
  return Math.hypot(car.x - goalX, car.y - goalY) <= threshold
}

/**
 * 완주/충돌/시간초과를 판정하는 상태머신 (6일차).
 * 순수 로직만 다루고 렌더링/타이머는 호출자(main.js)가 requestAnimationFrame에서 매 프레임 update()를 불러준다.
 */
export class RunManager {
  constructor({ timeLimitMs = DEFAULT_TIME_LIMIT_MS } = {}) {
    this.timeLimitMs = timeLimitMs
    this.status = RUN_STATUS.IDLE
    this.startedAt = null
    this.elapsedMs = 0
    this.result = null
  }

  start(now) {
    this.status = RUN_STATUS.RUNNING
    this.startedAt = now
    this.elapsedMs = 0
    this.result = null
  }

  isRunning() {
    return this.status === RUN_STATUS.RUNNING
  }

  /**
   * @param {{now:number, collided:boolean, reachedGoal:boolean, mode?:string}} frameInfo
   *   mode를 생략하면 RUN_MODE.HARD로 취급한다(기존 호출부/테스트와의 하위 호환 - 벽에 닿으면
   *   바로 CRASHED). 이지 모드에서 실패 판정을 끄려면 호출부가 명시적으로 mode: RUN_MODE.EASY를
   *   넘겨야 한다. 벽 통과 차단 자체(car.stop())는 main.js가 모드와 무관하게 항상 적용한다.
   * @returns {boolean} 이번 프레임에 새로 종료되었으면 true
   */
  update({ now, collided, reachedGoal, mode = RUN_MODE.HARD }) {
    if (!this.isRunning()) return false

    this.elapsedMs = now - this.startedAt

    if (reachedGoal) {
      this._finish(RUN_STATUS.FINISHED, `완주! ${(this.elapsedMs / 1000).toFixed(2)}초`)
      return true
    }
    if (collided && mode === RUN_MODE.HARD) {
      this._finish(RUN_STATUS.CRASHED, `충돌! ${(this.elapsedMs / 1000).toFixed(2)}초 만에 벽에 부딪혔어요.`)
      return true
    }
    if (this.elapsedMs >= this.timeLimitMs) {
      this._finish(RUN_STATUS.TIMEOUT, `시간 초과 (${Math.round(this.timeLimitMs / 1000)}초 제한)`)
      return true
    }
    return false
  }

  _finish(status, message) {
    this.status = status
    this.result = { status, elapsedMs: this.elapsedMs, message }
  }

  reset() {
    this.status = RUN_STATUS.IDLE
    this.startedAt = null
    this.elapsedMs = 0
    this.result = null
  }
}

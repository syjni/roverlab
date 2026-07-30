export const RUN_STATUS = {
  IDLE: 'idle',
  RUNNING: 'running',
  PAUSED: 'paused',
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

const GOAL_OVERLAP_RATIO = 0.5

function clipPolygonToBoundary(polygon, isInside, intersection) {
  const clipped = []
  for (let index = 0; index < polygon.length; index += 1) {
    const current = polygon[index]
    const previous = polygon[(index + polygon.length - 1) % polygon.length]
    const currentInside = isInside(current)
    const previousInside = isInside(previous)

    if (currentInside !== previousInside) clipped.push(intersection(previous, current))
    if (currentInside) clipped.push(current)
  }
  return clipped
}

function polygonArea(polygon) {
  let twiceArea = 0
  for (let index = 0; index < polygon.length; index += 1) {
    const current = polygon[index]
    const next = polygon[(index + 1) % polygon.length]
    twiceArea += current.x * next.y - next.x * current.y
  }
  return Math.abs(twiceArea) / 2
}

function carCorners(car) {
  const halfLength = Number.isFinite(car.length) && car.length > 0 ? car.length / 2 : 0
  const halfWidth = Number.isFinite(car.width) && car.width > 0 ? car.width / 2 : 0
  if (halfLength === 0 || halfWidth === 0) return []

  const angle = Number.isFinite(car.angle) ? car.angle : 0
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  const forward = { x: cos * halfLength, y: sin * halfLength }
  const side = { x: -sin * halfWidth, y: cos * halfWidth }

  return [
    { x: car.x + forward.x + side.x, y: car.y + forward.y + side.y },
    { x: car.x + forward.x - side.x, y: car.y + forward.y - side.y },
    { x: car.x - forward.x - side.x, y: car.y - forward.y - side.y },
    { x: car.x - forward.x + side.x, y: car.y - forward.y + side.y },
  ]
}

function carBodyOverlapRatioWithGoalCell(maze, car, corners) {
  if (corners.length === 0) return 0

  const minX = maze.goal.col * maze.cellSize
  const maxX = minX + maze.cellSize
  const minY = maze.goal.row * maze.cellSize
  const maxY = minY + maze.cellSize
  const interpolateAtX = (boundary) => (from, to) => {
    const ratio = (boundary - from.x) / (to.x - from.x)
    return { x: boundary, y: from.y + (to.y - from.y) * ratio }
  }
  const interpolateAtY = (boundary) => (from, to) => {
    const ratio = (boundary - from.y) / (to.y - from.y)
    return { x: from.x + (to.x - from.x) * ratio, y: boundary }
  }

  let overlapPolygon = corners
  overlapPolygon = clipPolygonToBoundary(overlapPolygon, (point) => point.x >= minX, interpolateAtX(minX))
  overlapPolygon = clipPolygonToBoundary(overlapPolygon, (point) => point.x <= maxX, interpolateAtX(maxX))
  overlapPolygon = clipPolygonToBoundary(overlapPolygon, (point) => point.y >= minY, interpolateAtY(minY))
  overlapPolygon = clipPolygonToBoundary(overlapPolygon, (point) => point.y <= maxY, interpolateAtY(maxY))

  if (overlapPolygon.length < 3) return 0
  return polygonArea(overlapPolygon) / (car.length * car.width)
}

/**
 * 차체 폴리곤이 목표 셀 경계 중 실제로 어느 방향으로 튀어나와 있는지 반환한다.
 * "차량 중심에서 가장 가까운 변"을 추정하던 이전 방식은, 차가 셀 중앙을 지나 반대편(막힌 벽)에
 * 더 가까워지는 순간 진입 방향이 그 막힌 벽으로 뒤바뀌어 겹침이 100%여도 도착을 놓치는 버그가
 * 있었다. 실제로 셀 경계를 넘어선 모서리만 검사하면 이런 오판이 생기지 않는다.
 */
function goalBoundaryProtrusionDirections(maze, car, corners) {
  const minX = maze.goal.col * maze.cellSize
  const maxX = minX + maze.cellSize
  const minY = maze.goal.row * maze.cellSize
  const maxY = minY + maze.cellSize
  const directions = new Set()
  for (const corner of corners) {
    if (corner.y < minY) directions.add('N')
    if (corner.x > maxX) directions.add('E')
    if (corner.y > maxY) directions.add('S')
    if (corner.x < minX) directions.add('W')
  }
  return directions
}

/**
 * 차량이 목표 셀에 들어왔는지 확인한다.
 * - 회전된 차체와 목표 셀의 실제 겹침 면적을 계산해 차체의 50% 이상이 들어와야 도착.
 * - 중심이 인접 셀에 있거나 막 경계를 넘었을 때는 진입한 면의 통로도 열려 있어야 한다.
 *   이 조건이 없으면 닫힌 벽 너머 목표 칸과 차체가 겹쳐도 완주가 되는 오판이 생긴다.
 */
export function isCarAtGoal(maze, car) {
  if (!maze || !car || !Number.isFinite(car.x) || !Number.isFinite(car.y) || !(maze.cellSize > 0)) return false

  const carRow = Math.floor(car.y / maze.cellSize)
  const carCol = Math.floor(car.x / maze.cellSize)
  if (!maze.inBounds(carRow, carCol)) return false

  const corners = carCorners(car)

  if (carRow === maze.goal.row && carCol === maze.goal.col) {
    const protrusions = goalBoundaryProtrusionDirections(maze, car, corners)
    const blockedByWall = [...protrusions].some((direction) => maze.hasWall(maze.goal.row, maze.goal.col, direction))
    if (blockedByWall) return false
    return carBodyOverlapRatioWithGoalCell(maze, car, corners) >= GOAL_OVERLAP_RATIO
  }

  const rowDelta = maze.goal.row - carRow
  const colDelta = maze.goal.col - carCol
  if (Math.abs(rowDelta) + Math.abs(colDelta) !== 1) return false

  let direction = 'W'
  if (rowDelta === -1) direction = 'N'
  else if (rowDelta === 1) direction = 'S'
  else if (colDelta === 1) direction = 'E'
  if (maze.hasWall(carRow, carCol, direction)) return false

  return carBodyOverlapRatioWithGoalCell(maze, car, corners) >= GOAL_OVERLAP_RATIO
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
    this.pausedAt = null
    this.resumedAt = null
    this.pausedDurationMs = 0
    this.elapsedMs = 0
    this.result = null
  }

  start(now) {
    this.status = RUN_STATUS.RUNNING
    this.startedAt = now
    this.pausedAt = null
    this.resumedAt = null
    this.pausedDurationMs = 0
    this.elapsedMs = 0
    this.result = null
  }

  isRunning() {
    return this.status === RUN_STATUS.RUNNING
  }

  isActive() {
    return this.status === RUN_STATUS.RUNNING || this.status === RUN_STATUS.PAUSED
  }

  pause(now) {
    if (!this.isRunning()) return false

    this.elapsedMs = this._getElapsedMs(now)
    this.status = RUN_STATUS.PAUSED
    this.pausedAt = now
    return true
  }

  resume(now) {
    if (this.status !== RUN_STATUS.PAUSED) return false

    this.pausedDurationMs += now - this.pausedAt
    this.status = RUN_STATUS.RUNNING
    this.resumedAt = now
    this.pausedAt = null
    return true
  }

  _getElapsedMs(now) {
    return now - this.startedAt - this.pausedDurationMs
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

    this.elapsedMs = this._getElapsedMs(now)

    if (reachedGoal) {
      this._finish(RUN_STATUS.FINISHED, `주행 완료! ${(this.elapsedMs / 1000).toFixed(2)}초`)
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
    this.pausedAt = null
    this.resumedAt = null
    this.pausedDurationMs = 0
    this.elapsedMs = 0
    this.result = null
  }
}

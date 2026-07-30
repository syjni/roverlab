const DEFAULTS = {
  windowMs: 3000,
  historySize: 24,
  minSamples: 8,
  minRepeats: 2,
  movementThresholdPx: 2,
  directionBins: 8,
}

function finite(value) {
  return typeof value === 'number' && Number.isFinite(value)
}

function normalizeAngle(angle) {
  const twoPi = Math.PI * 2
  return ((angle % twoPi) + twoPi) % twoPi
}

function quantizeDirection(angle, bins) {
  const step = (Math.PI * 2) / bins
  return Math.floor((normalizeAngle(angle) + step / 2) / step) % bins
}

function sameState(a, b) {
  return a.row === b.row && a.col === b.col && a.direction === b.direction
}

function hasRepeatedPattern(states, minRepeats) {
  const maxPeriod = Math.floor(states.length / minRepeats)
  for (let period = 1; period <= maxPeriod; period += 1) {
    const patternStart = states.length - period * minRepeats
    let repeats = true
    for (let repeat = 1; repeat < minRepeats && repeats; repeat += 1) {
      for (let i = 0; i < period; i += 1) {
        if (!sameState(states[patternStart + i], states[patternStart + repeat * period + i])) {
          repeats = false
          break
        }
      }
    }
    if (repeats) return true
  }
  return false
}

/**
 * DOM-independent detector for an auto-driven vehicle that is cycling in place.
 * Each observation advances time by dtMs; no wall/maze object is required.
 */
export class StallDetector {
  constructor(options = {}) {
    this.options = { ...DEFAULTS, ...options }
    this.reset()
  }

  reset() {
    this._history = []
    this._positions = []
    this._timeMs = 0
    this._stalled = false
    this._notificationPending = false
  }

  /**
   * @param {{x:number,y:number,angle:number,cellSize:number,
   *          autopilotEnabled?:boolean,autopilot?:boolean,running?:boolean,dtMs?:number}} input
   * @returns {{stalled:boolean, notify:boolean}}
   */
  observe(input = {}) {
    const autopilot = input.autopilotEnabled ?? input.autopilot
    if (!autopilot || input.running !== true) {
      this._clearObservationWindow()
      return { stalled: false, notify: false }
    }

    if (!finite(input.x) || !finite(input.y) || !finite(input.angle) || !(input.cellSize > 0)) {
      this._clearObservationWindow()
      return { stalled: false, notify: false }
    }

    const dtMs = finite(input.dtMs) && input.dtMs >= 0 ? input.dtMs : 16.6666666667
    this._timeMs += dtMs
    this._positions.push({ x: input.x, y: input.y, timeMs: this._timeMs })
    const windowStart = this._timeMs - this.options.windowMs
    while (this._positions.length > 1 && this._positions[1].timeMs < windowStart) this._positions.shift()

    this._history.push({
      row: Math.floor(input.y / input.cellSize),
      col: Math.floor(input.x / input.cellSize),
      direction: quantizeDirection(input.angle, this.options.directionBins),
    })
    while (this._history.length > this.options.historySize) this._history.shift()

    const windowExpired = this._timeMs >= this.options.windowMs
    const repeated = hasRepeatedPattern(this._history, this.options.minRepeats)
    const enoughSamples = this._history.length >= this.options.minSamples
    const detected = windowExpired && enoughSamples && this._windowDistance() <= this.options.movementThresholdPx && repeated

    if (detected && !this._stalled) this._notificationPending = true
    this._stalled = detected
    return { stalled: this._stalled, notify: this.consumeNotification() }
  }

  consumeNotification() {
    if (!this._notificationPending) return false
    this._notificationPending = false
    return true
  }

  _clearObservationWindow() {
    this._history = []
    this._positions = []
    this._timeMs = 0
    this._stalled = false
  }

  _windowDistance() {
    let distance = 0
    for (let i = 1; i < this._positions.length; i += 1) {
      distance += Math.hypot(
        this._positions[i].x - this._positions[i - 1].x,
        this._positions[i].y - this._positions[i - 1].y,
      )
    }
    return distance
  }
}

export { hasRepeatedPattern, quantizeDirection }

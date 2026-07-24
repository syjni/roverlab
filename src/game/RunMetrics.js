/**
 * RoverLab Phase 2A: 한 번의 주행을 정량 평가하기 위한 순수(DOM 독립) 지표 모델.
 *
 * 이 모듈은 시뮬레이션을 "관찰"만 한다 - 차량 물리/충돌/센서/RunManager를 전혀 바꾸지 않고,
 * 엔진이 매 프레임 넘겨주는 관측값(위치·각도·충돌 여부·제어 모드·상태)만 받아 지표를 누적한다.
 * Phase 2B에서 SimulationEngine이 이 인스턴스를 소유하고 tick()에서 observe()를 호출할 예정이며,
 * 이번 단계(2A)에서는 엔진/‌UI에 연결하지 않는다.
 *
 * 설계 원칙:
 * - 시간은 자체 타이머(performance.now/interval)를 만들지 않고, RunManager.elapsedMs를
 *   start/finish/getSnapshot에서 전달받아 스냅샷에 담는다.
 * - getSnapshot()은 언제나 JSON 직렬화 가능한 "새" plain object를 반환하며, 반환값을 밖에서
 *   수정해도 내부 상태에 영향을 주지 않는다(중첩 객체까지 복사).
 * - DOM 요소를 인자로 받지 않는다.
 */

const DEG = Math.PI / 180
const TWO_PI = Math.PI * 2

// --- 튜닝 상수 (매직 넘버 금지) ---

/** 한 회전 에피소드의 누적 각도가 이 값을 넘으면 "의미 있는 회전 1회"로 확정한다. */
export const TURN_EPISODE_THRESHOLD_RAD = 45 * DEG

/**
 * 프레임 간 각도 변화가 이 값보다 작으면 "직진/노이즈"로 간주하고 회전 에피소드에 반영하지 않는다.
 * 부동소수점 오차와 미세 흔들림을 걸러낸다. 실제 수동/자동 회전의 프레임당 각속도(대략 3.6°/f,
 * 7.5°/f)보다 충분히 작아 정상 회전은 그대로 인정된다.
 */
export const TURN_DEADZONE_RAD = 0.5 * DEG

/**
 * 회전 에피소드가 끝났다고 보는 "직진 유지" 시간(ms). deadzone 미만(직진/노이즈) 프레임이
 * 이 시간만큼 연속되면 현재 에피소드를 종료하고, 다음 회전은 새 에피소드로 다시 셀 수 있다.
 * 프레임 수가 아니라 dtMs 누적을 쓰므로 프레임레이트와 무관하게 동작한다.
 */
export const STRAIGHT_RESET_MS = 250

/**
 * 프레임 간 이동 거리가 이 값보다 작으면 부동소수점 노이즈/정지로 보고 누적하지 않는다.
 * (기준점도 갱신하지 않아, 느린 실제 이동은 여러 프레임에 걸쳐 결국 정확히 합산된다.)
 */
export const MIN_MOVE_PX = 1e-3

/**
 * 충돌 재무장(re-arm) 거리 = 이 비율 × 시작 시점 cellSize.
 *
 * [Phase 2B에서 발견한 문제] 엔진의 easy 모드 물리는 벽에 닿으면 그 프레임 속도를 0으로 만들고
 * 위치를 유지한다. 다음 프레임에 다시 전진하면 아주 작은(서브픽셀) 거리만큼 나아갔다가 몇 프레임 뒤
 * 재충돌한다("벽에 붙어 밀고 있는" 상태가 사실은 collided=true/false를 빠르게 오간다). 순수한
 * 상승 엣지만으로 세면 "한 번 벽에 붙어 있는" 동안 충돌이 여러 번(실측 3회)으로 부풀려진다.
 *
 * 그래서 한 번 충돌을 센 뒤에는, 차량이 충돌 지점에서 이 거리 이상 실제로 벗어났을 때에만 다음
 * 충돌을 다시 셀 수 있도록(재무장) 한다. 서브픽셀 크리프는 이 거리를 넘지 못해 1회로 유지되고,
 * 후진 등으로 확실히 떨어진 뒤 다시 부딪히면 새 충돌로 인정된다.
 */
export const COLLISION_REARM_CELL_FRACTION = 0.25
/** cellSize를 모를 때 쓰는 절대 재무장 거리(px). */
export const COLLISION_REARM_FALLBACK_PX = 8

/** status → success 매핑. 문자열 값은 RunManager.RUN_STATUS와 동일하게 맞춘다(결합은 하지 않음). */
export const SUCCESS_BY_STATUS = {
  idle: null,
  running: null,
  finished: true,
  crashed: false,
  timeout: false,
  error: false,
}

const STATUS_IDLE = 'idle'
const STATUS_RUNNING = 'running'

/** 각도 차이를 [-π, π] 범위로 정규화한다 (359°→1° = +2°, 1°→359° = -2°). */
export function normalizeAngleDelta(delta) {
  let d = delta % TWO_PI
  if (d > Math.PI) d -= TWO_PI
  else if (d < -Math.PI) d += TWO_PI
  return d
}

export class RunMetrics {
  constructor() {
    this.reset()
  }

  /** 아무 실행도 진행 중이 아닌 초기 상태로 되돌린다. */
  reset() {
    this._active = false
    this._status = STATUS_IDLE

    this.collisions = 0
    this.distancePx = 0
    this.turns = 0

    this._prevX = null
    this._prevY = null
    this._prevAngle = null

    // 충돌 재무장 상태 (위 COLLISION_REARM_CELL_FRACTION 설명 참고)
    this._collisionArmed = true // 다음 충돌을 셀 수 있는가
    this._contactX = null // 마지막으로 센 충돌 지점
    this._contactY = null
    this._rearmDistPx = COLLISION_REARM_FALLBACK_PX

    // 회전 에피소드 상태
    this._turnDir = 0 // 0=에피소드 없음(직진), +1/-1=현재 회전 방향
    this._turnAccum = 0 // 현재 에피소드의 누적 각도(부호 포함)
    this._episodeCounted = false // 현재 에피소드가 이미 turns에 반영됐는지
    this._straightMs = 0 // deadzone 미만 프레임이 연속으로 유지된 시간(ms)

    // 제어 모드 관측
    this._sawManual = false
    this._sawAuto = false

    this._cellSize = null
    this._mazeSize = null
    this._runMode = null
    this._elapsedMs = 0
  }

  /**
   * 새 실행을 시작한다. 시작점 기준값을 잡고 모든 누적치를 0으로 초기화한다.
   * 여기서 잡은 시작 위치/각도는 누적에 포함되지 않으므로 리셋/미로변경/시작 텔레포트가 자연히 제외된다.
   * @param {{position:{x:number,y:number}, angle:number, cellSize:number,
   *          mazeSize:{rows:number,cols:number}, runMode?:string}} params
   */
  start({ position, angle, cellSize, mazeSize, runMode = null } = {}) {
    this.reset()
    this._active = true
    this._status = STATUS_RUNNING

    this._prevX = position?.x ?? 0
    this._prevY = position?.y ?? 0
    this._prevAngle = angle ?? 0

    this._cellSize = typeof cellSize === 'number' && cellSize > 0 ? cellSize : null
    this._rearmDistPx = this._cellSize
      ? COLLISION_REARM_CELL_FRACTION * this._cellSize
      : COLLISION_REARM_FALLBACK_PX
    this._mazeSize = mazeSize ? { rows: mazeSize.rows, cols: mazeSize.cols } : null
    this._runMode = runMode
    this._elapsedMs = 0
  }

  /**
   * 한 프레임을 관측한다. 실행 중(start 이후 finish/reset 이전)이고 status가 running일 때만 누적한다.
   * @param {{position:{x:number,y:number}, angle:number, collided:boolean,
   *          controlMode?:('manual'|'auto'), status?:string, dtMs?:number}} frame
   */
  observe({ position, angle, collided = false, controlMode, status, dtMs = 0 } = {}) {
    // 실행 중이 아닐 때의 관측(실행 전 충돌/위치 보정 등)은 지표에 반영하지 않는다.
    if (!this._active) return
    if (status && status !== STATUS_RUNNING) return

    const x = position?.x ?? this._prevX
    const y = position?.y ?? this._prevY
    const ang = angle ?? this._prevAngle

    this._accumulateCollision(collided, x, y)
    this._accumulateDistance(x, y)
    this._accumulateTurn(ang, dtMs)
    this._trackControlMode(controlMode)

    // 기준점 갱신 책임 분리:
    // - 위치(_prevX/_prevY)는 _accumulateDistance가 "임계값을 넘긴 프레임에서만" 갱신한다
    //   (노이즈 프레임에서 기준점을 옮기지 않아야 미세 이동이 새지 않는다).
    // - 각도(_prevAngle)는 _accumulateTurn이 매 프레임 갱신한다.
    // - 충돌 재무장 상태는 _accumulateCollision이 관리한다.
  }

  /**
   * 충돌 카운팅 (재무장 방식).
   * - 무장(armed) 상태에서 충돌하면 1회 세고 해제(disarm)하며 충돌 지점을 기록한다.
   * - 붙어 있는 동안(연속 충돌)은 해제 상태라 추가로 세지 않는다.
   * - 충돌 지점에서 재무장 거리 이상 실제로 벗어나면 다시 무장한다(그 후 충돌은 새 충돌).
   * 이렇게 하면 서브픽셀 크리프 재충돌은 1회로 유지되고, 확실히 떨어졌다 다시 부딪히면 추가된다.
   */
  _accumulateCollision(collided, x, y) {
    if (collided) {
      if (this._collisionArmed) {
        this.collisions += 1
        this._collisionArmed = false
        this._contactX = x
        this._contactY = y
      }
    } else if (!this._collisionArmed && this._contactX !== null) {
      const away = Math.hypot(x - this._contactX, y - this._contactY)
      if (away >= this._rearmDistPx) this._collisionArmed = true
    }
  }

  /** 기준점과의 유클리드 거리 누적. 노이즈/정지는 임계값으로 걸러내고, 그 프레임은 기준점도 유지한다. */
  _accumulateDistance(x, y) {
    if (this._prevX === null || this._prevY === null) {
      this._prevX = x
      this._prevY = y
      return
    }
    const delta = Math.hypot(x - this._prevX, y - this._prevY)
    if (delta > MIN_MOVE_PX) {
      this.distancePx += delta
      this._prevX = x
      this._prevY = y
    }
    // delta가 임계값 이하면 누적하지 않고 기준점도 갱신하지 않는다(observe 말미의 일괄 갱신도
    // 아래 규칙과 어긋나지 않도록, 위 분기에서만 _prevX/_prevY를 갱신한다).
  }

  /**
   * 회전 에피소드 카운팅.
   * - 프레임 간 각도차를 정규화해 deadzone과 비교한다.
   * - deadzone 미만(직진/노이즈)이 STRAIGHT_RESET_MS만큼 지속되면 현재 에피소드를 종료한다.
   * - 같은 방향으로 누적된 각도의 절댓값이 임계값을 넘으면 그 에피소드를 1회로 확정한다(에피소드당 1회).
   * - 방향이 반전되면 현재 에피소드를 끝내고 이번 프레임부터 새 에피소드를 시작한다.
   */
  _accumulateTurn(angle, dtMs) {
    if (this._prevAngle === null) {
      this._prevAngle = angle
      return
    }
    const dTheta = normalizeAngleDelta(angle - this._prevAngle)
    this._prevAngle = angle

    const sign = dTheta > TURN_DEADZONE_RAD ? 1 : dTheta < -TURN_DEADZONE_RAD ? -1 : 0

    if (sign === 0) {
      // 직진/노이즈 프레임: 충분히 지속되면 에피소드 종료
      this._straightMs += dtMs
      if (this._straightMs >= STRAIGHT_RESET_MS) this._endTurnEpisode()
      return
    }

    this._straightMs = 0

    if (this._turnDir === 0) {
      this._beginTurnEpisode(sign, dTheta)
    } else if (sign === this._turnDir) {
      this._turnAccum += dTheta
    } else {
      // 방향 반전 → 이전 에피소드 종료 후 이번 프레임으로 새 에피소드 시작
      this._endTurnEpisode()
      this._beginTurnEpisode(sign, dTheta)
    }

    if (!this._episodeCounted && Math.abs(this._turnAccum) >= TURN_EPISODE_THRESHOLD_RAD) {
      this.turns += 1
      this._episodeCounted = true
    }
  }

  _beginTurnEpisode(sign, dTheta) {
    this._turnDir = sign
    this._turnAccum = dTheta
    this._episodeCounted = false
  }

  _endTurnEpisode() {
    this._turnDir = 0
    this._turnAccum = 0
    this._episodeCounted = false
    this._straightMs = 0
  }

  _trackControlMode(controlMode) {
    if (controlMode === 'manual') this._sawManual = true
    else if (controlMode === 'auto') this._sawAuto = true
  }

  /** 관측된 tick을 기준으로 사용된 제어 모드를 확정한다: manual | auto | mixed | null. */
  _resolveControlMode() {
    if (this._sawManual && this._sawAuto) return 'mixed'
    if (this._sawManual) return 'manual'
    if (this._sawAuto) return 'auto'
    return null
  }

  /**
   * 실행을 종료 상태로 확정한다. 이후 observe는 무시된다.
   * @param {{status:string, elapsedMs?:number, runMode?:string}} params
   */
  finish({ status, elapsedMs, runMode } = {}) {
    this._active = false
    if (status) this._status = status
    if (typeof elapsedMs === 'number') this._elapsedMs = elapsedMs
    if (runMode !== undefined) this._runMode = runMode
  }

  /**
   * JSON 직렬화 가능한 결과 스냅샷을 반환한다. 매 호출마다 새 객체를 만들고 중첩 객체까지 복사하므로
   * 반환값을 밖에서 수정해도 내부 상태는 바뀌지 않는다.
   * @param {{elapsedMs?:number}} [params] elapsedMs를 주면 우선 사용(주행 중 실시간 표시용),
   *   생략하면 start/finish에서 받아둔 값을 쓴다.
   */
  getSnapshot({ elapsedMs } = {}) {
    const status = this._status
    const success = status in SUCCESS_BY_STATUS ? SUCCESS_BY_STATUS[status] : null
    const cellSize = this._cellSize
    const distanceCells = cellSize && cellSize > 0 ? this.distancePx / cellSize : 0

    return {
      status,
      success,
      elapsedMs: typeof elapsedMs === 'number' ? elapsedMs : this._elapsedMs,
      distancePx: this.distancePx,
      distanceCells,
      collisions: this.collisions,
      turns: this.turns,
      controlMode: this._resolveControlMode(),
      runMode: this._runMode,
      mazeSize: this._mazeSize ? { rows: this._mazeSize.rows, cols: this._mazeSize.cols } : null,
    }
  }
}

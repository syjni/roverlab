/**
 * 차량 물리 모델 (2일차: 키보드 수동 조작용 단순 아케이드 모델).
 * 각속도 회전 + 가속/마찰 기반 전진 속도, 실제 자동차 물리를 흉내내되
 * "마찰을 속도/가속도 배율로 단순화"한다는 프로젝트 리스크 대응 방침을 따른다.
 *
 * 물리값은 6일차에 한 번 재조정되었다: 자동 주행(drive(sensor)) 알고리즘이 좁은 통로에서
 * 회전을 완료하기 전에 관성으로 벽을 스치는 문제가 있어, 최고 속도를 낮추고 마찰/회전 속도를
 * 높여서 "막히면 확실히 멈추고 돈다"는 동작이 더 안정적으로 나오도록 했다.
 *
 * 8일차 이후 개선: maxSpeed/acceleration/friction/turnSpeed는 이제 "기준값"(base*)에
 * 바닥 재질(#5)과 모터 슬라이더(#6) 배율을 곱한 "유효값"이다. _recomputeEffectivePhysics()가
 * 이 유효값들(this.maxSpeed 등 기존 이름 그대로)을 다시 계산하므로, integrate()는 그대로 두고도
 * 재질/모터 변경이 자동 반영된다. wheelBase도 유효 maxSpeed/turnSpeed에서 매번 다시 계산해서
 * "완전 반대 방향 바퀴 = turnSpeed와 동일한 회전각속도"가 항상 성립하도록 한다(#2).
 */
export class Car {
  constructor({
    x,
    y,
    angle = 0,
    radius = 12,
    width,
    length,
    carRatio = 1.5, // length/width 비율 (8일차 #3, 기본 3:2)
    maxSpeed = 60,
    acceleration = 240,
    friction = 1000,
    turnSpeed = Math.PI * 2.5,
    wheelBase,
  }) {
    this.x = x
    this.y = y
    this.angle = angle // 라디안. 0 = +x(오른쪽) 방향, 값이 커질수록 시계방향 회전
    this.radius = radius
    this.speed = 0 // px/s, 양수 = 전진, 음수 = 후진

    // 차체 기하 (#3): width 기준으로 length = width * carRatio. 통로 폭 스케일(#4)은
    // main.js가 setWidth()로 갱신하고, 비율 자체가 바뀌면 setCarRatio()를 쓴다.
    this.width = width ?? radius * 2
    this.carRatio = carRatio
    this.length = length ?? this.width * this.carRatio

    // 기준(base) 물리값 - 바닥 재질/모터 슬라이더 배율이 적용되기 전의 "설계값"
    this.baseMaxSpeed = maxSpeed
    this.baseAcceleration = acceleration
    this.baseFriction = friction
    this.baseTurnSpeed = turnSpeed

    // 바닥 재질(#5) + 모터 슬라이더(#6) 배율. 기본값은 전부 1(=바닥재질 wood, 슬라이더 중립)이라
    // 배율 적용 전 8일차 이전 동작과 100% 동일하다.
    this.floorMaterial = { id: 'default', traction: 1, maxSpeedScale: 1, turnEfficiency: 1, drag: 1 }
    this.motorPowerScale = 1
    this.turnPowerScale = 1
    this.dragScale = 1

    this.wheelBase = wheelBase
    this._recomputeEffectivePhysics()
  }

  /** 바닥재질/모터 배율을 반영해 유효 물리값(maxSpeed/acceleration/friction/turnSpeed/wheelBase)을 갱신한다. */
  _recomputeEffectivePhysics() {
    const m = this.floorMaterial
    this.acceleration = this.baseAcceleration * m.traction * this.motorPowerScale
    this.maxSpeed = this.baseMaxSpeed * m.maxSpeedScale
    this.turnSpeed = this.baseTurnSpeed * m.turnEfficiency * this.turnPowerScale
    this.friction = this.baseFriction * m.drag * this.dragScale
    // 완전 반대 방향(vL=-vR=maxSpeed)일 때 각속도가 정확히 turnSpeed가 되도록 역산.
    // (#2 요구사항: 자동주행 90도 커밋 계산이 참조하는 sensor.turnSpeed와 ω가 항상 일관되어야 함)
    this.wheelBase = (2 * this.maxSpeed) / this.turnSpeed
  }

  /** 바닥 재질을 바꾸고 유효 물리값을 다시 계산한다 (#5). */
  setFloorMaterial(material) {
    this.floorMaterial = material
    this._recomputeEffectivePhysics()
  }

  /** 모터 힘/회전 민감도/감속·저항 배율을 바꾸고 유효 물리값을 다시 계산한다 (#6). 생략한 값은 유지된다. */
  setMotorTuning({ motorPowerScale, turnPowerScale, dragScale } = {}) {
    if (motorPowerScale !== undefined) this.motorPowerScale = motorPowerScale
    if (turnPowerScale !== undefined) this.turnPowerScale = turnPowerScale
    if (dragScale !== undefined) this.dragScale = dragScale
    this._recomputeEffectivePhysics()
  }

  /** 미로 폭(cellSize)에 맞춰 차폭/차체 길이를 다시 계산한다 (#4 자동 스케일링, #3 비율 반영). */
  setWidth(width) {
    this.width = width
    this.length = this.width * this.carRatio
    this.radius = this.width / 2
  }

  /** 차체 비율(length/width)을 바꾸고 length를 다시 계산한다 (#3). */
  setCarRatio(carRatio) {
    this.carRatio = carRatio
    this.length = this.width * this.carRatio
  }

  reset(x, y, angle = 0) {
    this.x = x
    this.y = y
    this.angle = angle
    this.speed = 0
  }

  stop() {
    this.speed = 0
  }

  applyPosition({ x, y }) {
    this.x = x
    this.y = y
  }

  /**
   * 입력을 받아 각도/속도를 갱신하고, 그 결과로 이동했을 때의 다음 좌표를 계산해 반환한다.
   * 실제 위치(this.x/this.y)는 바꾸지 않는다 — 충돌 검사 후 호출자가 applyPosition으로 확정한다.
   * @param {{forward:boolean, backward:boolean, left:boolean, right:boolean, steer?:number,
   *          leftWheel?:number, rightWheel?:number}} input
   *   steer(8일차 추가): -1~1의 연속 조향값. main.c의 wall_follow_right_p() 같은 P제어
   *   조향을 표현하기 위해 도입했다 — 0이 아니면 이 값에 비례해 회전하고(steer*turnSpeed*dt),
   *   0이거나 아예 없으면 기존 left/right boolean 회전으로 폴백한다(하위 호환).
   *   leftWheel/rightWheel(8일차 개선 #2 추가): -1~1의 좌/우 바퀴 출력. 실물 RC카의
   *   differential drive를 재현한다 - 하나라도 주어지면(둘 다 없으면 폴백) 아래 별도 경로로
   *   처리하고 forward/backward/left/right/steer는 무시한다.
   * @param {number} dt 초 단위 프레임 간격
   */
  integrate(input, dt) {
    const hasWheelInput = typeof input.leftWheel === 'number' || typeof input.rightWheel === 'number'
    if (hasWheelInput) return this._integrateDifferential(input, dt)

    if (input.forward) this.speed += this.acceleration * dt
    if (input.backward) this.speed -= this.acceleration * dt

    if (!input.forward && !input.backward) {
      const decel = this.friction * dt
      if (this.speed > 0) this.speed = Math.max(0, this.speed - decel)
      else if (this.speed < 0) this.speed = Math.min(0, this.speed + decel)
    }

    this.speed = Math.max(-this.maxSpeed / 2, Math.min(this.maxSpeed, this.speed))

    // 회전은 정지 상태에서도 가능한 아케이드 조작감 (탑다운 미로 조작에 적합)
    // steer가 0이 아니면 연속값을 우선 적용하고, 그렇지 않으면 boolean 회전을 쓴다.
    const boolTurn = (input.right ? 1 : 0) - (input.left ? 1 : 0)
    const turn = input.steer ? input.steer : boolTurn
    this.angle += this.turnSpeed * turn * dt

    return {
      x: this.x + Math.cos(this.angle) * this.speed * dt,
      y: this.y + Math.sin(this.angle) * this.speed * dt,
    }
  }

  /**
   * Differential drive 통합 경로 (8일차 개선 #2): 좌/우 바퀴 출력(-1~1)을 각각 선속도로 보고
   * v = (vL+vR)/2, ω = (vR-vL)/wheelBase로 계산한다. vL=-vR이면 v=0이 되어 차량 중앙을
   * 축으로 하는 순수 제자리 회전(피벗)이 된다 - 실물 RC카의 좌우 바퀴 역회전 피벗과 동일하다.
   * 가속/마찰을 거치지 않는 직접 속도 지령이라는 점이 아케이드 경로와 다르다(모터 PWM을
   * 바로 속도로 매핑하는 실물 모델에 더 가깝다).
   */
  _integrateDifferential(input, dt) {
    const vL = (input.leftWheel ?? 0) * this.maxSpeed
    const vR = (input.rightWheel ?? 0) * this.maxSpeed
    const v = (vL + vR) / 2
    const omega = (vR - vL) / this.wheelBase

    this.speed = Math.max(-this.maxSpeed / 2, Math.min(this.maxSpeed, v))
    this.angle += omega * dt

    return {
      x: this.x + Math.cos(this.angle) * this.speed * dt,
      y: this.y + Math.sin(this.angle) * this.speed * dt,
    }
  }
}

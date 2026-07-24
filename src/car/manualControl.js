/**
 * 방향키 회전 속도 완화 (8일차 개선 #7).
 *
 * 문제: 수동 조작과 자동 주행이 같은 turnSpeed(=Math.PI*2.5, ≈450deg/s)를 공유한다.
 * 자동주행 예제들은 sensor.turnSpeed를 그대로 참조해 정확히 90도를 커밋하므로, 이 값을
 * 직접 낮추면 예제들의 회전 계산이 깨진다.
 *
 * 해결: Car.integrate()의 steer 경로는 angle += turnSpeed * steer * dt로 계산된다는 점을
 * 이용해, 수동 좌/우 입력을 steer = ±(manualTurnSpeed / turnSpeed)로 환산해서 넘긴다.
 * turnSpeed가 몇이든 실제 회전각속도(turnSpeed * steer)는 항상 manualTurnSpeed로 고정되므로,
 * Car 클래스나 자동주행 로직은 전혀 건드리지 않고 수동 조작만 느리게 만들 수 있다.
 */
export const MANUAL_TURN_SPEED = Math.PI * 1.2

/**
 * 키보드 boolean { forward, backward, left, right } 입력을 Car.integrate가 바로 받을 수 있는
 * { forward, backward, left, right, steer } 형태로 바꾼다.
 * @param {{forward?:boolean, backward?:boolean, left?:boolean, right?:boolean}} keyboardState
 * @param {number} turnSpeed 현재 차량의 유효 turnSpeed(rad/s) - car.turnSpeed
 * @param {number} manualTurnSpeed 수동 조작이 실제로 돌아야 하는 각속도(rad/s)
 * @returns {{forward:boolean, backward:boolean, left:boolean, right:boolean, steer:number}}
 */
export function toManualInput(keyboardState, turnSpeed, manualTurnSpeed = MANUAL_TURN_SPEED) {
  const boolTurn = (keyboardState.right ? 1 : 0) - (keyboardState.left ? 1 : 0)
  const steer = boolTurn !== 0 ? boolTurn * (manualTurnSpeed / turnSpeed) : 0
  return { forward: false, backward: false, left: false, right: false, ...keyboardState, steer }
}

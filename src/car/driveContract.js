const CONTROL_KEYS = ['forward', 'backward', 'left', 'right']
const WHEEL_KEYS = ['leftWheel', 'rightWheel']
const STEER_MIN = -1
const STEER_MAX = 1

/**
 * drive(sensor)의 반환값을 검증하고, Car.integrate가 기대하는
 * { forward, backward, left, right, steer, leftWheel?, rightWheel? } 형태로 정규화한다.
 * 형식이 잘못된 경우 명확한 에러를 던진다 (4일차: 반환값 검증, 8일차: steer 추가,
 * 8일차 개선 #2: leftWheel/rightWheel 추가).
 *
 * steer는 선택 필드다: -1(왼쪽)~1(오른쪽) 범위의 연속 조향값으로, main.c의
 * wall_follow_right_p() 같은 P제어 조향을 포팅할 때 쓴다. 범위를 벗어나면 클램프하고,
 * 아예 주지 않으면 0으로 채워 Car.integrate가 기존 left/right boolean 회전으로
 * 폴백하게 한다 (하위 호환 - 기존 예제 3개는 steer를 전혀 몰라도 그대로 동작한다).
 *
 * leftWheel/rightWheel도 선택 필드다: -1(최대 후진)~1(최대 전진) 범위의 좌/우 바퀴 출력으로,
 * 실물 RC카의 differential drive(피벗 회전 포함)를 그대로 흉내내고 싶을 때 쓴다. 둘 다
 * 주지 않으면 결과 객체에 아예 포함되지 않아(sanitized에 키 자체가 없음) Car.integrate가
 * 기존 forward/backward/left/right/steer 경로로 폴백한다 (하위 호환).
 *
 * @param {unknown} result 사용자 drive(sensor) 함수의 반환값
 * @returns {{forward:boolean, backward:boolean, left:boolean, right:boolean, steer:number,
 *            leftWheel?:number, rightWheel?:number}}
 */
export function validateDriveResult(result) {
  if (result === null || typeof result !== 'object' || Array.isArray(result)) {
    throw new Error('drive(sensor)는 { forward, backward, left, right } 형태의 객체를 반환해야 합니다.')
  }

  const sanitized = { forward: false, backward: false, left: false, right: false, steer: 0 }
  for (const key of CONTROL_KEYS) {
    if (!(key in result)) continue
    if (typeof result[key] !== 'boolean') {
      throw new Error(
        `drive(sensor) 반환값의 "${key}" 값은 boolean이어야 합니다. (받은 값: ${JSON.stringify(result[key])})`
      )
    }
    sanitized[key] = result[key]
  }

  if ('steer' in result && result.steer !== undefined) {
    if (typeof result.steer !== 'number' || Number.isNaN(result.steer)) {
      throw new Error(
        `drive(sensor) 반환값의 "steer" 값은 -1~1 범위의 숫자여야 합니다. (받은 값: ${JSON.stringify(result.steer)})`
      )
    }
    sanitized.steer = Math.max(STEER_MIN, Math.min(STEER_MAX, result.steer))
  }

  for (const key of WHEEL_KEYS) {
    if (!(key in result) || result[key] === undefined) continue
    if (typeof result[key] !== 'number' || Number.isNaN(result[key])) {
      throw new Error(
        `drive(sensor) 반환값의 "${key}" 값은 -1~1 범위의 숫자여야 합니다. (받은 값: ${JSON.stringify(result[key])})`
      )
    }
    sanitized[key] = Math.max(STEER_MIN, Math.min(STEER_MAX, result[key]))
  }

  return sanitized
}

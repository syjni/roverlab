import { extractDriveFunction } from './driveCode.js'
import { SENSOR_NAMES } from '../car/sensorConfig.js'

/**
 * F4(4-12): 꺼진 센서는 sensor.<name> === null이다(sensors.js computeSensors 참고). 사용자
 * 코드가 그 값을 "그냥 읽기만" 해도 조용히 넘어가면(예: `sensor.rear > 20` -> `null > 20` ->
 * false) 왜 코드가 이상하게 동작하는지 알 방법이 없다. 그래서 drive(sensor)에 넘기는 sensor
 * 객체를 Proxy로 감싸, null인 "센서" 키에 접근할 때마다(그 값을 실제로 쓰든 안 쓰든) 이름을
 * 한 번씩 수집한다 - 중복 제거는 여기서 "이 한 번의 run() 호출 안에서"만 한다(같은 필드를
 * 코드가 여러 줄에서 참조해도 목록엔 한 번만 남는다). "이번 주행 전체에서 한 번만 경고"라는
 * 상위 정책(PRD 6-2)은 이 배열을 받는 쪽(SimulationEngine)이 담당한다 - 여기는 매 run() 호출
 * (매 프레임)마다 새로 만들어지므로 그 상태를 들고 있을 수 없다.
 *
 * dt/cellSize/turnSpeed처럼 센서가 아닌 키는 SENSOR_NAMES에 없으므로 절대 수집되지 않는다
 * (null이 될 일도 없지만, 혹시 그렇더라도 "센서가 꺼졌다"는 문구는 틀린 안내가 된다).
 */
function wrapSensorForNullWarnings(sensor, warnings) {
  if (!sensor || typeof sensor !== 'object') return sensor
  const sensorKeys = new Set(SENSOR_NAMES)
  return new Proxy(sensor, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver)
      if (value === null && sensorKeys.has(prop) && !warnings.includes(prop)) {
        warnings.push(prop)
      }
      return value
    },
  })
}

/**
 * Worker의 메시지 처리를 순수 함수(리듀서)로 분리한다.
 * 실제 Worker(self.onmessage/postMessage) 없이도 Node 환경에서 그대로 테스트할 수 있어서,
 * 이 프로젝트에서 가장 리스크가 큰 "사용자 코드 실행" 로직을 안전하게 검증할 수 있다.
 *
 * @param {{driveFn: Function|null}} state
 * @param {{type:string, payload:any}} message
 * @returns {{response: {type:string, payload:any}, nextState: {driveFn: Function|null}}}
 */
export function handleWorkerMessage(state, message) {
  const { type, payload } = message

  if (type === 'load-code') {
    try {
      const driveFn = extractDriveFunction(payload.code)
      if (typeof driveFn !== 'function') {
        return {
          nextState: { driveFn: null },
          response: { type: 'load-error', payload: { message: 'drive(sensor) 함수를 찾을 수 없습니다.' } },
        }
      }
      return { nextState: { driveFn }, response: { type: 'load-success', payload: {} } }
    } catch (err) {
      return {
        nextState: { driveFn: null },
        response: { type: 'load-error', payload: { message: err.message } },
      }
    }
  }

  if (type === 'run') {
    const { sensor, requestId } = payload
    if (typeof state.driveFn !== 'function') {
      return {
        nextState: state,
        response: { type: 'run-error', payload: { requestId, message: 'drive 함수가 아직 로드되지 않았습니다.' } },
      }
    }
    const sensorWarnings = []
    const proxiedSensor = wrapSensorForNullWarnings(sensor, sensorWarnings)
    try {
      const result = state.driveFn(proxiedSensor)
      return { nextState: state, response: { type: 'run-result', payload: { requestId, result, sensorWarnings } } }
    } catch (err) {
      return {
        nextState: state,
        response: { type: 'run-error', payload: { requestId, message: err.message, sensorWarnings } },
      }
    }
  }

  return { nextState: state, response: { type: 'unknown-message', payload: {} } }
}

export function createInitialWorkerState() {
  return { driveFn: null }
}

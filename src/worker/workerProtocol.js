import { extractDriveFunction } from './driveCode.js'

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
    try {
      const result = state.driveFn(sensor)
      return { nextState: state, response: { type: 'run-result', payload: { requestId, result } } }
    } catch (err) {
      return {
        nextState: state,
        response: { type: 'run-error', payload: { requestId, message: err.message } },
      }
    }
  }

  return { nextState: state, response: { type: 'unknown-message', payload: {} } }
}

export function createInitialWorkerState() {
  return { driveFn: null }
}

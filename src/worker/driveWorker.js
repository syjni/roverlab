/**
 * 실제 Web Worker 진입점. 로직은 workerProtocol.js의 순수 리듀서에 위임하고,
 * 여기서는 self.onmessage/postMessage 연결만 담당한다 (4일차).
 */
import { handleWorkerMessage, createInitialWorkerState } from './workerProtocol.js'

let state = createInitialWorkerState()

self.onmessage = (event) => {
  const { response, nextState } = handleWorkerMessage(state, event.data)
  state = nextState
  self.postMessage(response)
}

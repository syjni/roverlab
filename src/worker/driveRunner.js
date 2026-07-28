const DEFAULT_RUN_TIMEOUT_MS = 100

function defaultWorkerFactory() {
  return new Worker(new URL('./driveWorker.js', import.meta.url), { type: 'module' })
}

/**
 * 메인 스레드에서 drive(sensor) 실행용 Worker를 관리한다.
 *
 * 리스크 대응: "사용자 코드 무한루프 → Web Worker, timeout, 실행 횟수 제한".
 * - drive(sensor) 자체가 무한루프여도 그 실행은 Worker 안에서 일어나므로 메인 스레드(렌더링)는 멈추지 않는다.
 * - 다만 무한루프에 빠진 Worker는 응답을 절대 보내지 않으므로, run()에 타임아웃을 걸고
 *   시간 내에 응답이 없으면 해당 Worker를 통째로 terminate() 한 뒤 다음 실행을 위해 새로 띄운다.
 *
 * workerFactory를 주입받을 수 있게 해서, 실제 브라우저 Worker 없이도(Node 테스트에서 가짜 Worker로)
 * 타임아웃/에러 시나리오를 검증할 수 있다.
 */
export class DriveRunner {
  /**
   * @param {{workerFactory?: Function, runTimeoutMs?: number,
   *   onSensorWarning?: (sensorNames: string[]) => void}} options
   *   onSensorWarning(F4, 4-12): workerProtocol.js가 이번 run() 호출에서 감지한 "null(꺼진)
   *   센서 접근" 목록을 그대로 넘겨준다. 이 클래스는 그 목록을 전달만 할 뿐 아무 판단도 하지
   *   않는다 - "같은 센서는 주행 1회당 1번만 경고한다"는 정책은 이 콜백을 붙이는 쪽
   *   (SimulationEngine)이 담당한다(매 run()마다 이 클래스 자신은 상태를 들고 있지 않으므로
   *   여기서 dedup하면 "주행"의 경계를 이 클래스가 알아야 하는데, 그건 이 클래스의 책임이
   *   아니다 - Worker 통신만 담당한다).
   */
  constructor({ workerFactory = defaultWorkerFactory, runTimeoutMs = DEFAULT_RUN_TIMEOUT_MS, onSensorWarning = null } = {}) {
    this.workerFactory = workerFactory
    this.runTimeoutMs = runTimeoutMs
    this.onSensorWarning = onSensorWarning
    this.worker = null
    this.ready = false
    this.requestId = 0
    this.pending = new Map()
    this._loadResolve = null
    this._loadReject = null
  }

  _spawnWorker() {
    this.worker = this.workerFactory()
    this.worker.onmessage = (event) => this._handleMessage(event.data)
    this.worker.onerror = (event) => this._handleFatalError(event?.message || '워커에서 알 수 없는 오류가 발생했습니다.')
  }

  _handleFatalError(message) {
    this.ready = false
    if (this._loadReject) {
      this._loadReject(new Error(message))
      this._loadResolve = null
      this._loadReject = null
    }
    for (const entry of this.pending.values()) {
      clearTimeout(entry.timeoutHandle)
      entry.reject(new Error(message))
    }
    this.pending.clear()
  }

  _handleMessage(data) {
    const { type, payload } = data

    if (type === 'load-success') {
      this.ready = true
      this._loadResolve?.()
      this._loadResolve = null
      this._loadReject = null
      return
    }

    if (type === 'load-error') {
      this.ready = false
      this._loadReject?.(new Error(payload.message))
      this._loadResolve = null
      this._loadReject = null
      return
    }

    if (type === 'run-result' || type === 'run-error') {
      const entry = this.pending.get(payload.requestId)
      if (!entry) return // 이미 타임아웃 처리된 요청 - 무시
      clearTimeout(entry.timeoutHandle)
      this.pending.delete(payload.requestId)
      // F4(4-12): 에러로 끝난 호출에서도(코드가 던지기 전까지는 null 센서에 접근했을 수 있으므로)
      // 경고는 그대로 전달한다 - run()의 resolve/reject 여부와 별개 관심사다.
      if (payload.sensorWarnings?.length) this.onSensorWarning?.(payload.sensorWarnings)
      if (type === 'run-result') entry.resolve(payload.result)
      else entry.reject(new Error(payload.message))
    }
  }

  /** 사용자 코드를 (재)로드한다. 기존 Worker는 버리고 새로 띄운다. */
  loadCode(code) {
    this._terminate()
    this.ready = false

    // 브라우저가 Web Worker를 지원하지 않거나(구형 환경) CSP 등으로 생성 자체가
    // 실패하는 경우를 대비해, 동기적으로 던지는 에러도 reject로 바꿔서 호출부가
    // 항상 .catch()로 일관되게 처리할 수 있게 한다 (7일차: 오류 처리 보강).
    try {
      this._spawnWorker()
    } catch (err) {
      return Promise.reject(new Error(`Web Worker를 생성할 수 없습니다: ${err.message}`))
    }

    return new Promise((resolve, reject) => {
      this._loadResolve = resolve
      this._loadReject = reject
      try {
        this.worker.postMessage({ type: 'load-code', payload: { code } })
      } catch (err) {
        reject(new Error(`코드 전송 중 오류가 발생했습니다: ${err.message}`))
      }
    })
  }

  /** 센서 값을 넘겨 drive(sensor)를 실행하고 결과를 받는다. 타임아웃 시 Worker를 종료한다. */
  run(sensor) {
    if (!this.worker || !this.ready) {
      return Promise.reject(new Error('drive 코드가 아직 로드되지 않았습니다.'))
    }

    const requestId = ++this.requestId

    return new Promise((resolve, reject) => {
      const timeoutHandle = setTimeout(() => {
        this.pending.delete(requestId)
        this._terminate() // 무한루프로 의심되는 Worker는 재사용하지 않고 폐기
        reject(new Error(`drive(sensor) 실행이 ${this.runTimeoutMs}ms 안에 끝나지 않았습니다 (무한 루프 의심).`))
      }, this.runTimeoutMs)

      this.pending.set(requestId, { resolve, reject, timeoutHandle })
      try {
        this.worker.postMessage({ type: 'run', payload: { sensor, requestId } })
      } catch (err) {
        clearTimeout(timeoutHandle)
        this.pending.delete(requestId)
        reject(new Error(`drive(sensor) 호출 중 오류가 발생했습니다: ${err.message}`))
      }
    })
  }

  _terminate() {
    if (this.worker) {
      this.worker.terminate()
      this.worker = null
    }
    this.ready = false
    // 죽은 Worker는 남아있는 요청에 절대 응답하지 않으므로, 걸려있는 타이머를 정리하고
    // 대기 중인 요청은 즉시 reject해서 타이머 누수와 영영 안 풀리는 Promise를 막는다.
    // (run()의 타임아웃 핸들러는 자신의 요청을 먼저 pending에서 지운 뒤 _terminate를 부르므로 이중 reject되지 않는다.)
    for (const entry of this.pending.values()) {
      clearTimeout(entry.timeoutHandle)
      entry.reject(new Error('drive 실행이 중단되었습니다 (워커 종료).'))
    }
    this.pending.clear()
  }

  dispose() {
    this._terminate()
  }
}

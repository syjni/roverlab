import test from 'node:test'
import assert from 'node:assert/strict'

import { extractDriveFunction } from '../src/worker/driveCode.js'
import { validateDriveResult } from '../src/car/driveContract.js'
import { handleWorkerMessage, createInitialWorkerState } from '../src/worker/workerProtocol.js'
import { DriveRunner } from '../src/worker/driveRunner.js'

test('extractDriveFunction: 정상 코드에서 drive 함수를 추출한다', () => {
  const fn = extractDriveFunction('function drive(sensor) { return { forward: true }; }')
  assert.equal(typeof fn, 'function')
  assert.equal(fn({ front: 100 }).forward, true)
})

test('extractDriveFunction: drive가 없으면 null', () => {
  assert.equal(extractDriveFunction('function notDrive() {}'), null)
})

test('extractDriveFunction: 문법 오류 코드는 예외를 던진다', () => {
  assert.throws(() => extractDriveFunction('function drive( { }'))
})

test('validateDriveResult: 부분 반환값은 나머지가 false/steer 0으로 채워진다', () => {
  const result = validateDriveResult({ forward: true })
  assert.deepEqual(result, { forward: true, backward: false, left: false, right: false, steer: 0 })
})

test('validateDriveResult: 잘못된 형태는 예외를 던진다', () => {
  assert.throws(() => validateDriveResult(null))
  assert.throws(() => validateDriveResult('forward'))
  assert.throws(() => validateDriveResult({ forward: 'yes' }))
})

test('validateDriveResult: steer(8일차)는 -1~1로 클램프되고 미제공 시 0이다', () => {
  assert.equal(validateDriveResult({ forward: true }).steer, 0)
  assert.equal(validateDriveResult({ forward: true, steer: 0.4 }).steer, 0.4)
  assert.equal(validateDriveResult({ forward: true, steer: 5 }).steer, 1)
  assert.equal(validateDriveResult({ forward: true, steer: -5 }).steer, -1)
})

test('validateDriveResult: steer가 숫자가 아니면 예외를 던진다', () => {
  assert.throws(() => validateDriveResult({ steer: 'left' }))
  assert.throws(() => validateDriveResult({ steer: NaN }))
})

test('validateDriveResult(8일차 개선 #2): leftWheel/rightWheel을 주지 않으면 결과에 아예 포함되지 않는다', () => {
  const result = validateDriveResult({ forward: true })
  assert.ok(!('leftWheel' in result))
  assert.ok(!('rightWheel' in result))
})

test('validateDriveResult(8일차 개선 #2): leftWheel/rightWheel은 -1~1로 클램프된다', () => {
  const result = validateDriveResult({ leftWheel: -5, rightWheel: 5 })
  assert.equal(result.leftWheel, -1)
  assert.equal(result.rightWheel, 1)
})

test('validateDriveResult(8일차 개선 #2): leftWheel/rightWheel이 숫자가 아니면 예외를 던진다', () => {
  assert.throws(() => validateDriveResult({ leftWheel: 'fast' }))
})

test('workerProtocol: load-code 성공 -> run 성공 흐름', () => {
  let state = createInitialWorkerState()
  let out = handleWorkerMessage(state, {
    type: 'load-code',
    payload: { code: 'function drive(s){return {forward:true};}' },
  })
  assert.equal(out.response.type, 'load-success')
  state = out.nextState

  out = handleWorkerMessage(state, { type: 'run', payload: { sensor: { front: 10 }, requestId: 1 } })
  assert.equal(out.response.type, 'run-result')
  assert.equal(out.response.payload.result.forward, true)
})

test('workerProtocol: drive 내부에서 던진 에러는 run-error로 전달된다', () => {
  let state = createInitialWorkerState()
  let out = handleWorkerMessage(state, {
    type: 'load-code',
    payload: { code: 'function drive(s){ throw new Error("boom"); }' },
  })
  state = out.nextState
  out = handleWorkerMessage(state, { type: 'run', payload: { sensor: {}, requestId: 2 } })
  assert.equal(out.response.type, 'run-error')
  assert.equal(out.response.payload.message, 'boom')
})

test('workerProtocol: 로드 전에 run하면 run-error', () => {
  const state = createInitialWorkerState()
  const out = handleWorkerMessage(state, { type: 'run', payload: { sensor: {}, requestId: 3 } })
  assert.equal(out.response.type, 'run-error')
})

// 실제 브라우저 Worker 없이 DriveRunner의 타임아웃/무한루프 방어를 검증하기 위한 가짜 Worker.
// postMessage가 workerProtocol의 진짜 리듀서를 그대로 사용하므로, "로직"은 실제와 동일하게 검증된다.
class FakeWorker {
  constructor(mode = 'normal') {
    this.mode = mode // 'normal' | 'hang'
    this.state = createInitialWorkerState()
    this.onmessage = null
    this.onerror = null
    this.terminated = false
  }
  postMessage(data) {
    if (this.terminated) return
    if (data.type === 'run' && this.mode === 'hang') return // 무한루프 흉내: 응답 안 함
    setTimeout(() => {
      if (this.terminated) return
      const { response, nextState } = handleWorkerMessage(this.state, data)
      this.state = nextState
      this.onmessage?.({ data: response })
    }, 0)
  }
  terminate() {
    this.terminated = true
  }
}

test('DriveRunner: 정상 로드 후 실행 결과를 받는다', async () => {
  const runner = new DriveRunner({ workerFactory: () => new FakeWorker('normal'), runTimeoutMs: 50 })
  await runner.loadCode('function drive(s){ return { forward: true, left: s.front < 30 }; }')
  const result = await runner.run({ front: 10, left: 100, right: 100 })
  assert.equal(result.forward, true)
  assert.equal(result.left, true)
  runner.dispose()
})

test('DriveRunner: 로드 전 run()은 reject 된다', async () => {
  const runner = new DriveRunner({ workerFactory: () => new FakeWorker('normal'), runTimeoutMs: 50 })
  await assert.rejects(() => runner.run({ front: 1, left: 1, right: 1 }))
  runner.dispose()
})

test('DriveRunner: 무한루프(hang) 상황은 타임아웃으로 reject되고 워커가 종료된다', async () => {
  const runner = new DriveRunner({ workerFactory: () => new FakeWorker('hang'), runTimeoutMs: 50 })
  await runner.loadCode('function drive(s){ return {}; }')
  const workerBefore = runner.worker
  const start = Date.now()
  await assert.rejects(() => runner.run({ front: 1, left: 1, right: 1 }))
  const elapsed = Date.now() - start
  assert.ok(elapsed >= 45, `타임아웃 근처에서 reject: got ${elapsed}ms`)
  assert.equal(workerBefore.terminated, true)
  assert.equal(runner.worker, null)
  runner.dispose()
})

test('DriveRunner: 타임아웃 이후에도 재로드하면 정상 동작으로 복구된다', async () => {
  const runner = new DriveRunner({ workerFactory: () => new FakeWorker('hang'), runTimeoutMs: 30 })
  await runner.loadCode('function drive(){ return {}; }')
  await assert.rejects(() => runner.run({}))

  runner.workerFactory = () => new FakeWorker('normal')
  await runner.loadCode('function drive(s){ return { forward: true }; }')
  const result = await runner.run({ front: 100 })
  assert.equal(result.forward, true)
  runner.dispose()
})

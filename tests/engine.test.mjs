import test from 'node:test'
import assert from 'node:assert/strict'

import { SimulationEngine } from '../src/engine/SimulationEngine.js'
import { RUN_MODE, RUN_STATUS } from '../src/game/RunManager.js'
import { DriveRunner } from '../src/worker/driveRunner.js'
import { createInitialWorkerState, handleWorkerMessage } from '../src/worker/workerProtocol.js'
import { generateDfsMaze } from '../src/maze/generateMaze.js'
import { createPresetMaze } from '../src/maze/presetMazes.js'

/**
 * Phase 1 리팩터링(main.js -> SimulationEngine 분리) 검증용 테스트.
 * main.js 안에 있을 때는 DOM 없이 테스트할 수 없었던 로직(자동주행 dt 누적, 이지/하드 분기,
 * 리셋 시 모드 복귀 등)을 여기서 직접 tick()을 호출해 검증한다.
 */

const NO_KEYS = { forward: false, backward: false, left: false, right: false }
const FORWARD = { forward: true, backward: false, left: false, right: false }

// tests/drive-pipeline.test.mjs와 동일한 가짜 Worker - 실제 브라우저 Worker 없이
// DriveRunner/자동주행 파이프라인을 검증하기 위한 것. postMessage가 workerProtocol의 진짜
// 리듀서를 그대로 쓰므로 "로직"은 실제와 동일하게 검증된다.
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
    if (data.type === 'run' && this.mode === 'hang') return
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

class DeferredDriveRunner {
  constructor() {
    this.calls = []
    this.pending = []
    this.ready = true
  }
  loadCode() {
    return Promise.resolve()
  }
  run(sensor) {
    this.calls.push(sensor)
    return new Promise((resolve, reject) => this.pending.push({ resolve, reject }))
  }
  resolveNext(result) {
    this.pending.shift()?.resolve(result)
  }
  rejectNext(error) {
    this.pending.shift()?.reject(error)
  }
}
test('SimulationEngine: 재개 후 도착한 이전 Worker 응답도 적용되지 않는다', async () => {
  const driveRunner = new DeferredDriveRunner()
  const engine = new SimulationEngine({
    maze: generateDfsMaze({ rows: 1, cols: 6, cellSize: 60, seed: 1 }),
    driveRunner,
  })
  engine.setAutopilotEnabled(true)
  engine.startRun(0)
  engine.tick(16, 1 / 60, NO_KEYS)
  engine.pauseRun(16)
  engine.resumeRun(5_000)
  engine.tick(5_016, 1 / 60, NO_KEYS)
  assert.equal(driveRunner.calls.length, 2)

  driveRunner.resolveNext({ forward: true })
  await Promise.resolve()

  assert.deepEqual(engine.autoInput, { forward: false, backward: false, left: false, right: false, steer: 0 })
})
test('SimulationEngine: 늦은 Worker 응답은 일시정지 후 적용되지 않는다', async () => {
  const driveRunner = new DeferredDriveRunner()
  const engine = new SimulationEngine({
    maze: generateDfsMaze({ rows: 1, cols: 6, cellSize: 60, seed: 1 }),
    driveRunner,
  })
  engine.setAutopilotEnabled(true)
  engine.startRun(0)
  engine.tick(16, 1 / 60, NO_KEYS)
  assert.equal(driveRunner.calls.length, 1)

  engine.pauseRun(16)
  driveRunner.resolveNext({ forward: true })
  await Promise.resolve()

  assert.deepEqual(engine.autoInput, { forward: false, backward: false, left: false, right: false, steer: 0 })
  assert.equal(engine.runManager.status, RUN_STATUS.PAUSED)
})

test('SimulationEngine: 일시정지 중에는 새 Worker 요청이 생기지 않는다', () => {
  const driveRunner = new DeferredDriveRunner()
  const engine = new SimulationEngine({
    maze: generateDfsMaze({ rows: 1, cols: 6, cellSize: 60, seed: 1 }),
    driveRunner,
  })
  engine.setAutopilotEnabled(true)
  engine.startRun(0)
  engine.tick(16, 1 / 60, NO_KEYS)
  engine.pauseRun(16)

  for (let i = 1; i <= 10; i++) engine.tick(16 + i * 100, 1 / 60, NO_KEYS)

  assert.equal(driveRunner.calls.length, 1)
})

test('SimulationEngine: 재개 후 현재 센서로 새 Worker 요청을 보낸다', () => {
  const driveRunner = new DeferredDriveRunner()
  const engine = new SimulationEngine({
    maze: generateDfsMaze({ rows: 1, cols: 6, cellSize: 60, seed: 1 }),
    driveRunner,
  })
  engine.setAutopilotEnabled(true)
  engine.startRun(0)
  engine.tick(16, 1 / 60, NO_KEYS)
  const firstSensors = driveRunner.calls[0]
  engine.pauseRun(16)
  engine.resumeRun(5_000)
  engine.tick(5_016, 1 / 60, NO_KEYS)

  assert.equal(driveRunner.calls.length, 2)
  assert.notEqual(driveRunner.calls[1], firstSensors)
  assert.equal(typeof driveRunner.calls[1].front, 'number')
})

test('SimulationEngine: 자동주행 활성 상태와 불러온 코드는 pause/resume 사이에 유지된다', async () => {
  const driveRunner = new DeferredDriveRunner()
  const engine = new SimulationEngine({
    maze: generateDfsMaze({ rows: 1, cols: 6, cellSize: 60, seed: 1 }),
    driveRunner,
  })
  await engine.loadDriveCode('function drive(sensor) { return { forward: true }; }')
  engine.setAutopilotEnabled(true)
  engine.startRun(0)
  engine.pauseRun(0)
  engine.tick(1_000, 1 / 60, NO_KEYS)
  engine.resumeRun(1_000)

  assert.equal(engine.autopilotEnabled, true)
  assert.equal(driveRunner.ready, true)
})
test('SimulationEngine: 일시정지 중에는 여러 tick 후에도 위치·각도·trail이 변하지 않는다', () => {
  const maze = generateDfsMaze({ rows: 1, cols: 6, cellSize: 60, seed: 1 })
  const engine = new SimulationEngine({ maze })
  engine.startRun(0)
  engine.tick(16, 1 / 60, FORWARD)

  const before = { x: engine.car.x, y: engine.car.y, angle: engine.car.angle }
  const trailBefore = engine.trail.map((point) => ({ ...point }))
  assert.equal(engine.pauseRun(16), true)
  assert.equal(engine.car.speed, 0)

  for (let i = 1; i <= 20; i++) engine.tick(16 + i * 100, 1 / 60, FORWARD)

  assert.deepEqual({ x: engine.car.x, y: engine.car.y, angle: engine.car.angle }, before)
  assert.deepEqual(engine.trail, trailBefore)
  assert.equal(engine.runManager.status, RUN_STATUS.PAUSED)
})

test('SimulationEngine: 일시정지 중 수동 키 입력은 차량을 움직이지 않는다', () => {
  const engine = new SimulationEngine({ maze: generateDfsMaze({ rows: 1, cols: 6, cellSize: 60, seed: 1 }) })
  engine.startRun(0)
  engine.pauseRun(0)
  const before = { x: engine.car.x, y: engine.car.y, angle: engine.car.angle }

  engine.tick(1_000, 1 / 60, { forward: true, backward: false, left: true, right: false })

  assert.deepEqual({ x: engine.car.x, y: engine.car.y, angle: engine.car.angle }, before)
  assert.equal(engine.car.speed, 0)
})

test('SimulationEngine: 재개 후 일시정지 직전 위치에서 정상 이동을 이어간다', () => {
  const engine = new SimulationEngine({ maze: generateDfsMaze({ rows: 1, cols: 6, cellSize: 60, seed: 1 }) })
  engine.startRun(0)
  engine.tick(16, 1 / 60, FORWARD)
  const pausedPosition = { x: engine.car.x, y: engine.car.y }
  engine.pauseRun(16)
  engine.tick(5_000, 1 / 60, FORWARD)
  engine.resumeRun(5_000)
  engine.tick(5_016, 1 / 60, FORWARD)

  assert.notDeepEqual({ x: engine.car.x, y: engine.car.y }, pausedPosition)
  assert.equal(engine.runManager.status, RUN_STATUS.RUNNING)
})
test('SimulationEngine: 기본값은 이지 모드이며, 충돌해도 RUNNING을 유지하고 벽은 통과하지 못한다', () => {
  const maze = createPresetMaze()
  const engine = new SimulationEngine({ maze })
  assert.equal(engine.runMode, RUN_MODE.EASY)
  engine.startRun(0)

  // 회전 없이 계속 전진시켜 충돌을 유도한다 (6x6 미로라 직진만으로는 곧 벽에 닿는다).
  let result
  let now = 0
  for (let i = 0; i < 300; i++) {
    now += 16
    result = engine.tick(now, 1 / 60, FORWARD)
    if (result.collided) break
  }

  assert.ok(result.collided, '전진만 계속하면 어딘가에서는 충돌해야 함')
  assert.equal(engine.runManager.status, RUN_STATUS.RUNNING, '이지 모드에서는 충돌해도 RUNNING을 유지해야 함')
  assert.equal(engine.car.speed, 0, '충돌 시 car.stop()이 호출되어 속도가 0이어야 함(벽 통과 방지)')
})

test('SimulationEngine: 하드 모드로 바꾸면 충돌 즉시 CRASHED로 끝난다', () => {
  const maze = createPresetMaze()
  const engine = new SimulationEngine({ maze })
  engine.setRunMode(RUN_MODE.HARD)
  engine.startRun(0)

  let result
  let now = 0
  for (let i = 0; i < 300; i++) {
    now += 16
    result = engine.tick(now, 1 / 60, FORWARD)
    if (result.justEnded) break
  }

  assert.ok(result.justEnded)
  assert.equal(engine.runManager.status, RUN_STATUS.CRASHED)
})

test('SimulationEngine: 벽이 없는 1x6 직선 복도에서는 완주(FINISHED)로 끝난다', () => {
  const maze = generateDfsMaze({ rows: 1, cols: 6, cellSize: 60, seed: 1 })
  const engine = new SimulationEngine({ maze })
  engine.startRun(0)

  let result
  let now = 0
  for (let i = 0; i < 2000; i++) {
    now += 16
    result = engine.tick(now, 1 / 60, FORWARD)
    if (result.justEnded) break
  }

  assert.ok(result.justEnded, '2000틱 안에 결론이 나야 함')
  assert.equal(engine.runManager.status, RUN_STATUS.FINISHED)
})

test('SimulationEngine: 도착 순간 차량·자동주행·타이머가 함께 멈추고 완료 메시지를 유지한다', () => {
  const maze = generateDfsMaze({ rows: 1, cols: 2, cellSize: 100, seed: 1 })
  const engine = new SimulationEngine({ maze })
  const statusMessages = []
  engine.onStatusMessage = (message) => statusMessages.push(message)
  engine.startRun(100)

  // 차체가 열린 통로를 지나 도착 셀에 절반 들어온 상태를 직접 만든다.
  engine.car.x = 100
  engine.car.y = 50
  engine.car.angle = 0
  engine.car.speed = 40
  engine.autopilotEnabled = true
  engine.awaitingDriveResult = true

  const ended = engine.tick(116, 0, NO_KEYS)

  assert.equal(ended.justEnded, true)
  assert.equal(engine.runManager.status, RUN_STATUS.FINISHED)
  assert.equal(engine.runManager.elapsedMs, 16)
  assert.equal(engine.car.speed, 0)
  assert.equal(engine.autopilotEnabled, false)
  assert.match(statusMessages.at(-1), /^주행 완료!/)

  const finishedX = engine.car.x
  const finishedY = engine.car.y
  engine.tick(1_000, 1 / 60, FORWARD)

  assert.equal(engine.car.x, finishedX)
  assert.equal(engine.car.y, finishedY)
  assert.equal(engine.runManager.elapsedMs, 16, '완주 뒤 타이머 값은 고정되어야 한다')
})

test('SimulationEngine: resetRun()은 주행 상태를 초기화하고 모드를 이지로 되돌린다', () => {
  const maze = createPresetMaze()
  const engine = new SimulationEngine({ maze })
  engine.setRunMode(RUN_MODE.HARD)
  engine.startRun(0)
  engine.tick(16, 1 / 60, FORWARD)

  engine.resetRun()

  assert.equal(engine.runMode, RUN_MODE.EASY)
  assert.equal(engine.runManager.status, RUN_STATUS.IDLE)
  assert.equal(engine.car.x, (maze.start.col + 0.5) * maze.cellSize)
  assert.equal(engine.car.y, (maze.start.row + 0.5) * maze.cellSize)
})

test('SimulationEngine: autopilotEnabled 여부에 따라 자동/수동 입력이 올바르게 전환된다', () => {
  const maze = generateDfsMaze({ rows: 1, cols: 6, cellSize: 60, seed: 1 })
  const engine = new SimulationEngine({ maze })
  engine.startRun(0) // 자동주행은 "주행 시작" 이후에만 실제로 차를 움직인다.

  // 자동주행 중이라고 가정하고 강제로 forward 입력을 주입한다(실제로는 drive(sensor) 결과가 여기 들어간다).
  engine.autopilotEnabled = true
  engine.autoInput = { forward: true, backward: false, left: false, right: false, steer: 0 }
  engine.tick(16, 1 / 60, NO_KEYS)
  assert.ok(engine.car.speed > 0, '자동주행 중에는 manualKeyboardState와 무관하게 autoInput이 적용되어야 함')

  engine.setAutopilotEnabled(false)
  const speedAfterAuto = engine.car.speed
  engine.tick(32, 1 / 60, NO_KEYS)
  assert.ok(
    engine.car.speed <= speedAfterAuto,
    '자동주행을 끄면 이후 tick은 수동 입력(입력 없음 -> 마찰로 감속)을 따라야 함'
  )
})

test('SimulationEngine: "주행 시작"을 누르기 전에는 자동주행을 켜도 차가 움직이지 않는다 (회귀)', () => {
  const maze = generateDfsMaze({ rows: 1, cols: 6, cellSize: 60, seed: 1 })
  const engine = new SimulationEngine({ maze })
  const startX = engine.car.x
  const startY = engine.car.y

  // "주행 시작"을 누르지 않은 채로 자동주행만 켜고, drive(sensor)가 이미 forward 결정을 낸 것처럼
  // autoInput을 강제로 주입한다 - 판정이 시작되지 않았으므로 이 입력은 무시되어야 한다.
  engine.setAutopilotEnabled(true)
  engine.autoInput = { forward: true, backward: false, left: false, right: false, steer: 0 }

  let now = 0
  for (let i = 0; i < 30; i++) {
    now += 16
    engine.tick(now, 1 / 60, NO_KEYS)
  }

  assert.equal(engine.car.x, startX, '주행 시작 전에는 자동주행이 켜져 있어도 차가 이동하면 안 됨')
  assert.equal(engine.car.y, startY)
  assert.equal(engine.car.speed, 0)

  // "주행 시작"을 누르면 그 즉시 같은 autoInput이 반영되어 움직이기 시작해야 한다.
  engine.startRun(now)
  engine.tick(now + 16, 1 / 60, NO_KEYS)
  assert.ok(engine.car.speed > 0, '주행 시작 이후에는 자동주행 입력이 즉시 반영되어야 함')
})

test('SimulationEngine: 자동주행을 켜고 코드를 로드하면 drive(sensor) 결과가 반영되어 전진한다 (FakeWorker)', async () => {
  const maze = generateDfsMaze({ rows: 1, cols: 6, cellSize: 60, seed: 1 })
  const driveRunner = new DriveRunner({ workerFactory: () => new FakeWorker('normal'), runTimeoutMs: 50 })
  const engine = new SimulationEngine({ maze, driveRunner })

  const statusMessages = []
  engine.onStatusMessage = (message) => statusMessages.push(message)

  await engine.loadDriveCode('function drive(sensor) { return { forward: true }; }')
  engine.setAutopilotEnabled(true)
  engine.startRun(0) // 자동주행은 "주행 시작" 이후에만 실제로 차를 움직인다.

  const startX = engine.car.x
  let now = 0
  for (let i = 0; i < 30; i++) {
    now += 16
    engine.tick(now, 1 / 60, NO_KEYS)
    // Worker 응답은 비동기이므로 실제 이벤트 루프에 양보해야 반영된다.
    await new Promise((resolve) => setTimeout(resolve, 0))
  }

  assert.ok(engine.car.x > startX, '자동주행이 켜지면 drive(sensor)의 forward:true가 반영되어 전진해야 함')
  assert.ok(
    statusMessages.includes('drive(sensor) 로드 완료 - 자동 주행을 켤 수 있어요.'),
    '코드 로드 성공 메시지가 onStatusMessage로 전달되어야 함'
  )
})

test('SimulationEngine: drive(sensor)가 무한루프면 자동주행이 꺼지고 안내 메시지가 온다 (FakeWorker hang)', async () => {
  const maze = createPresetMaze()
  const driveRunner = new DriveRunner({ workerFactory: () => new FakeWorker('hang'), runTimeoutMs: 30 })
  const engine = new SimulationEngine({ maze, driveRunner })

  const statusMessages = []
  engine.onStatusMessage = (message) => statusMessages.push(message)

  await engine.loadDriveCode('function drive(sensor) { return {}; }')
  engine.setAutopilotEnabled(true)
  engine.startRun(0) // 자동주행은 "주행 시작" 이후에만 실제로 drive(sensor) 요청을 보낸다.

  engine.tick(16, 1 / 60, NO_KEYS)
  // 타임아웃(30ms) + 여유를 두고 기다린다.
  await new Promise((resolve) => setTimeout(resolve, 80))

  assert.equal(engine.autopilotEnabled, false, '무한루프로 타임아웃되면 자동주행이 자동으로 꺼져야 함')
  assert.ok(
    statusMessages.some((m) => m.includes('자동 주행을 껐어요')),
    `안내 메시지가 있어야 함: ${JSON.stringify(statusMessages)}`
  )
})

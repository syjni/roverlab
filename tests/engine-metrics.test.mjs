import test from 'node:test'
import assert from 'node:assert/strict'

import { SimulationEngine } from '../src/engine/SimulationEngine.js'
import { RUN_MODE, RUN_STATUS } from '../src/game/RunManager.js'
import { DriveRunner } from '../src/worker/driveRunner.js'
import { createInitialWorkerState, handleWorkerMessage } from '../src/worker/workerProtocol.js'
import { generateDfsMaze } from '../src/maze/generateMaze.js'
import { createPresetMaze } from '../src/maze/presetMazes.js'

/**
 * Phase 2B: RunMetrics를 SimulationEngine에 연결한 통합 테스트.
 * DOM 없이 engine.tick()을 직접 호출해 수동/자동/혼합 주행의 지표 수집을 검증한다.
 * (지표 계산 규칙 자체는 tests/run-metrics.test.mjs에서 순수 단위로 이미 검증됨)
 */

const NO_KEYS = { forward: false, backward: false, left: false, right: false }
const FORWARD = { forward: true, backward: false, left: false, right: false }
const BACKWARD = { forward: false, backward: true, left: false, right: false }
const TURN_RIGHT = { forward: false, backward: false, left: false, right: true }

const STRAIGHT_MAZE = () => generateDfsMaze({ rows: 1, cols: 6, cellSize: 60, seed: 1 })

// tests/engine.test.mjs와 동일한 가짜 Worker (실제 로직 리듀서를 그대로 사용).
class FakeWorker {
  constructor(mode = 'normal') {
    this.mode = mode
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

const flushAsync = () => new Promise((resolve) => setTimeout(resolve, 0))

test('지표: 일시정지 중에는 거리·충돌·회전 지표가 증가하지 않는다', () => {
  const engine = new SimulationEngine({ maze: createPresetMaze() })
  engine.startRun(0)
  let now = 0
  for (let i = 0; i < 20; i++) {
    now += 16
    engine.tick(now, 1 / 60, TURN_RIGHT)
  }
  for (let i = 0; i < 30; i++) {
    now += 16
    engine.tick(now, 1 / 60, FORWARD)
  }

  const before = engine.getRunSnapshot()
  assert.equal(engine.pauseRun(now), true)
  const trailBefore = engine.trail.map((point) => ({ ...point }))
  for (let i = 1; i <= 20; i++) engine.tick(now + i * 100, 1 / 60, FORWARD)
  const after = engine.getRunSnapshot()

  assert.equal(after.distancePx, before.distancePx)
  assert.equal(after.collisions, before.collisions)
  assert.equal(after.turns, before.turns)
  assert.deepEqual(engine.trail, trailBefore)
})
// --- 시작과 초기 상태 ---

test('지표: 엔진 생성 직후 snapshot은 idle/success null/지표 0', () => {
  const engine = new SimulationEngine({ maze: STRAIGHT_MAZE() })
  const s = engine.getRunSnapshot()
  assert.equal(s.status, RUN_STATUS.IDLE)
  assert.equal(s.success, null)
  assert.equal(s.distancePx, 0)
  assert.equal(s.distanceCells, 0)
  assert.equal(s.collisions, 0)
  assert.equal(s.turns, 0)
  assert.equal(s.controlMode, null)
  assert.equal(s.elapsedMs, 0)
})

test('지표: startRun 직후 running/지표 0, mazeSize·runMode 기록', () => {
  const maze = generateDfsMaze({ rows: 3, cols: 7, cellSize: 48, seed: 2 })
  const engine = new SimulationEngine({ maze })
  engine.setRunMode(RUN_MODE.HARD)
  engine.startRun(0)
  const s = engine.getRunSnapshot()
  assert.equal(s.status, RUN_STATUS.RUNNING)
  assert.equal(s.success, null)
  assert.equal(s.distancePx, 0)
  assert.deepEqual(s.mazeSize, { rows: 3, cols: 7 })
  assert.equal(s.runMode, RUN_MODE.HARD)
})

test('지표: startRun 이전의 차량 이동은 거리에 집계되지 않는다', () => {
  const engine = new SimulationEngine({ maze: STRAIGHT_MAZE() })
  // 아직 startRun 안 함 -> runManager IDLE -> tick은 observe하지 않는다.
  let now = 0
  for (let i = 0; i < 30; i++) {
    now += 16
    engine.tick(now, 1 / 60, FORWARD)
  }
  assert.equal(engine.getRunSnapshot().distancePx, 0, 'IDLE 상태의 이동은 제외')
  engine.startRun(now)
  assert.equal(engine.getRunSnapshot().distancePx, 0)
})

// --- 수동주행 ---

test('지표: 수동 전진은 distancePx를 늘리고 controlMode는 manual', () => {
  const engine = new SimulationEngine({ maze: STRAIGHT_MAZE() })
  engine.startRun(0)
  let now = 0
  for (let i = 0; i < 20; i++) {
    now += 16
    const r = engine.tick(now, 1 / 60, FORWARD)
    if (r.justEnded) break
  }
  const s = engine.getRunSnapshot()
  assert.ok(s.distancePx > 0, '전진하면 거리가 누적되어야 함')
  assert.equal(s.controlMode, 'manual')
})

test('지표: 입력 없는 정지 tick은 거리를 늘리지 않는다', () => {
  const engine = new SimulationEngine({ maze: STRAIGHT_MAZE() })
  engine.startRun(0)
  let now = 0
  for (let i = 0; i < 20; i++) {
    now += 16
    engine.tick(now, 1 / 60, NO_KEYS) // 정지 상태 유지
  }
  assert.equal(engine.getRunSnapshot().distancePx, 0)
})

// --- 자동주행 ---

test('지표: 자동 입력이 적용된 tick은 auto, 자동만 사용한 실행은 controlMode auto', async () => {
  const maze = STRAIGHT_MAZE()
  const driveRunner = new DriveRunner({ workerFactory: () => new FakeWorker('normal'), runTimeoutMs: 50 })
  const engine = new SimulationEngine({ maze, driveRunner })
  await engine.loadDriveCode('function drive(sensor) { return { forward: true }; }')
  engine.setAutopilotEnabled(true)
  engine.startRun(0)

  let now = 0
  for (let i = 0; i < 40; i++) {
    now += 16
    const r = engine.tick(now, 1 / 60, NO_KEYS)
    await flushAsync()
    if (r.justEnded) break
  }
  const s = engine.getRunSnapshot()
  assert.equal(s.controlMode, 'auto')
  assert.ok(s.distancePx > 0, '자동 forward가 반영되어 이동해야 함')
})

test('지표: worker 무한루프로 자동주행이 꺼져도 자동으로 움직인 프레임은 auto로 기록된다', async () => {
  const maze = createPresetMaze()
  const driveRunner = new DriveRunner({ workerFactory: () => new FakeWorker('hang'), runTimeoutMs: 30 })
  const engine = new SimulationEngine({ maze, driveRunner })
  await engine.loadDriveCode('function drive(sensor) { return {}; }')
  engine.setAutopilotEnabled(true)
  engine.startRun(0)

  // 자동주행 상태에서 한 프레임 진행 (이 프레임의 입력 소스는 auto)
  engine.tick(16, 1 / 60, NO_KEYS)
  // 무한루프 타임아웃 -> stopAutopilot이 비동기로 autopilotEnabled를 false로 바꾼다.
  await new Promise((resolve) => setTimeout(resolve, 80))

  assert.equal(engine.autopilotEnabled, false, '무한루프 방어로 자동주행이 꺼져야 함(전제)')
  assert.equal(engine.getRunSnapshot().controlMode, 'auto', '자동으로 움직인 프레임이 manual로 오기록되면 안 됨')
})

// --- 혼합 제어 ---

test('지표: 같은 실행에서 수동 tick 후 자동 tick이면 mixed', () => {
  const engine = new SimulationEngine({ maze: STRAIGHT_MAZE() })
  engine.startRun(0)
  engine.tick(16, 1 / 60, FORWARD) // manual
  engine.setAutopilotEnabled(true) // autoInput=NO_INPUT여도 입력 소스는 auto
  engine.tick(32, 1 / 60, NO_KEYS) // auto
  assert.equal(engine.getRunSnapshot().controlMode, 'mixed')
})

test('지표: 자동주행 toggle만 하고 실제 auto tick이 없으면 mixed가 아니다', () => {
  const engine = new SimulationEngine({ maze: STRAIGHT_MAZE() })
  engine.startRun(0)
  engine.tick(16, 1 / 60, FORWARD) // manual
  engine.setAutopilotEnabled(true)
  engine.setAutopilotEnabled(false) // auto 상태에서 tick 없이 도로 끔
  engine.tick(32, 1 / 60, FORWARD) // manual
  assert.equal(engine.getRunSnapshot().controlMode, 'manual')
})

// --- 충돌 ---

function tickUntil(engine, keys, predicate, { maxTicks = 600, startNow = 0, dt = 1 / 60 } = {}) {
  let now = startNow
  let last = null
  for (let i = 0; i < maxTicks; i++) {
    now += 16
    last = engine.tick(now, dt, keys)
    if (predicate(last)) return { now, result: last, hit: true }
  }
  return { now, result: last, hit: false }
}

test('지표(Easy): 벽에 계속 접촉해도 충돌은 1회', () => {
  const engine = new SimulationEngine({ maze: createPresetMaze() }) // 기본 easy
  engine.startRun(0)
  const { hit, now } = tickUntil(engine, FORWARD, (r) => r.collided)
  assert.ok(hit, '전진하면 어딘가에서 충돌해야 함')
  assert.equal(engine.runManager.status, RUN_STATUS.RUNNING, 'easy는 충돌해도 계속 running')
  // 벽에 붙은 채로 계속 전진
  let n = now
  for (let i = 0; i < 60; i++) {
    n += 16
    engine.tick(n, 1 / 60, FORWARD)
  }
  assert.equal(engine.getRunSnapshot().collisions, 1, '연속 접촉은 1회')
})

test('지표(Easy): 벽에서 재무장 거리 이상 확실히 떨어졌다 다시 충돌하면 추가로 센다', () => {
  const engine = new SimulationEngine({ maze: createPresetMaze() })
  engine.startRun(0)
  const first = tickUntil(engine, FORWARD, (r) => r.collided)
  assert.ok(first.hit)
  assert.equal(engine.getRunSnapshot().collisions, 1)

  const contact = { x: engine.car.x, y: engine.car.y }
  const rearm = 0.25 * engine.maze.cellSize
  // 후진으로 재무장 거리 이상 확실히 벗어난다 (서브픽셀 크리프가 아니라 실제 분리)
  let now = first.now
  let backedAway = false
  for (let i = 0; i < 400 && !backedAway; i++) {
    now += 16
    engine.tick(now, 1 / 60, BACKWARD)
    if (Math.hypot(engine.car.x - contact.x, engine.car.y - contact.y) >= rearm) backedAway = true
  }
  assert.ok(backedAway, '후진으로 재무장 거리 이상 떨어져야 함')

  // 다시 전진해 재충돌
  const second = tickUntil(engine, FORWARD, (r) => r.collided, { startNow: now })
  assert.ok(second.hit, '다시 전진하면 재충돌해야 함')
  assert.ok(engine.getRunSnapshot().collisions >= 2, '확실히 떨어졌다 재충돌하면 추가 집계')
})

test('지표(Hard): 종료 충돌은 결과에 1회 포함, 이후 tick에서 지표 불변', () => {
  const engine = new SimulationEngine({ maze: createPresetMaze() })
  engine.setRunMode(RUN_MODE.HARD)
  engine.startRun(0)
  const { hit, now } = tickUntil(engine, FORWARD, (r) => r.justEnded)
  assert.ok(hit)
  const s1 = engine.getRunSnapshot()
  assert.equal(s1.status, RUN_STATUS.CRASHED)
  assert.equal(s1.success, false)
  assert.equal(s1.collisions, 1)

  // 종료 후 추가 tick -> 지표 불변
  let n = now
  for (let i = 0; i < 30; i++) {
    n += 16
    engine.tick(n, 1 / 60, FORWARD)
  }
  const s2 = engine.getRunSnapshot()
  assert.equal(s2.collisions, 1)
  assert.equal(s2.distancePx, s1.distancePx)
  assert.equal(s2.turns, s1.turns)
  assert.equal(s2.elapsedMs, s1.elapsedMs)
})

// --- 종료 ---

test('지표: 목표 도착은 finished/success true, 마지막 종료 tick의 거리도 포함', () => {
  const engine = new SimulationEngine({ maze: STRAIGHT_MAZE() })
  engine.startRun(0)
  let now = 0
  let prevDist = 0
  let justEnded = false
  for (let i = 0; i < 2000; i++) {
    now += 16
    prevDist = engine.getRunSnapshot().distancePx
    const r = engine.tick(now, 1 / 60, FORWARD)
    if (r.justEnded) {
      justEnded = true
      break
    }
  }
  assert.ok(justEnded)
  const s = engine.getRunSnapshot()
  assert.equal(s.status, RUN_STATUS.FINISHED)
  assert.equal(s.success, true)
  assert.ok(s.distancePx > prevDist, '종료를 일으킨 마지막 tick의 이동도 결과에 포함되어야 함')

  // 종료 후 elapsedMs와 지표 고정
  const frozen = engine.getRunSnapshot()
  engine.tick(now + 16, 1 / 60, FORWARD)
  const after = engine.getRunSnapshot()
  assert.equal(after.elapsedMs, frozen.elapsedMs)
  assert.equal(after.distancePx, frozen.distancePx)
})

test('지표: 시간 초과는 timeout/success false', () => {
  const engine = new SimulationEngine({ maze: STRAIGHT_MAZE() }) // easy, 입력 없음
  engine.startRun(0)
  // 목표/충돌 없이 60초 제한을 넘긴다 (차량은 정지 상태)
  const r = engine.tick(61_000, 1 / 60, NO_KEYS)
  assert.ok(r.justEnded)
  const s = engine.getRunSnapshot()
  assert.equal(s.status, RUN_STATUS.TIMEOUT)
  assert.equal(s.success, false)
})

// --- 리셋과 미로 변경 ---

test('지표: resetRun 후 모든 지표 0/idle, 순간이동 제외', () => {
  const engine = new SimulationEngine({ maze: STRAIGHT_MAZE() })
  engine.startRun(0)
  let now = 0
  for (let i = 0; i < 15; i++) {
    now += 16
    engine.tick(now, 1 / 60, FORWARD)
  }
  assert.ok(engine.getRunSnapshot().distancePx > 0)

  engine.resetRun() // 차량이 시작점으로 순간이동
  const s = engine.getRunSnapshot()
  assert.equal(s.status, RUN_STATUS.IDLE)
  assert.equal(s.distancePx, 0)
  assert.equal(s.collisions, 0)
  assert.equal(s.turns, 0)
  assert.equal(s.controlMode, null)
})

test('지표: 미로 변경 후 이전 실행 지표 제거, 새 미로 rows/cols·cellSize 기준으로 시작', () => {
  const engine = new SimulationEngine({ maze: STRAIGHT_MAZE() })
  engine.startRun(0)
  let now = 0
  for (let i = 0; i < 15; i++) {
    now += 16
    engine.tick(now, 1 / 60, FORWARD)
  }

  const newMaze = generateDfsMaze({ rows: 4, cols: 9, cellSize: 40, seed: 5 })
  engine.loadMaze(newMaze)
  const idle = engine.getRunSnapshot()
  assert.equal(idle.status, RUN_STATUS.IDLE)
  assert.equal(idle.distancePx, 0)

  engine.startRun(now)
  const s = engine.getRunSnapshot()
  assert.deepEqual(s.mazeSize, { rows: 4, cols: 9 })
  // 새 cellSize 기준으로 distanceCells가 계산되는지: 이동 후 확인
  let n = now
  for (let i = 0; i < 10; i++) {
    n += 16
    engine.tick(n, 1 / 60, FORWARD)
  }
  const moved = engine.getRunSnapshot()
  if (moved.distancePx > 0) {
    assert.ok(Math.abs(moved.distanceCells - moved.distancePx / 40) < 1e-9, 'distanceCells는 새 미로 cellSize(40) 기준')
  }
})

// --- 회전 ---

test('지표: 엔진 tick을 통한 90° 이상 회전은 turns 1회', () => {
  const engine = new SimulationEngine({ maze: STRAIGHT_MAZE() })
  engine.startRun(0)
  let now = 0
  for (let i = 0; i < 40; i++) {
    // 제자리 우회전(전진 없음) -> 위치 변화 없이 각도만 누적
    now += 16
    engine.tick(now, 1 / 60, TURN_RIGHT)
  }
  assert.equal(engine.getRunSnapshot().turns, 1)
})

test('지표: 회전 후 충분히 직진(정지)하다 다시 회전하면 turns 2회', () => {
  const engine = new SimulationEngine({ maze: STRAIGHT_MAZE() })
  engine.startRun(0)
  let now = 0
  // 1) 우회전 (>45°)
  for (let i = 0; i < 40; i++) {
    now += 16
    engine.tick(now, 1 / 60, TURN_RIGHT)
  }
  assert.equal(engine.getRunSnapshot().turns, 1)
  // 2) 정지(직진 유지) 충분히 -> 에피소드 종료 (dt 50ms * 8 = 400ms > 250ms)
  for (let i = 0; i < 8; i++) {
    now += 50
    engine.tick(now, 0.05, NO_KEYS)
  }
  // 3) 다시 우회전
  for (let i = 0; i < 40; i++) {
    now += 16
    engine.tick(now, 1 / 60, TURN_RIGHT)
  }
  assert.equal(engine.getRunSnapshot().turns, 2)
})

// --- 기존 API 회귀 ---

test('회귀: tick()은 기존 { sensors, collided, wasRunning, justEnded } 형태를 유지한다', () => {
  const engine = new SimulationEngine({ maze: STRAIGHT_MAZE() })
  engine.startRun(0)
  const r = engine.tick(16, 1 / 60, FORWARD)
  assert.deepEqual(Object.keys(r).sort(), ['collided', 'justEnded', 'sensors', 'wasRunning'])
  assert.equal(typeof r.collided, 'boolean')
  assert.equal(typeof r.wasRunning, 'boolean')
  assert.equal(typeof r.justEnded, 'boolean')
  assert.ok(r.sensors && typeof r.sensors === 'object')
})

test('회귀: getRunSnapshot()은 호출자가 수정해도 내부 상태에 영향이 없다', () => {
  const engine = new SimulationEngine({ maze: STRAIGHT_MAZE() })
  engine.startRun(0)
  engine.tick(16, 1 / 60, FORWARD)
  const s = engine.getRunSnapshot()
  s.collisions = 999
  s.mazeSize.rows = 999
  const fresh = engine.getRunSnapshot()
  assert.notEqual(fresh.collisions, 999)
  assert.equal(fresh.mazeSize.rows, 1)
})

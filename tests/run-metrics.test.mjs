import test from 'node:test'
import assert from 'node:assert/strict'

import {
  RunMetrics,
  normalizeAngleDelta,
  TURN_EPISODE_THRESHOLD_RAD,
  TURN_DEADZONE_RAD,
  STRAIGHT_RESET_MS,
  MIN_MOVE_PX,
  COLLISION_REARM_CELL_FRACTION,
} from '../src/game/RunMetrics.js'

/**
 * Phase 2A: 순수(DOM 독립) 지표 모델 RunMetrics 단위 테스트.
 * 엔진/UI 연결은 Phase 2B/2C에서 다루므로 여기서는 모델 API만 직접 호출해 검증한다.
 */

const DEG = Math.PI / 180
const rad = (deg) => deg * DEG

const START = { position: { x: 100, y: 100 }, angle: 0, cellSize: 50, mazeSize: { rows: 12, cols: 12 } }

/** 실행을 시작하고 주어진 위치/각도/충돌/모드로 한 프레임 관측하는 헬퍼. */
function observeAt(metrics, { x = 100, y = 100, angle = 0, collided = false, controlMode, status, dtMs = 16 } = {}) {
  metrics.observe({ position: { x, y }, angle, collided, controlMode, status, dtMs })
}

// --- 각도 정규화 헬퍼 ---

test('normalizeAngleDelta: 0/360 경계를 최단 회전으로 정규화한다', () => {
  assert.ok(Math.abs(normalizeAngleDelta(rad(1) - rad(359)) - rad(2)) < 1e-9, '359°→1°는 +2°')
  assert.ok(Math.abs(normalizeAngleDelta(rad(359) - rad(1)) - rad(-2)) < 1e-9, '1°→359°는 -2°')
  assert.ok(Math.abs(normalizeAngleDelta(rad(10) - rad(5)) - rad(5)) < 1e-9, '일반 차이는 그대로')
})

// --- 충돌 횟수 ---

test('충돌: 벽에 계속 접촉한 여러 프레임은 1회로만 센다 (상승 엣지)', () => {
  const m = new RunMetrics()
  m.start(START)
  observeAt(m, { collided: true })
  observeAt(m, { collided: true })
  observeAt(m, { collided: true })
  assert.equal(m.getSnapshot().collisions, 1)
})

test('충돌: 재무장 거리 이상 벗어났다가 다시 충돌하면 추가로 센다', () => {
  const m = new RunMetrics()
  m.start(START) // cellSize 50 -> 재무장 거리 12.5px
  observeAt(m, { x: 100, collided: true }) // 1  (충돌 지점 (100,100))
  observeAt(m, { x: 80, collided: false }) // 20px 벗어남 -> 재무장
  observeAt(m, { x: 100, collided: true }) // 2
  assert.equal(m.getSnapshot().collisions, 2)
})

test('충돌: 재무장 거리 미만의 미세 크리프 재충돌은 1회로 유지된다', () => {
  const m = new RunMetrics()
  m.start(START) // 재무장 거리 12.5px
  observeAt(m, { x: 100, collided: true }) // 1
  // 벽에 붙어 서브픽셀 수준으로 오가며 반복 재충돌 (1px 이내)
  for (let i = 0; i < 12; i++) {
    observeAt(m, { x: 100.5, collided: false })
    observeAt(m, { x: 100, collided: true })
  }
  assert.equal(m.getSnapshot().collisions, 1)
})

test('충돌: 실행 전(active 아님) 충돌 상태는 집계하지 않는다', () => {
  const m = new RunMetrics()
  observeAt(m, { collided: true }) // start 이전 -> 무시
  observeAt(m, { collided: true })
  assert.equal(m.getSnapshot().collisions, 0)
  m.start(START)
  observeAt(m, { collided: true }) // 실행 후 첫 상승 엣지
  assert.equal(m.getSnapshot().collisions, 1)
})

test('충돌: reset 후 0으로 초기화된다', () => {
  const m = new RunMetrics()
  m.start(START)
  observeAt(m, { collided: true })
  assert.equal(m.getSnapshot().collisions, 1)
  m.reset()
  assert.equal(m.getSnapshot().collisions, 0)
})

// --- 이동 거리 ---

test('거리: 같은 위치의 정지 프레임은 0', () => {
  const m = new RunMetrics()
  m.start(START)
  observeAt(m, { x: 100, y: 100 })
  observeAt(m, { x: 100, y: 100 })
  assert.equal(m.getSnapshot().distancePx, 0)
})

test('거리: 직선 이동을 누적한다', () => {
  const m = new RunMetrics()
  m.start(START)
  observeAt(m, { x: 110, y: 100 })
  observeAt(m, { x: 120, y: 100 })
  observeAt(m, { x: 130, y: 100 })
  assert.ok(Math.abs(m.getSnapshot().distancePx - 30) < 1e-9)
})

test('거리: 대각선 이동을 누적한다 (3-4-5)', () => {
  const m = new RunMetrics()
  m.start({ ...START, position: { x: 0, y: 0 } })
  observeAt(m, { x: 3, y: 4 }) // +5
  observeAt(m, { x: 6, y: 8 }) // +5
  assert.ok(Math.abs(m.getSnapshot().distancePx - 10) < 1e-9)
})

test('거리: reset/새 start에 의한 순간이동은 제외한다', () => {
  const m = new RunMetrics()
  m.start({ ...START, position: { x: 0, y: 0 } })
  observeAt(m, { x: 10, y: 0 }) // +10
  m.start({ ...START, position: { x: 1000, y: 1000 } }) // 텔레포트 + 재시작
  observeAt(m, { x: 1010, y: 1000 }) // +10 (텔레포트 1000은 제외)
  assert.ok(Math.abs(m.getSnapshot().distancePx - 10) < 1e-9)
})

test('거리: 임계값 미만의 좌표 노이즈는 누적하지 않는다', () => {
  const m = new RunMetrics()
  m.start({ ...START, position: { x: 100, y: 100 } })
  const noise = MIN_MOVE_PX / 2
  for (let i = 0; i < 20; i++) {
    observeAt(m, { x: 100 + (i % 2 === 0 ? noise : -noise), y: 100 })
  }
  assert.equal(m.getSnapshot().distancePx, 0)
})

test('거리: distancePx와 distanceCells(시작 cellSize 기준)를 함께 제공한다', () => {
  const m = new RunMetrics()
  m.start({ ...START, position: { x: 0, y: 0 }, cellSize: 50 })
  observeAt(m, { x: 100, y: 0 })
  const snap = m.getSnapshot()
  assert.ok(Math.abs(snap.distancePx - 100) < 1e-9)
  assert.ok(Math.abs(snap.distanceCells - 2) < 1e-9) // 100px / 50px = 2셀
})

// --- 회전 횟수 ---

test('회전: 임계값 미만의 흔들림은 0회', () => {
  const m = new RunMetrics()
  m.start(START)
  // deadzone(0.5°)보다 작은 진폭으로 좌우로만 흔든다 (프레임당 |dθ| = 0.3°)
  const wobble = rad(0.3)
  let a = 0
  for (let i = 0; i < 30; i++) {
    a += i % 2 === 0 ? wobble : -wobble
    observeAt(m, { angle: a })
  }
  assert.equal(m.getSnapshot().turns, 0)
})

test('회전: 한 방향으로 연속 45° 이상 돌면 1회', () => {
  const m = new RunMetrics()
  m.start(START)
  let a = 0
  for (let i = 0; i < 10; i++) {
    a += rad(5) // 프레임당 5° (deadzone 초과)
    observeAt(m, { angle: a })
  }
  assert.equal(m.getSnapshot().turns, 1)
})

test('회전: 한 에피소드에서 180°를 돌아도 1회', () => {
  const m = new RunMetrics()
  m.start(START)
  let a = 0
  for (let i = 0; i < 36; i++) {
    a += rad(5) // 총 180°
    observeAt(m, { angle: a })
  }
  assert.equal(m.getSnapshot().turns, 1)
})

test('회전: 회전 후 충분히 직진하면 다음 회전은 새 에피소드로 추가된다', () => {
  const m = new RunMetrics()
  m.start(START)
  let a = 0
  // 1) 90° 회전
  for (let i = 0; i < 18; i++) {
    a += rad(5)
    observeAt(m, { angle: a })
  }
  assert.equal(m.getSnapshot().turns, 1)
  // 2) 직진 유지 (STRAIGHT_RESET_MS 초과) -> 에피소드 종료
  const straightFrames = Math.ceil(STRAIGHT_RESET_MS / 100) + 1
  for (let i = 0; i < straightFrames; i++) {
    observeAt(m, { angle: a, dtMs: 100 })
  }
  // 3) 다시 90° 회전
  for (let i = 0; i < 18; i++) {
    a += rad(5)
    observeAt(m, { angle: a })
  }
  assert.equal(m.getSnapshot().turns, 2)
})

test('회전: 좌회전 후 방향이 반전된 우회전은 별도로 센다', () => {
  const m = new RunMetrics()
  m.start(START)
  let a = 0
  // 좌(양의 방향) 90°
  for (let i = 0; i < 18; i++) {
    a += rad(5)
    observeAt(m, { angle: a })
  }
  assert.equal(m.getSnapshot().turns, 1)
  // 방향 반전: 우(음의 방향) 90° -- 사이에 직진 없이 바로 반전
  for (let i = 0; i < 18; i++) {
    a -= rad(5)
    observeAt(m, { angle: a })
  }
  assert.equal(m.getSnapshot().turns, 2)
})

test('회전: 0°/360° 경계를 넘는 연속 회전도 하나의 에피소드로 1회', () => {
  const m = new RunMetrics()
  m.start({ ...START, angle: rad(350) })
  let deg = 350
  for (let i = 0; i < 10; i++) {
    deg = (deg + 5) % 360 // 350 -> 355 -> 0 -> 5 ... 경계 통과
    observeAt(m, { angle: rad(deg) })
  }
  assert.equal(m.getSnapshot().turns, 1)
})

// --- 제어 모드 ---

test('제어 모드: manual tick만 관측되면 manual', () => {
  const m = new RunMetrics()
  m.start(START)
  observeAt(m, { x: 110, controlMode: 'manual' })
  observeAt(m, { x: 120, controlMode: 'manual' })
  assert.equal(m.getSnapshot().controlMode, 'manual')
})

test('제어 모드: auto tick만 관측되면 auto', () => {
  const m = new RunMetrics()
  m.start(START)
  observeAt(m, { x: 110, controlMode: 'auto' })
  observeAt(m, { x: 120, controlMode: 'auto' })
  assert.equal(m.getSnapshot().controlMode, 'auto')
})

test('제어 모드: manual과 auto tick이 모두 관측되면 mixed', () => {
  const m = new RunMetrics()
  m.start(START)
  observeAt(m, { x: 110, controlMode: 'manual' })
  observeAt(m, { x: 120, controlMode: 'auto' })
  assert.equal(m.getSnapshot().controlMode, 'mixed')
})

test('제어 모드: 실행 중이 아닌 관측은 모드에 포함하지 않는다', () => {
  const m = new RunMetrics()
  observeAt(m, { controlMode: 'auto' }) // start 이전 -> 무시
  m.start(START)
  observeAt(m, { x: 110, controlMode: 'manual' })
  assert.equal(m.getSnapshot().controlMode, 'manual') // auto는 집계되지 않음
})

test('제어 모드: 아직 아무 tick도 관측되지 않으면 null', () => {
  const m = new RunMetrics()
  assert.equal(m.getSnapshot().controlMode, null)
  m.start(START)
  assert.equal(m.getSnapshot().controlMode, null)
})

// --- 상태와 성공 여부 ---

test('상태: idle/running은 success가 null', () => {
  const m = new RunMetrics()
  let snap = m.getSnapshot()
  assert.equal(snap.status, 'idle')
  assert.equal(snap.success, null)

  m.start(START)
  snap = m.getSnapshot()
  assert.equal(snap.status, 'running')
  assert.equal(snap.success, null)
})

test('상태: finished는 success true', () => {
  const m = new RunMetrics()
  m.start(START)
  m.finish({ status: 'finished', elapsedMs: 12340 })
  const snap = m.getSnapshot()
  assert.equal(snap.status, 'finished')
  assert.equal(snap.success, true)
  assert.equal(snap.elapsedMs, 12340)
})

test('상태: crashed/timeout은 success false', () => {
  for (const status of ['crashed', 'timeout']) {
    const m = new RunMetrics()
    m.start(START)
    m.finish({ status })
    assert.equal(m.getSnapshot().success, false, `${status}는 실패여야 함`)
  }
})

// --- 시간 ---

test('시간: getSnapshot에 넘긴 elapsedMs가 우선 사용된다 (자체 타이머 없음)', () => {
  const m = new RunMetrics()
  m.start(START)
  assert.equal(m.getSnapshot({ elapsedMs: 5000 }).elapsedMs, 5000)
  m.finish({ status: 'finished', elapsedMs: 8000 })
  assert.equal(m.getSnapshot().elapsedMs, 8000) // finish에서 받은 값
  assert.equal(m.getSnapshot({ elapsedMs: 9999 }).elapsedMs, 9999) // 인자가 우선
})

// --- runMode / mazeSize ---

test('mazeSize: 단일 숫자가 아니라 {rows, cols} 객체로 담긴다', () => {
  const m = new RunMetrics()
  m.start({ ...START, mazeSize: { rows: 8, cols: 12 } })
  assert.deepEqual(m.getSnapshot().mazeSize, { rows: 8, cols: 12 })
})

test('runMode: start 또는 finish에서 받아 스냅샷에 담는다', () => {
  const m1 = new RunMetrics()
  m1.start({ ...START, runMode: 'easy' })
  assert.equal(m1.getSnapshot().runMode, 'easy')

  const m2 = new RunMetrics()
  m2.start(START)
  m2.finish({ status: 'finished', runMode: 'hard' })
  assert.equal(m2.getSnapshot().runMode, 'hard')
})

// --- 안정성 ---

test('안정성: 스냅샷은 JSON 직렬화 가능한 plain object다', () => {
  const m = new RunMetrics()
  m.start(START)
  observeAt(m, { x: 150, y: 100 })
  m.finish({ status: 'finished', elapsedMs: 1000 })
  const snap = m.getSnapshot()

  const roundTrip = JSON.parse(JSON.stringify(snap))
  assert.deepEqual(roundTrip, snap)
  for (const key of ['status', 'success', 'elapsedMs', 'distancePx', 'distanceCells', 'collisions', 'turns', 'controlMode', 'runMode', 'mazeSize']) {
    assert.ok(key in snap, `스냅샷에 ${key}가 있어야 함`)
  }
})

test('안정성: 반환된 스냅샷을 밖에서 수정해도 내부 상태는 바뀌지 않는다', () => {
  const m = new RunMetrics()
  m.start(START)
  observeAt(m, { x: 150, y: 100, collided: true })
  const snap = m.getSnapshot()

  snap.collisions = 999
  snap.distancePx = 999
  snap.mazeSize.rows = 999 // 중첩 객체 변형 시도

  const fresh = m.getSnapshot()
  assert.equal(fresh.collisions, 1)
  assert.ok(Math.abs(fresh.distancePx - 50) < 1e-9)
  assert.deepEqual(fresh.mazeSize, { rows: 12, cols: 12 })
})

test('안정성: reset 후 모든 값이 초기화된다', () => {
  const m = new RunMetrics()
  m.start(START)
  observeAt(m, { x: 150, y: 100, collided: true, controlMode: 'manual' })
  m.finish({ status: 'finished', elapsedMs: 1000 })

  m.reset()
  const snap = m.getSnapshot()
  assert.equal(snap.status, 'idle')
  assert.equal(snap.success, null)
  assert.equal(snap.collisions, 0)
  assert.equal(snap.distancePx, 0)
  assert.equal(snap.distanceCells, 0)
  assert.equal(snap.turns, 0)
  assert.equal(snap.controlMode, null)
  assert.equal(snap.runMode, null)
  assert.equal(snap.mazeSize, null)
  assert.equal(snap.elapsedMs, 0)
})

// 상수 노출 확인 (엔진/테스트가 참조할 수 있어야 함)
test('상수: 회전 임계값 45°, deadzone, straight-reset, 최소 이동 임계값이 노출된다', () => {
  assert.ok(Math.abs(TURN_EPISODE_THRESHOLD_RAD - rad(45)) < 1e-9)
  assert.ok(TURN_DEADZONE_RAD > 0 && TURN_DEADZONE_RAD < rad(45))
  assert.ok(STRAIGHT_RESET_MS > 0)
  assert.ok(MIN_MOVE_PX > 0)
  assert.ok(COLLISION_REARM_CELL_FRACTION > 0)
})

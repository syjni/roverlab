import test from 'node:test'
import assert from 'node:assert/strict'

import { RunManager, RUN_STATUS, RUN_MODE, isCarAtGoal } from '../src/game/RunManager.js'
import { Maze } from '../src/maze/Maze.js'
test('RunManager: RUNNING에서 pause/resume하면 PAUSED를 거쳐 RUNNING으로 돌아온다', () => {
  const runManager = new RunManager()
  runManager.start(0)

  assert.equal(runManager.isActive(), true)
  assert.equal(runManager.pause(100), true)
  assert.equal(runManager.status, RUN_STATUS.PAUSED)
  assert.equal(runManager.isRunning(), false)
  assert.equal(runManager.isActive(), true)
  assert.equal(runManager.resume(200), true)
  assert.equal(runManager.status, RUN_STATUS.RUNNING)
  assert.equal(runManager.isActive(), true)
})

test('RunManager: IDLE과 종료 상태에서는 pause/resume 요청을 무시한다', () => {
  const runManager = new RunManager()

  assert.equal(runManager.pause(100), false)
  assert.equal(runManager.resume(200), false)
  assert.equal(runManager.status, RUN_STATUS.IDLE)

  runManager.start(0)
  runManager.update({ now: 100, collided: false, reachedGoal: true })
  assert.equal(runManager.pause(200), false)
  assert.equal(runManager.resume(300), false)
  assert.equal(runManager.status, RUN_STATUS.FINISHED)
  assert.equal(runManager.isActive(), false)
})

test('RunManager: 리셋하면 IDLE로 돌아가고 실행 상태와 결과가 초기화된다', () => {
  const runManager = new RunManager()
  runManager.start(0)
  runManager.pause(100)

  runManager.reset()

  assert.equal(runManager.status, RUN_STATUS.IDLE)
  assert.equal(runManager.isActive(), false)
  assert.equal(runManager.startedAt, null)
  assert.equal(runManager.elapsedMs, 0)
  assert.equal(runManager.result, null)
})
test('RunManager: 3초 주행 → 5초 일시정지 → 2초 주행은 실제 5초로 계산된다', () => {
  const runManager = new RunManager({ timeLimitMs: 10_000 })
  runManager.start(0)

  runManager.pause(3_000)
  assert.equal(runManager.elapsedMs, 3_000)
  runManager.resume(8_000)
  runManager.update({ now: 10_000, collided: false, reachedGoal: true })

  assert.equal(runManager.status, RUN_STATUS.FINISHED)
  assert.equal(runManager.result.elapsedMs, 5_000)
})

test('RunManager: 여러 번 pause/resume해도 누적 일시정지 시간이 정확히 제외된다', () => {
  const runManager = new RunManager({ timeLimitMs: 20_000 })
  runManager.start(0)

  runManager.pause(1_000)
  runManager.resume(4_000)
  runManager.update({ now: 5_000, collided: false, reachedGoal: false })
  assert.equal(runManager.elapsedMs, 2_000)

  runManager.pause(6_000)
  runManager.resume(9_000)
  runManager.update({ now: 10_000, collided: false, reachedGoal: false })
  assert.equal(runManager.elapsedMs, 4_000)
})

test('RunManager: 일시정지 중에는 elapsedMs가 증가하지 않는다', () => {
  const runManager = new RunManager()
  runManager.start(0)
  runManager.pause(3_000)

  runManager.update({ now: 8_000, collided: false, reachedGoal: false })

  assert.equal(runManager.elapsedMs, 3_000)
  assert.equal(runManager.status, RUN_STATUS.PAUSED)
})

test('RunManager: 일시정지 시간 때문에 TIMEOUT이 조기 발생하지 않는다', () => {
  const runManager = new RunManager({ timeLimitMs: 5_000 })
  runManager.start(0)
  runManager.pause(3_000)
  runManager.resume(8_000)

  assert.equal(runManager.update({ now: 9_000, collided: false, reachedGoal: false }), false)
  assert.equal(runManager.status, RUN_STATUS.RUNNING)
  assert.equal(runManager.elapsedMs, 4_000)

  assert.equal(runManager.update({ now: 10_000, collided: false, reachedGoal: false }), true)
  assert.equal(runManager.status, RUN_STATUS.TIMEOUT)
  assert.equal(runManager.result.elapsedMs, 5_000)
})
test('RunManager: PAUSED에서는 result를 만들지 않고 주행 상태를 유지한다', () => {
  const runManager = new RunManager()
  runManager.start(0)
  runManager.pause(100)

  assert.equal(runManager.result, null)
  assert.equal(runManager.update({ now: 1000, collided: true, reachedGoal: true }), false)
  assert.equal(runManager.status, RUN_STATUS.PAUSED)
  assert.equal(runManager.result, null)
})

/**
 * 개선 요구사항 1(이지/하드 모드) 단위 테스트.
 * - 벽 통과 차단(car.stop())은 main.js가 모드와 무관하게 항상 처리하므로 여기서는 다루지 않는다.
 * - 여기서는 RunManager.update()가 mode에 따라 collided를 CRASHED로 판정하는지만 검증한다.
 */

test('RunManager: mode를 생략하면 기존 동작과 동일하게 collided가 즉시 CRASHED로 판정된다 (하위 호환)', () => {
  const runManager = new RunManager()
  runManager.start(0)
  const ended = runManager.update({ now: 100, collided: true, reachedGoal: false })
  assert.ok(ended)
  assert.equal(runManager.status, RUN_STATUS.CRASHED)
})

test('RunManager: 하드 모드에서는 벽에 닿으면 즉시 CRASHED로 끝난다', () => {
  const runManager = new RunManager()
  runManager.start(0)
  const ended = runManager.update({ now: 250, collided: true, reachedGoal: false, mode: RUN_MODE.HARD })
  assert.ok(ended)
  assert.equal(runManager.status, RUN_STATUS.CRASHED)
  assert.equal(runManager.result.status, RUN_STATUS.CRASHED)
})

test('RunManager: 이지 모드에서는 벽에 닿아도 실패 판정을 내리지 않고 계속 RUNNING 상태를 유지한다', () => {
  const runManager = new RunManager()
  runManager.start(0)
  const ended = runManager.update({ now: 250, collided: true, reachedGoal: false, mode: RUN_MODE.EASY })
  assert.equal(ended, false)
  assert.equal(runManager.status, RUN_STATUS.RUNNING)
  assert.equal(runManager.result, null)
})

test('RunManager: 이지 모드에서도 목표 도달 시에는 FINISHED로 끝난다', () => {
  const runManager = new RunManager()
  runManager.start(0)
  const ended = runManager.update({ now: 1200, collided: false, reachedGoal: true, mode: RUN_MODE.EASY })
  assert.ok(ended)
  assert.equal(runManager.status, RUN_STATUS.FINISHED)
  assert.match(runManager.result.message, /^주행 완료!/)
})

test('isCarAtGoal: 열린 통로라도 차체가 도착 셀에 절반 미만 들어오면 아직 도착이 아니다', () => {
  const maze = new Maze({
    rows: 1,
    cols: 2,
    cellSize: 100,
    start: { row: 0, col: 0 },
    goal: { row: 0, col: 1 },
  })
  maze.removeWallBetween(0, 0, 'E')

  const car = { x: 70, y: 50, angle: 0, width: 40, length: 80 }

  assert.equal(isCarAtGoal(maze, car), false)
})

test('isCarAtGoal: 차체가 도착 셀에 절반 이상 들어오면 도착이다', () => {
  const maze = new Maze({
    rows: 1,
    cols: 2,
    cellSize: 100,
    start: { row: 0, col: 0 },
    goal: { row: 0, col: 1 },
  })
  maze.removeWallBetween(0, 0, 'E')

  const justUnderHalf = { x: 99.9, y: 50, angle: 0, width: 40, length: 80 }
  const exactlyHalf = { ...justUnderHalf, x: 100 }
  const overHalfRotated = { x: 103, y: 50, angle: Math.PI / 6, width: 40, length: 80 }

  assert.equal(isCarAtGoal(maze, justUnderHalf), false)
  assert.equal(isCarAtGoal(maze, exactlyHalf), true)
  assert.equal(isCarAtGoal(maze, overHalfRotated), true)
})

test('isCarAtGoal: 벽 너머 도착 셀에 차체가 닿아도 통로가 닫혀 있으면 도착이 아니다', () => {
  const maze = new Maze({
    rows: 1,
    cols: 2,
    cellSize: 100,
    start: { row: 0, col: 0 },
    goal: { row: 0, col: 1 },
  })
  const car = { x: 101, y: 50, angle: 0, width: 40, length: 80 }

  assert.equal(isCarAtGoal(maze, car), false)
})

test('isCarAtGoal: 막다른 도착 셀 중앙을 지나 반대편(닫힌 벽)에 더 가까워져도 도착으로 판정된다 (회귀: 지나침 버그)', () => {
  // 도착 셀(col 1)은 서쪽만 열려 있고 동쪽은 미로 바깥 경계라 항상 닫혀 있다 - 전형적인 막다른 도착점.
  const maze = new Maze({
    rows: 1,
    cols: 2,
    cellSize: 100,
    start: { row: 0, col: 0 },
    goal: { row: 0, col: 1 },
  })
  maze.removeWallBetween(0, 0, 'E')

  // 셀 1의 중심(x=150)을 지나 동쪽(닫힌 벽)에 더 가까운 x=160까지 진입한 상태.
  // 차체는 여전히 도착 셀 안에 완전히 들어가 있다(겹침 100%) - "가장 가까운 변" 추정 방식이었다면
  // 이 지점에서 동쪽(닫힌) 벽을 진입 방향으로 잘못 골라 도착을 놓쳤다.
  const pastCenter = { x: 160, y: 50, angle: 0, width: 40, length: 80 }

  assert.equal(isCarAtGoal(maze, pastCenter), true)
})

test('RunManager: 이지 모드에서도 시간 제한을 넘기면 TIMEOUT으로 끝난다', () => {
  const runManager = new RunManager({ timeLimitMs: 1000 })
  runManager.start(0)
  // 도중에 여러 번 충돌해도 이지 모드에서는 계속 진행되다가, 결국 시간 초과로 끝난다.
  assert.equal(runManager.update({ now: 500, collided: true, reachedGoal: false, mode: RUN_MODE.EASY }), false)
  const ended = runManager.update({ now: 1000, collided: true, reachedGoal: false, mode: RUN_MODE.EASY })
  assert.ok(ended)
  assert.equal(runManager.status, RUN_STATUS.TIMEOUT)
})

test('RunManager: 이지 모드로 계속 충돌하다가 나중에 목표에 도달하면 FINISHED로 끝난다 (충돌은 실패로 누적되지 않음)', () => {
  const runManager = new RunManager({ timeLimitMs: 60_000 })
  runManager.start(0)
  for (let i = 1; i <= 5; i++) {
    const ended = runManager.update({ now: i * 100, collided: true, reachedGoal: false, mode: RUN_MODE.EASY })
    assert.equal(ended, false, `${i}번째 충돌에서 끝나면 안 됨`)
    assert.equal(runManager.status, RUN_STATUS.RUNNING)
  }
  const ended = runManager.update({ now: 700, collided: false, reachedGoal: true, mode: RUN_MODE.EASY })
  assert.ok(ended)
  assert.equal(runManager.status, RUN_STATUS.FINISHED)
})

test('RUN_MODE 상수는 easy/hard 두 값을 갖는다', () => {
  assert.equal(RUN_MODE.EASY, 'easy')
  assert.equal(RUN_MODE.HARD, 'hard')
})

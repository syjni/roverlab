import test from 'node:test'
import assert from 'node:assert/strict'

import {
  createRunResult,
  createSessionRunHistoryStore,
  isRecordableStatus,
  RUN_RESULT_VERSION,
} from '../src/game/RunHistory.js'
import { RUN_MODE, RUN_STATUS, RunManager } from '../src/game/RunManager.js'
import {
  formatMazeDimensions,
  formatOutcome,
  getAlgorithmColor,
  toCompareView,
  toHistoryItemView,
} from '../src/ui/runHistoryUi.js'

/** engine.getRunSnapshot()이 돌려주는 모양의 스냅샷을 만든다. */
function snapshot(overrides = {}) {
  return {
    status: 'finished',
    success: true,
    elapsedMs: 4230,
    distancePx: 512.5,
    distanceCells: 11.64,
    collisions: 2,
    turns: 5,
    controlMode: 'auto',
    runMode: 'easy',
    mazeSize: { rows: 12, cols: 12 },
    ...overrides,
  }
}

test('isRecordableStatus: 종료 상태만 기록 대상이다', () => {
  assert.equal(isRecordableStatus('finished'), true)
  assert.equal(isRecordableStatus('crashed'), true)
  assert.equal(isRecordableStatus('timeout'), true)
  assert.equal(isRecordableStatus('idle'), false)
  assert.equal(isRecordableStatus('running'), false)
})

test('createRunResult: 스냅샷 값을 재계산 없이 RunResult로 옮겨 담는다', () => {
  const result = createRunResult({
    snapshot: snapshot(),
    algorithmId: 'right-hand',
    algorithmLabel: '우수법',
    mazeId: 'preset-medium',
    mazeLabel: '프리셋 A (10x10)',
    createdAt: 1_700_000_000_000,
  })

  assert.equal(result.algorithmId, 'right-hand')
  assert.equal(result.algorithmLabel, '우수법')
  assert.equal(result.mazeId, 'preset-medium')
  assert.equal(result.status, 'finished')
  assert.equal(result.success, true)
  assert.equal(result.runMode, 'easy')
  assert.equal(result.controlMode, 'auto')
  assert.equal(result.elapsedMs, 4230)
  assert.equal(result.createdAt, 1_700_000_000_000)
  assert.deepEqual(result.mazeSize, { rows: 12, cols: 12 })
  assert.deepEqual(result.metrics, {
    distanceTraveled: 512.5,
    distanceCells: 11.64,
    collisionCount: 2,
    turnCount: 5,
  })
  assert.equal(typeof result.id, 'string')
  assert.ok(result.id.length > 0)
})

test('createRunResult: 종료되지 않은 실행은 기록하지 않는다', () => {
  assert.equal(createRunResult({ snapshot: snapshot({ status: 'running' }) }), null)
  assert.equal(createRunResult({ snapshot: snapshot({ status: 'idle' }) }), null)
  assert.equal(createRunResult({ snapshot: null }), null)
  assert.equal(createRunResult(), null)
})

test('createRunResult: 스냅샷을 수정하지 않고, 반환값을 바꿔도 스냅샷에 영향이 없다', () => {
  const input = snapshot()
  const result = createRunResult({ snapshot: input })

  result.metrics.collisionCount = 999
  result.mazeSize.rows = 99

  assert.equal(input.collisions, 2)
  assert.equal(input.mazeSize.rows, 12)
})

test('createRunResult: 이상한 수치는 0으로 폴백한다', () => {
  const result = createRunResult({
    snapshot: snapshot({ elapsedMs: Number.NaN, distancePx: undefined, collisions: null }),
  })

  assert.equal(result.elapsedMs, 0)
  assert.equal(result.metrics.distanceTraveled, 0)
  assert.equal(result.metrics.collisionCount, 0)
})

test('세션 스토어: 저장/조회/삭제/비우기가 최신순으로 동작한다', () => {
  const store = createSessionRunHistoryStore()
  const first = createRunResult({ snapshot: snapshot(), algorithmId: 'a', id: 'r1' })
  const second = createRunResult({ snapshot: snapshot({ status: 'crashed' }), algorithmId: 'b', id: 'r2' })

  store.save(first)
  store.save(second)

  assert.deepEqual(
    store.list().map((entry) => entry.id),
    ['r2', 'r1'],
  )
  assert.equal(store.size, 2)

  assert.equal(store.remove('r1'), true)
  assert.equal(store.remove('nope'), false)
  assert.deepEqual(
    store.list().map((entry) => entry.id),
    ['r2'],
  )

  store.clear()
  assert.deepEqual(store.list(), [])
})

test('세션 스토어: list()는 복사본이라 밖에서 밀어넣어도 내부가 안 바뀐다', () => {
  const store = createSessionRunHistoryStore()
  store.save(createRunResult({ snapshot: snapshot(), id: 'r1' }))

  const list = store.list()
  list.push({ id: 'injected' })

  assert.equal(store.size, 1)
})

test('세션 스토어: limit을 넘으면 가장 오래된 기록부터 버린다', () => {
  const store = createSessionRunHistoryStore({ limit: 2 })
  store.save(createRunResult({ snapshot: snapshot(), id: 'r1' }))
  store.save(createRunResult({ snapshot: snapshot(), id: 'r2' }))
  store.save(createRunResult({ snapshot: snapshot(), id: 'r3' }))

  assert.deepEqual(
    store.list().map((entry) => entry.id),
    ['r3', 'r2'],
  )
})

test('세션 스토어: 종료 상태가 아닌 것은 저장을 거부한다', () => {
  const store = createSessionRunHistoryStore()
  assert.equal(store.save(null), null)
  assert.equal(store.save({ id: 'x', status: 'running' }), null)
  assert.equal(store.size, 0)
})

test('getAlgorithmColor: 같은 id는 항상 같은 색, 알려진 id는 순서대로 다른 색', () => {
  const known = ['naive-forward', 'left-hand', 'right-hand', 'right-hand-p']
  const colors = known.map((id) => getAlgorithmColor(id, known))

  assert.equal(new Set(colors).size, known.length)
  assert.equal(getAlgorithmColor('right-hand', known), getAlgorithmColor('right-hand', known))
  // 모르는 id도 안정적인 색을 받는다(해시 폴백).
  assert.equal(getAlgorithmColor('my-custom', known), getAlgorithmColor('my-custom', known))
})

test('formatMazeDimensions / formatOutcome: 값이 없으면 대시로 폴백한다', () => {
  assert.equal(formatMazeDimensions({ rows: 12, cols: 12 }), '12 × 12')
  assert.equal(formatMazeDimensions(null), '—')
  assert.equal(formatMazeDimensions({ rows: 'x', cols: 3 }), '—')

  assert.equal(formatOutcome('finished'), '완주')
  assert.equal(formatOutcome('crashed'), '충돌')
  assert.equal(formatOutcome('timeout'), '시간 초과')
  assert.equal(formatOutcome('running'), '—')
})

test('toCompareView: 완주 결과들끼리만 최소값에 별표를 붙인다', () => {
  const fast = createRunResult({
    snapshot: snapshot({ elapsedMs: 3000, distanceCells: 10, collisions: 1, turns: 4 }),
    algorithmId: 'left-hand',
    id: 'fast',
  })
  const slow = createRunResult({
    snapshot: snapshot({ elapsedMs: 9000, distanceCells: 20, collisions: 3, turns: 9 }),
    algorithmId: 'right-hand',
    id: 'slow',
  })
  // 충돌로 끝난 실행은 시간이 가장 짧아도 "가장 좋은 결과"가 아니다.
  const crashed = createRunResult({
    snapshot: snapshot({ status: 'crashed', success: false, elapsedMs: 900, distanceCells: 2, collisions: 1, turns: 0 }),
    algorithmId: 'naive-forward',
    id: 'crashed',
  })

  const view = toCompareView([crashed, fast, slow])
  const byId = Object.fromEntries(view.rows.map((row) => [row.id, row]))

  assert.equal(view.count, 3)
  assert.equal(view.isEmpty, false)
  assert.equal(byId.fast.bestElapsed, true)
  assert.equal(byId.fast.bestDistance, true)
  assert.equal(byId.slow.bestElapsed, false)
  assert.equal(byId.crashed.bestElapsed, false)
  assert.equal(byId.crashed.outcomeText, '충돌')
})

test('toCompareView: 완주 결과가 하나뿐이면 별표를 붙이지 않는다', () => {
  const only = createRunResult({ snapshot: snapshot(), id: 'only' })
  const view = toCompareView([only])

  assert.equal(view.rows[0].bestElapsed, false)
  assert.equal(view.rows[0].bestDistance, false)
})

test('toCompareView: 기준 미로와 다른 행을 표시하고 문맥을 알려준다', () => {
  const onPresetA = createRunResult({ snapshot: snapshot(), mazeId: 'preset-a', id: 'a' })
  const onPresetB = createRunResult({ snapshot: snapshot(), mazeId: 'preset-b', id: 'b' })

  const same = toCompareView([onPresetA, onPresetA])
  assert.equal(same.hasMixedMazes, false)
  assert.equal(same.rows[1].isDifferentMaze, false)

  const mixed = toCompareView([onPresetA, onPresetB])
  assert.equal(mixed.hasMixedMazes, true)
  assert.equal(mixed.rows[0].isDifferentMaze, false)
  assert.equal(mixed.rows[1].isDifferentMaze, true)
})

test('toCompareView: 빈 목록도 안전하게 다룬다', () => {
  const view = toCompareView([])
  assert.equal(view.isEmpty, true)
  assert.equal(view.count, 0)
  assert.deepEqual(view.rows, [])

  const fromGarbage = toCompareView(null)
  assert.equal(fromGarbage.isEmpty, true)
})

test('toHistoryItemView: 한 줄 요약 문자열을 만든다', () => {
  const result = createRunResult({
    snapshot: snapshot({ elapsedMs: 4230, distanceCells: 11.64, collisions: 2 }),
    algorithmLabel: '우수법 (오른손 법칙)',
    createdAt: new Date(2026, 6, 25, 14, 32).getTime(),
    id: 'h1',
  })
  const view = toHistoryItemView(result)

  assert.equal(view.algorithmLabel, '우수법 (오른손 법칙)')
  assert.equal(view.elapsedText, '4.23초')
  assert.equal(view.distanceText, '11.6칸')
  assert.equal(view.recordedAtText, '07.25 14:32')
  assert.equal(view.metaText, '4.23초 · 11.6칸 · 충돌 2 · 07.25 14:32')
})

test('PAUSED는 실행 기록이 아니며 pause/resume 후 종료 시 한 건만 저장된다', () => {
  const manager = new RunManager()
  const store = createSessionRunHistoryStore()
  manager.start(0)
  manager.update({ now: 3_000, collided: false, reachedGoal: false, mode: RUN_MODE.EASY })
  assert.equal(manager.pause(3_000), true)
  manager.update({ now: 8_000, collided: false, reachedGoal: false, mode: RUN_MODE.EASY })
  assert.equal(manager.status, RUN_STATUS.PAUSED)
  assert.equal(manager.result, null)
  assert.equal(createRunResult({ snapshot: { ...snapshot(), status: RUN_STATUS.PAUSED } }), null)
  assert.equal(store.list().length, 0)

  assert.equal(manager.resume(8_000), true)
  manager.update({ now: 10_000, collided: false, reachedGoal: true, mode: RUN_MODE.EASY })
  const result = createRunResult({
    snapshot: { ...snapshot(), ...manager.result, success: true },
    id: 'paused-then-finished',
  })
  store.save(result)
  assert.equal(result.status, RUN_STATUS.FINISHED)
  assert.equal(result.elapsedMs, 5_000)
  assert.equal(store.list().length, 1)
  assert.equal(store.list()[0].id, 'paused-then-finished')
})

test('pause 후 저장되는 완주 기록의 elapsedMs에는 일시정지 시간이 포함되지 않는다', () => {
  const manager = new RunManager()
  manager.start(1_000)
  manager.pause(4_000)
  manager.resume(9_000)
  manager.update({ now: 11_000, collided: false, reachedGoal: true, mode: RUN_MODE.EASY })
  const result = createRunResult({
    snapshot: { ...snapshot(), ...manager.result, success: true },
  })
  assert.equal(result.elapsedMs, 5_000)
  assert.equal(result.version, RUN_RESULT_VERSION)
})

test('pause 후 충돌·시간초과 기록도 기존 종료 결과 형식과 버전을 유지한다', () => {
  for (const status of [RUN_STATUS.CRASHED, RUN_STATUS.TIMEOUT]) {
    const result = createRunResult({
      snapshot: snapshot({ status, success: false, elapsedMs: 4_000 }),
    })
    assert.equal(result.status, status)
    assert.equal(result.success, false)
    assert.equal(result.elapsedMs, 4_000)
    assert.equal(result.version, RUN_RESULT_VERSION)
    assert.ok(result.metrics)
  }
})
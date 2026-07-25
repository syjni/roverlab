/**
 * Phase 4: RunResult 스키마 완성(mazeSnapshot / trail / code)과 localStorage 저장소.
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import {
  createRunResult,
  downsampleTrail,
  isRecordableStatus,
  RUN_RESULT_VERSION,
  MAX_TRAIL_POINTS,
  MAX_CODE_LENGTH,
} from '../src/game/RunHistory.js'
import {
  createLocalRunHistoryStore,
  RUN_HISTORY_KEY,
  COMPARE_KEY,
} from '../src/history/RunHistoryStore.js'
import { createMemoryStorage, getSafeLocalStorage } from '../src/history/safeStorage.js'
import { serializeMaze, deserializeMaze } from '../src/maze/mazeSerializer.js'
import { createPresetMaze } from '../src/maze/presetMazes.js'
import { generateDfsMaze } from '../src/maze/generateMaze.js'
import {
  mazeFingerprint,
  fingerprintSerializedMaze,
  buildMazeId,
  baseIdFromMazeId,
} from '../src/maze/mazeFingerprint.js'
import { toCompareView } from '../src/ui/runHistoryUi.js'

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

// ---------------------------------------------------------------------------
// 미로 지문 (mazeId 중복 수정)
// ---------------------------------------------------------------------------

test('같은 미로는 같은 지문, 벽 하나만 달라도 다른 지문', () => {
  const a = createPresetMaze()
  const b = createPresetMaze()
  assert.equal(mazeFingerprint(a), mazeFingerprint(b), '같은 프리셋은 항상 같은 지문이어야 한다')

  a.toggleWall(1, 1, 'E')
  assert.notEqual(mazeFingerprint(a), mazeFingerprint(b))
})

test('출발/도착점만 옮겨도 다른 지문이 된다', () => {
  const base = createPresetMaze()
  const moved = createPresetMaze()
  moved.setStart(0, 1)
  assert.notEqual(mazeFingerprint(base), mazeFingerprint(moved))
})

test('같은 크기의 서로 다른 랜덤 미로는 다른 지문을 갖는다 (비교표 ★ 오판정의 원인)', () => {
  const seeds = [1, 2, 3, 4, 5]
  const fingerprints = seeds.map((seed) => mazeFingerprint(generateDfsMaze({ rows: 12, cols: 12, cellSize: 32, seed })))
  assert.equal(new Set(fingerprints).size, seeds.length)
})

test('같은 seed로 만든 미로는 새로고침 후에도 같은 지문이다 (결정론)', () => {
  const first = generateDfsMaze({ rows: 10, cols: 10, cellSize: 36, seed: 20260728 })
  const second = generateDfsMaze({ rows: 10, cols: 10, cellSize: 36, seed: 20260728 })
  assert.equal(mazeFingerprint(first), mazeFingerprint(second))
})

test('칸 크기가 다르면 다른 미로로 본다 (주행 난이도가 달라진다)', () => {
  const small = generateDfsMaze({ rows: 8, cols: 8, cellSize: 30, seed: 11 })
  const big = generateDfsMaze({ rows: 8, cols: 8, cellSize: 44, seed: 11 })
  assert.notEqual(mazeFingerprint(small), mazeFingerprint(big))
})

test('직렬화할 수 없는 값에도 던지지 않는다', () => {
  assert.equal(fingerprintSerializedMaze(null), 'unknown')
  assert.equal(mazeFingerprint({}), 'unknown')
})

test('buildMazeId: 편집 여부가 접두사로 드러난다', () => {
  assert.equal(buildMazeId({ baseId: 'practice', fingerprint: 'abc' }), 'practice#abc')
  assert.equal(buildMazeId({ baseId: 'practice', fingerprint: 'abc', edited: true }), 'custom:practice#abc')
  // 기록에서 복원한 미로는 baseId에 이미 custom:이 있다 - 두 번 붙지 않아야 한다.
  assert.equal(buildMazeId({ baseId: 'custom:practice', fingerprint: 'abc', edited: true }), 'custom:practice#abc')
})

test('mazeId에서 기준 이름만 떼어낸다 (재실행이 같은 미로로 묶이게 하는 핵심)', () => {
  assert.equal(baseIdFromMazeId('practice#a1b2'), 'practice')
  assert.equal(baseIdFromMazeId('custom:practice#a1b2'), 'custom:practice')
  assert.equal(baseIdFromMazeId('saved:abc-123#zzz'), 'saved:abc-123')
  assert.equal(baseIdFromMazeId('지문없음'), '지문없음')
  assert.equal(baseIdFromMazeId(undefined), 'unknown')
})

test('같은 미로를 복원해 다시 기록하면 mazeId가 완전히 같다 (비교표에서 나란히 비교된다)', () => {
  const maze = createPresetMaze()
  maze.toggleWall(1, 1, 'S')

  const first = createRunResult({
    snapshot: snapshot(),
    mazeId: buildMazeId({ baseId: 'practice', fingerprint: mazeFingerprint(maze), edited: true }),
    mazeSnapshot: serializeMaze(maze),
    id: 'first',
  })

  // "다시 실행" 경로: 스냅샷을 복원하고 기록의 mazeId에서 기준 이름을 이어받는다.
  const restored = deserializeMaze(first.mazeSnapshot)
  const second = createRunResult({
    snapshot: snapshot({ elapsedMs: 5000 }),
    mazeId: buildMazeId({ baseId: baseIdFromMazeId(first.mazeId), fingerprint: mazeFingerprint(restored) }),
    id: 'second',
  })

  assert.equal(second.mazeId, first.mazeId)
  assert.equal(toCompareView([second, first]).hasMixedMazes, false)
})

// ---------------------------------------------------------------------------
// 비교표 ★ 스코프
// ---------------------------------------------------------------------------

test('★는 기준 미로 행들끼리만 비교한다 (다른 미로의 더 좋은 기록이 별을 가져가지 않는다)', () => {
  const baselineSlow = createRunResult({
    snapshot: snapshot({ elapsedMs: 8000, distanceCells: 20, collisions: 2, turns: 8 }),
    mazeId: 'preset-a#111',
    id: 'baseline-slow',
  })
  const baselineFast = createRunResult({
    snapshot: snapshot({ elapsedMs: 6000, distanceCells: 15, collisions: 1, turns: 6 }),
    mazeId: 'preset-a#111',
    id: 'baseline-fast',
  })
  // 훨씬 쉬운 다른 미로에서 나온 기록. 예전 구현은 여기에 ★를 붙였다.
  const otherMaze = createRunResult({
    snapshot: snapshot({ elapsedMs: 1000, distanceCells: 3, collisions: 0, turns: 1 }),
    mazeId: 'preset-b#222',
    id: 'other',
  })

  const view = toCompareView([baselineSlow, baselineFast, otherMaze])
  const byId = Object.fromEntries(view.rows.map((row) => [row.id, row]))

  assert.equal(byId['baseline-fast'].bestElapsed, true, '기준 미로의 최소값에 ★가 붙어야 한다')
  assert.equal(byId.other.bestElapsed, false, '다른 미로 행에는 ★가 붙지 않아야 한다')
  assert.equal(byId.other.isDifferentMaze, true)
  assert.equal(view.hasMixedMazes, true)
})

test('기준 미로의 완주 결과가 하나뿐이면 다른 미로 기록이 아무리 많아도 ★는 없다', () => {
  const baseline = createRunResult({ snapshot: snapshot(), mazeId: 'a#1', id: 'only' })
  const others = [
    createRunResult({ snapshot: snapshot({ elapsedMs: 100 }), mazeId: 'b#2', id: 'b1' }),
    createRunResult({ snapshot: snapshot({ elapsedMs: 200 }), mazeId: 'b#2', id: 'b2' }),
  ]

  const view = toCompareView([baseline, ...others])
  assert.equal(view.rows.every((row) => row.bestElapsed === false), true)
})

// ---------------------------------------------------------------------------
// trail 다운샘플링
// ---------------------------------------------------------------------------

test('trail은 최대 500포인트로 줄이고 첫 점과 마지막 점을 유지한다', () => {
  const long = Array.from({ length: 1500 }, (_, i) => ({ x: i, y: i * 2 }))
  const sampled = downsampleTrail(long)

  assert.equal(sampled.length, MAX_TRAIL_POINTS)
  assert.deepEqual(sampled[0], { x: 0, y: 0 })
  assert.deepEqual(sampled[sampled.length - 1], { x: 1499, y: 2998 })
})

test('짧은 trail은 그대로 두고 좌표만 소수 1자리로 반올림한다', () => {
  const sampled = downsampleTrail([{ x: 1.234, y: 5.678 }, { x: 9.99, y: 0.04 }])
  assert.deepEqual(sampled, [{ x: 1.2, y: 5.7 }, { x: 10, y: 0 }])
})

test('trail 입력 배열을 수정하지 않고, 이후 변경이 결과에 새지 않는다', () => {
  const live = [{ x: 0, y: 0 }, { x: 5, y: 5 }]
  const sampled = downsampleTrail(live)

  // 엔진의 trail은 주행이 끝난 뒤에도 자랄 수 있다 - 저장된 값이 따라 변하면 안 된다.
  live.push({ x: 99, y: 99 })
  live[0].x = -1

  assert.equal(sampled.length, 2)
  assert.deepEqual(sampled[0], { x: 0, y: 0 })
})

test('이상한 좌표는 걸러내고, 빈 입력은 빈 배열이다', () => {
  assert.deepEqual(downsampleTrail([{ x: Number.NaN, y: 1 }, null, { x: 2, y: 3 }]), [{ x: 2, y: 3 }])
  assert.deepEqual(downsampleTrail([]), [])
  assert.deepEqual(downsampleTrail(undefined), [])
})

// ---------------------------------------------------------------------------
// createRunResult: mazeSnapshot / trail / code
// ---------------------------------------------------------------------------

test('RunResult가 미로 스냅샷과 궤적, 실행 코드를 담는다', () => {
  const maze = createPresetMaze()
  maze.toggleWall(2, 2, 'E')
  const result = createRunResult({
    snapshot: snapshot(),
    mazeSnapshot: serializeMaze(maze),
    trail: [{ x: 1, y: 1 }, { x: 2, y: 2 }],
    code: 'function drive(){ return {} }',
  })

  assert.equal(result.version, RUN_RESULT_VERSION)
  // 저장된 스냅샷 하나로 그 주행의 미로를 다시 만들 수 있다(완료 조건).
  const restored = deserializeMaze(result.mazeSnapshot)
  assert.deepEqual(serializeMaze(restored), serializeMaze(maze))
  assert.equal(result.trail.length, 2)
  assert.match(result.code, /function drive/)
})

test('mazeSnapshot을 복사해 담는다 (원본을 나중에 고쳐도 기록이 변하지 않는다)', () => {
  const source = serializeMaze(createPresetMaze())
  const result = createRunResult({ snapshot: snapshot(), mazeSnapshot: source })

  source.grid[0] = 'ffffff'
  source.start.row = 5

  assert.notEqual(result.mazeSnapshot.grid[0], 'ffffff')
  assert.equal(result.mazeSnapshot.start.row, 0)
})

test('스냅샷/궤적/코드가 없어도 기록은 만들어진다 (재실행만 불가)', () => {
  const result = createRunResult({ snapshot: snapshot() })
  assert.equal(result.mazeSnapshot, null)
  assert.deepEqual(result.trail, [])
  assert.equal(result.code, '')
})

test('지나치게 긴 코드는 잘라서 저장한다', () => {
  const result = createRunResult({ snapshot: snapshot(), code: 'x'.repeat(MAX_CODE_LENGTH + 500) })
  assert.equal(result.code.length, MAX_CODE_LENGTH)
})

// ---------------------------------------------------------------------------
// localStorage 저장소
// ---------------------------------------------------------------------------

function result(overrides = {}, snapshotOverrides = {}) {
  return { ...createRunResult({ snapshot: snapshot(snapshotOverrides) }), ...overrides }
}

test('저장한 기록이 새로고침 후에도 남아 있다 (Phase 4 완료 조건)', () => {
  const storage = createMemoryStorage()
  const first = createLocalRunHistoryStore({ storage })
  first.save(result({ id: 'r1' }))
  first.save(result({ id: 'r2' }))

  const reopened = createLocalRunHistoryStore({ storage })
  assert.deepEqual(reopened.list().map((entry) => entry.id), ['r2', 'r1'])
})

test('실행 기록과 비교 목록은 다른 키를 쓴다 (같은 키면 서로 덮어쓴다)', () => {
  const storage = createMemoryStorage()
  const history = createLocalRunHistoryStore({ storage, key: RUN_HISTORY_KEY })
  const compare = createLocalRunHistoryStore({ storage, key: COMPARE_KEY })

  history.save(result({ id: 'h1' }))
  compare.save(result({ id: 'c1' }))

  assert.notEqual(RUN_HISTORY_KEY, COMPARE_KEY)
  assert.deepEqual(JSON.parse(storage.getItem(RUN_HISTORY_KEY)).map((e) => e.id), ['h1'])
  assert.deepEqual(JSON.parse(storage.getItem(COMPARE_KEY)).map((e) => e.id), ['c1'])
  assert.equal(history.size, 1)
  assert.equal(compare.size, 1)
})

test('저장/조회/삭제/비우기 (세션 스토어와 같은 인터페이스)', () => {
  const storage = createMemoryStorage()
  const store = createLocalRunHistoryStore({ storage })

  assert.equal(store.save(result({ id: 'a' }))?.id, 'a')
  store.save(result({ id: 'b' }))
  assert.equal(store.size, 2)

  assert.equal(store.remove('a'), true)
  assert.equal(store.remove('a'), false)
  assert.deepEqual(store.list().map((e) => e.id), ['b'])
  assert.equal(JSON.parse(storage.getItem(RUN_HISTORY_KEY)).length, 1, '삭제도 즉시 영속화되어야 한다')

  store.clear()
  assert.equal(store.size, 0)
  assert.equal(createLocalRunHistoryStore({ storage }).size, 0)
})

test('같은 id를 다시 저장하면 중복되지 않는다', () => {
  const store = createLocalRunHistoryStore({ storage: createMemoryStorage() })
  store.save(result({ id: 'same' }))
  store.save(result({ id: 'same' }))
  assert.equal(store.size, 1)
})

test('종료 상태가 아니거나 스키마 세대가 다른 값은 저장을 거부한다', () => {
  const store = createLocalRunHistoryStore({ storage: createMemoryStorage() })
  assert.equal(store.save(null), null)
  assert.equal(store.save({ ...result({ id: 'x' }), status: 'running' }), null)
  assert.equal(store.save({ ...result({ id: 'y' }), version: 99 }), null)
  assert.equal(store.size, 0)
})

test('손상된 값은 조용히 버리고 정상 기록만 살린다 (부팅을 막지 않는다)', () => {
  const good = result({ id: 'good' })
  const cases = [
    '이건 JSON이 아니다',
    '{"a":1}',
    JSON.stringify([good, { ...good, id: 'old', version: 0 }, { ...good, id: 'running', status: 'running' }, null]),
  ]

  for (const raw of cases) {
    const storage = createMemoryStorage({ [RUN_HISTORY_KEY]: raw })
    let store
    assert.doesNotThrow(() => {
      store = createLocalRunHistoryStore({ storage })
    })
    assert.ok(store.droppedOnLoad > 0)
  }

  const storage = createMemoryStorage({ [RUN_HISTORY_KEY]: cases[2] })
  const store = createLocalRunHistoryStore({ storage })
  assert.deepEqual(store.list().map((e) => e.id), ['good'])
  assert.equal(store.droppedOnLoad, 3)
})

test('중복 id가 저장돼 있으면 하나만 남긴다', () => {
  const entry = result({ id: 'dup' })
  const storage = createMemoryStorage({ [RUN_HISTORY_KEY]: JSON.stringify([entry, entry]) })
  assert.equal(createLocalRunHistoryStore({ storage }).size, 1)
})

test('limit을 넘으면 가장 오래된 기록부터 버린다', () => {
  const store = createLocalRunHistoryStore({ storage: createMemoryStorage(), limit: 2 })
  store.save(result({ id: '1' }))
  store.save(result({ id: '2' }))
  store.save(result({ id: '3' }))
  assert.deepEqual(store.list().map((e) => e.id), ['3', '2'])
})

test('용량이 부족하면 오래된 기록을 버리고 방금 끝난 주행을 지켜낸다', () => {
  // 3개까지만 들어가는 저장소를 흉내낸다(JSON 길이로 판단).
  const inner = createMemoryStorage()
  let capacity = Number.POSITIVE_INFINITY
  const storage = {
    getItem: (k) => inner.getItem(k),
    removeItem: (k) => inner.removeItem(k),
    setItem(key, value) {
      if (JSON.parse(value).length > capacity) {
        const error = new Error('quota')
        error.name = 'QuotaExceededError'
        throw error
      }
      inner.setItem(key, value)
    },
  }

  const store = createLocalRunHistoryStore({ storage })
  store.save(result({ id: 'old-1' }))
  store.save(result({ id: 'old-2' }))
  store.save(result({ id: 'old-3' }))
  assert.equal(store.size, 3)

  capacity = 2 // 이제 3개는 못 들어간다
  const saved = store.save(result({ id: 'newest' }))

  assert.equal(saved?.id, 'newest', '가장 중요한 최신 기록이 살아남아야 한다')
  assert.ok(store.size <= 2)
  assert.ok(store.list().some((entry) => entry.id === 'newest'))
  assert.deepEqual(JSON.parse(inner.getItem(RUN_HISTORY_KEY)).map((e) => e.id), store.list().map((e) => e.id))
  assert.equal(store.isPersistent, true)
})

test('아무것도 저장할 수 없는 저장소면 메모리 전용으로 내려앉고 그 사실을 알린다', () => {
  const hostile = {
    getItem: () => null,
    removeItem: () => {},
    setItem() {
      throw new Error('SecurityError')
    },
  }

  const store = createLocalRunHistoryStore({ storage: hostile })
  store.save(result({ id: 'only-memory' }))

  assert.equal(store.isPersistent, false)
  assert.equal(store.size, 1, '영속화는 못 해도 이번 세션에서는 보여야 한다')
})

test('storage가 없으면 세션 스토어처럼 동작한다', () => {
  const store = createLocalRunHistoryStore({ storage: null })
  store.save(result({ id: 'mem' }))
  assert.equal(store.isPersistent, false)
  assert.equal(store.size, 1)
})

test('Node에는 localStorage가 없으므로 주입이 필수다', () => {
  assert.equal(getSafeLocalStorage(), null)
})

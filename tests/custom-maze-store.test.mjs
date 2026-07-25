import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createPresetMaze } from '../src/maze/presetMazes.js'
import { generateDfsMaze } from '../src/maze/generateMaze.js'
import { serializeMaze } from '../src/maze/mazeSerializer.js'
import {
  createCustomMazeStore,
  createMemoryStorage,
  getSafeLocalStorage,
  CustomMazeStoreError,
  CUSTOM_MAZES_KEY,
  MAX_CUSTOM_MAZE_NAME_LENGTH,
} from '../src/maze/customMazeStore.js'

function storeWith(initial) {
  const storage = createMemoryStorage(initial)
  return { storage, store: createCustomMazeStore({ storage }) }
}

// ---------------------------------------------------------------------------
// CRUD
// ---------------------------------------------------------------------------

test('저장하면 목록에 최신순으로 쌓인다', () => {
  const { store } = storeWith()
  const first = store.save({ name: '첫 미로', maze: createPresetMaze() })
  const second = store.save({ name: '두번째', maze: generateDfsMaze({ rows: 6, cols: 6, seed: 1 }) })

  assert.equal(store.size, 2)
  assert.deepEqual(
    store.list().map((entry) => entry.name),
    ['두번째', '첫 미로'],
  )
  assert.notEqual(first.id, second.id)
})

test('없는 id는 null을 반환한다 (다른 미로로 조용히 대체하지 않는다)', () => {
  const { store } = storeWith()
  store.save({ name: '있는 미로', maze: createPresetMaze() })

  assert.equal(store.get('없는id'), null)
  assert.equal(store.getMaze('없는id'), null)
})

test('저장한 미로를 그대로 복원해 주행 가능한 Maze로 돌려준다', () => {
  const { store } = storeWith()
  const source = createPresetMaze()
  source.toggleWall(1, 1, 'E')
  source.setStart(0, 1)

  const entry = store.save({ name: '편집본', maze: source })
  const restored = store.getMaze(entry.id)

  assert.equal(restored.rows, source.rows)
  assert.equal(restored.cols, source.cols)
  assert.deepEqual(restored.start, source.start)
  assert.deepEqual(restored.goal, source.goal)
  assert.deepEqual(serializeMaze(restored), serializeMaze(source))
})

test('이름을 바꾸고 삭제할 수 있다', () => {
  const { store } = storeWith()
  const entry = store.save({ name: '옛 이름', maze: createPresetMaze() })

  const renamed = store.rename(entry.id, '새 이름')
  assert.equal(renamed.name, '새 이름')
  assert.equal(store.get(entry.id).name, '새 이름')
  assert.equal(store.rename('없는id', '아무거나'), null)

  assert.equal(store.remove(entry.id), true)
  assert.equal(store.remove(entry.id), false)
  assert.equal(store.size, 0)
})

test('빈 이름/공백은 기본 이름으로, 지나치게 긴 이름은 잘라서 저장한다', () => {
  const { store } = storeWith()
  assert.equal(store.save({ name: '   ', maze: createPresetMaze() }).name, '내 미로')
  assert.equal(store.save({ maze: createPresetMaze() }).name, '내 미로')

  const long = store.save({ name: 'ㄱ'.repeat(200), maze: createPresetMaze() })
  assert.equal(long.name.length, MAX_CUSTOM_MAZE_NAME_LENGTH)

  // 이름 변경도 같은 규칙 - 다만 빈 이름이면 기존 이름을 지키는 쪽이 덜 놀랍다.
  assert.equal(store.rename(long.id, '  ').name, long.name)
})

test('limit을 넘으면 가장 오래된 것부터 버린다', () => {
  const storage = createMemoryStorage()
  const store = createCustomMazeStore({ storage, limit: 2 })
  store.save({ name: 'A', maze: createPresetMaze() })
  store.save({ name: 'B', maze: createPresetMaze() })
  store.save({ name: 'C', maze: createPresetMaze() })

  assert.deepEqual(
    store.list().map((e) => e.name),
    ['C', 'B'],
  )
})

test('list()가 돌려준 값을 고쳐도 저장소는 오염되지 않는다', () => {
  const { store } = storeWith()
  const entry = store.save({ name: '원본', maze: createPresetMaze() })

  const copy = store.list()[0]
  copy.name = '바꿔치기'
  copy.maze.grid[0] = 'ffff'
  copy.maze.start.row = 99

  assert.equal(store.get(entry.id).name, '원본')
  assert.notEqual(store.get(entry.id).maze.grid[0], 'ffff')
  assert.equal(store.get(entry.id).maze.start.row, 0)
})

// ---------------------------------------------------------------------------
// 영속성
// ---------------------------------------------------------------------------

test('같은 저장소로 다시 만들면 목록이 남아 있다 (새로고침 시나리오)', () => {
  const storage = createMemoryStorage()
  const first = createCustomMazeStore({ storage })
  const source = createPresetMaze()
  source.toggleWall(2, 2, 'N')
  first.save({ name: '유지되는 미로', maze: source })

  const reopened = createCustomMazeStore({ storage })
  assert.equal(reopened.size, 1)
  assert.equal(reopened.list()[0].name, '유지되는 미로')
  assert.deepEqual(serializeMaze(reopened.getMaze(reopened.list()[0].id)), serializeMaze(source))
})

test('스펙 4-5의 키를 쓴다', () => {
  const storage = createMemoryStorage()
  createCustomMazeStore({ storage }).save({ name: 'x', maze: createPresetMaze() })
  assert.ok(storage.getItem(CUSTOM_MAZES_KEY), `${CUSTOM_MAZES_KEY} 키에 저장되어야 한다`)
})

test('storage가 없으면 메모리로만 동작하고 그 사실을 알린다', () => {
  const store = createCustomMazeStore({ storage: null })
  assert.equal(store.isPersistent, false)
  const entry = store.save({ name: '세션 전용', maze: createPresetMaze() })
  assert.equal(store.get(entry.id).name, '세션 전용')
})

test('Node 환경에는 localStorage가 없으므로 getSafeLocalStorage가 null을 준다', () => {
  // 이 단정이 곧 "테스트는 반드시 storage를 주입해야 한다"는 이유다.
  assert.equal(typeof globalThis.localStorage, 'undefined')
  assert.equal(getSafeLocalStorage(), null)
})

// ---------------------------------------------------------------------------
// 손상된 데이터 / 저장 실패
// ---------------------------------------------------------------------------

test('JSON이 깨져 있어도 던지지 않고 빈 목록으로 시작한다', () => {
  const { store } = storeWith({ [CUSTOM_MAZES_KEY]: '{이건 JSON이 아니다' })
  assert.equal(store.size, 0)
  assert.ok(store.droppedOnLoad > 0)
})

test('배열이 아닌 값도 조용히 버린다', () => {
  assert.equal(storeWith({ [CUSTOM_MAZES_KEY]: '{"a":1}' }).store.size, 0)
  assert.equal(storeWith({ [CUSTOM_MAZES_KEY]: 'null' }).store.size, 0)
})

test('미로 데이터가 손상된 항목만 골라 버리고 나머지는 살린다', () => {
  const good = { id: 'good', name: '정상', createdAt: 1, updatedAt: 1, maze: serializeMaze(createPresetMaze()) }
  const brokenGrid = { ...good, id: 'broken', name: '깨진 미로', maze: { ...good.maze, grid: ['zz', 'zz'] } }
  const noMaze = { id: 'empty', name: '미로 없음', createdAt: 1, updatedAt: 1 }
  const noId = { name: 'id 없음', maze: good.maze }

  const { store } = storeWith({
    [CUSTOM_MAZES_KEY]: JSON.stringify([brokenGrid, good, noMaze, noId]),
  })

  assert.deepEqual(
    store.list().map((entry) => entry.id),
    ['good'],
  )
  assert.equal(store.droppedOnLoad, 3)
})

test('외곽 경계가 열린 미로는 불러오지 않는다 (센서·충돌이 어긋나는 미로)', () => {
  const serialized = serializeMaze(createPresetMaze())
  const opened = serialized.grid.slice()
  // (0,0)의 북쪽 벽 비트(N=1)를 꺼서 외곽을 열어버린다.
  const firstCell = Number.parseInt(opened[0][0], 16) & ~1
  opened[0] = firstCell.toString(16) + opened[0].slice(1)

  const { store } = storeWith({
    [CUSTOM_MAZES_KEY]: JSON.stringify([
      { id: 'leaky', name: '외곽 열림', createdAt: 1, updatedAt: 1, maze: { ...serialized, grid: opened } },
    ]),
  })
  assert.equal(store.size, 0)
})

test('id가 겹치는 항목은 하나만 남긴다', () => {
  const maze = serializeMaze(createPresetMaze())
  const { store } = storeWith({
    [CUSTOM_MAZES_KEY]: JSON.stringify([
      { id: 'dup', name: '먼저', createdAt: 1, updatedAt: 1, maze },
      { id: 'dup', name: '나중', createdAt: 2, updatedAt: 2, maze },
    ]),
  })
  assert.equal(store.size, 1)
  assert.equal(store.list()[0].name, '먼저')
})

test('저장 공간이 꽉 차면 목록을 되돌리고 CustomMazeStoreError를 던진다', () => {
  const storage = createMemoryStorage()
  const store = createCustomMazeStore({ storage })
  store.save({ name: '먼저 저장된 것', maze: createPresetMaze() })

  storage.setItem = () => {
    const error = new Error('quota')
    error.name = 'QuotaExceededError'
    throw error
  }

  assert.throws(() => store.save({ name: '실패할 저장', maze: createPresetMaze() }), CustomMazeStoreError)
  // 목록이 반쯤 바뀐 상태로 남으면 화면과 저장소가 어긋난다.
  assert.equal(store.size, 1)
  assert.deepEqual(
    store.list().map((e) => e.name),
    ['먼저 저장된 것'],
  )
})

test('읽기 자체가 던지는 저장소에서도 생성이 성공한다 (부팅을 막지 않는다)', () => {
  const hostile = {
    getItem() {
      throw new Error('SecurityError')
    },
    setItem() {
      throw new Error('SecurityError')
    },
    removeItem() {},
  }

  let store
  assert.doesNotThrow(() => {
    store = createCustomMazeStore({ storage: hostile })
  })
  assert.equal(store.size, 0)
  assert.throws(() => store.save({ name: 'x', maze: createPresetMaze() }), CustomMazeStoreError)
})

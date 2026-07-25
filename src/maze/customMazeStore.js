/**
 * 사용자가 편집해 저장한 미로 목록 (스펙 4-5의 `roverlab.customMazes.v1`).
 *
 * ## 이 파일이 이 프로젝트의 첫 localStorage 사용처다
 * 그래서 아래 세 가지를 처음부터 갖춘다.
 *
 * 1. **저장소를 주입받는다.** Node 테스트 환경에는 `localStorage`가 아예 없다
 *    (`typeof localStorage === 'undefined'`). RunHistory의 `createSessionRunHistoryStore`와 같은
 *    방식으로 storage를 인자로 받아, 테스트는 `createMemoryStorage()`를 넣는다.
 * 2. **부팅 시 절대 던지지 않는다.** 이 저장소 생성은 `mountSimulatorPage` 안에서 일어나고,
 *    거기서 예외가 나면 main.js의 showFatalError가 배너를 띄우며 시뮬레이터가 통째로 안 뜬다.
 *    그래서 읽기 경로는 손상된 데이터를 조용히 버리고 빈 목록으로 시작한다.
 * 3. **쓰기 실패는 알린다.** 사파리 프라이빗 모드나 용량 초과에서 `setItem`이 던진다. 이때는
 *    조용히 넘기면 "저장했다고 생각했는데 사라지는" 최악의 경험이 되므로, 목록을 원래대로
 *    되돌린 뒤 `CustomMazeStoreError`를 던져 UI가 문구로 알리게 한다.
 *
 * ## 조회는 폴백하지 않는다
 * `mazeCatalog.getPresetById`는 모르는 id에 `PRESETS[0]`을 돌려준다. 같은 패턴을 여기 쓰면
 * 삭제된 미로를 불러올 때 **에러 없이 6x6 연습용 미로가 뜬다.** 그래서 `get`/`getMaze`는
 * 반드시 `null`을 반환하고, 호출부가 명시적으로 처리한다.
 */

import { deserializeMaze, serializeMaze } from './mazeSerializer.js'

export const CUSTOM_MAZES_KEY = 'roverlab.customMazes.v1'

/** 저장 가능한 최대 개수. 넘치면 가장 오래된 것부터 버린다(용량 폭주 방지). */
export const DEFAULT_CUSTOM_MAZE_LIMIT = 20

export const MAX_CUSTOM_MAZE_NAME_LENGTH = 40

export class CustomMazeStoreError extends Error {
  constructor(message, options) {
    super(message, options)
    this.name = 'CustomMazeStoreError'
  }
}

/** localStorage와 같은 인터페이스의 인메모리 저장소 (테스트/폴백용). */
export function createMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial))
  return {
    getItem(key) {
      return map.has(key) ? map.get(key) : null
    },
    setItem(key, value) {
      map.set(key, String(value))
    },
    removeItem(key) {
      map.delete(key)
    },
  }
}

/**
 * 실제 브라우저 localStorage를 "쓸 수 있으면" 돌려준다.
 *
 * 접근 자체가 던지는 환경이 있다(서드파티 쿠키 차단, 사파리 프라이빗 모드의 일부 버전).
 * 그런 곳에서 `localStorage`를 참조하는 순간 SecurityError가 나므로 probe까지 해본다.
 * 쓸 수 없으면 null - 호출부는 인메모리로 폴백하고 "이번 세션만 유지된다"고 알리면 된다.
 */
export function getSafeLocalStorage() {
  try {
    const storage = globalThis.localStorage
    if (!storage) return null
    const probeKey = '__roverlab_probe__'
    storage.setItem(probeKey, '1')
    storage.removeItem(probeKey)
    return storage
  } catch {
    return null
  }
}

function randomId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `maze-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

function normalizeName(name, fallback = '내 미로') {
  const text = typeof name === 'string' ? name.trim() : ''
  if (!text) return fallback
  return text.slice(0, MAX_CUSTOM_MAZE_NAME_LENGTH)
}

/** 밖으로 내보내는 복사본. 호출자가 수정해도 저장소 상태가 오염되지 않는다. */
function cloneEntry(entry) {
  return {
    id: entry.id,
    name: entry.name,
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
    maze: {
      ...entry.maze,
      start: { ...entry.maze.start },
      goal: { ...entry.maze.goal },
      grid: entry.maze.grid.slice(),
    },
  }
}

/**
 * 저장된 항목 하나가 쓸 만한지 검사한다.
 * 미로 자체는 `deserializeMaze`(스키마/범위/대칭성/외곽 경계 전부 검사)에 태운다 - 여기를
 * 통과하지 못한 미로를 로드하면 "벽이 군데군데 사라진 미로"로 주행이 돌아가 원인 추적이 어렵다.
 */
function isUsableEntry(entry) {
  if (!entry || typeof entry !== 'object') return false
  if (typeof entry.id !== 'string' || entry.id === '') return false
  if (typeof entry.name !== 'string') return false
  try {
    deserializeMaze(entry.maze)
    return true
  } catch {
    return false
  }
}

/**
 * @param {{storage?: {getItem:Function, setItem:Function, removeItem:Function}|null,
 *          key?: string, limit?: number, now?: () => number}} options
 *   storage가 null이면 이번 세션 메모리에만 유지된다(isPersistent === false).
 */
export function createCustomMazeStore({
  storage = null,
  key = CUSTOM_MAZES_KEY,
  limit = DEFAULT_CUSTOM_MAZE_LIMIT,
  now = Date.now,
} = {}) {
  /** @type {{id:string, name:string, createdAt:number, updatedAt:number, maze:object}[]} 최신 항목이 앞에 온다. */
  let entries = []
  /** 로드 중에 버린 항목 수. UI가 "N개를 불러올 수 없어 버렸습니다"로 알릴 수 있게 남긴다. */
  let droppedOnLoad = 0

  function readRaw() {
    if (!storage) return null
    try {
      return storage.getItem(key)
    } catch {
      // 읽기 자체가 던지는 환경. 여기서 새어나가면 시뮬레이터가 통째로 안 뜬다.
      return null
    }
  }

  function load() {
    const raw = readRaw()
    if (!raw) return

    let parsed = null
    try {
      parsed = JSON.parse(raw)
    } catch {
      // 손상된 값은 조용히 버린다. 지우지는 않는다 - 다음 저장 때 덮어써진다.
      droppedOnLoad = 1
      return
    }

    if (!Array.isArray(parsed)) {
      droppedOnLoad = 1
      return
    }

    const seen = new Set()
    const usable = []
    for (const item of parsed) {
      if (!isUsableEntry(item) || seen.has(item.id)) {
        droppedOnLoad += 1
        continue
      }
      seen.add(item.id)
      usable.push({
        id: item.id,
        name: normalizeName(item.name),
        createdAt: Number.isFinite(item.createdAt) ? item.createdAt : now(),
        updatedAt: Number.isFinite(item.updatedAt) ? item.updatedAt : now(),
        maze: item.maze,
      })
    }
    entries = usable.slice(0, limit)
  }

  /** 목록을 저장한다. 실패하면 CustomMazeStoreError를 던진다(호출부가 롤백 후 UI에 알린다). */
  function persist() {
    if (!storage) return
    try {
      storage.setItem(key, JSON.stringify(entries))
    } catch (error) {
      throw new CustomMazeStoreError(
        '미로를 저장할 수 없습니다. 브라우저 저장 공간이 꽉 찼거나 시크릿 모드일 수 있습니다.',
        { cause: error },
      )
    }
  }

  /** entries를 next로 바꾸고 저장한다. 저장이 실패하면 원래 목록으로 되돌린 뒤 던진다. */
  function commit(next) {
    const previous = entries
    entries = next
    try {
      persist()
    } catch (error) {
      entries = previous
      throw error
    }
  }

  load()

  return {
    /** 최신순 복사본. */
    list() {
      return entries.map(cloneEntry)
    },

    /** id로 하나. **없으면 null** - 다른 미로로 조용히 대체하지 않는다. */
    get(id) {
      const found = entries.find((entry) => entry.id === id)
      return found ? cloneEntry(found) : null
    },

    /** id로 Maze 인스턴스를 복원한다. 없거나 복원할 수 없으면 null. */
    getMaze(id) {
      const found = entries.find((entry) => entry.id === id)
      if (!found) return null
      try {
        return deserializeMaze(found.maze)
      } catch {
        return null
      }
    },

    /**
     * 현재 미로를 새 항목으로 저장한다.
     * @param {{name?: string, maze: import('./Maze.js').Maze}} input
     * @returns {object} 저장된 항목(복사본)
     * @throws {CustomMazeStoreError} 저장 공간 문제로 영속화에 실패하면
     */
    save({ name, maze } = {}) {
      const serialized = serializeMaze(maze)
      // 저장 직후 불러오기가 실패하는 미로를 남기지 않는다(왕복 검증).
      deserializeMaze(serialized)

      const timestamp = now()
      const entry = {
        id: randomId(),
        name: normalizeName(name),
        createdAt: timestamp,
        updatedAt: timestamp,
        maze: serialized,
      }

      commit([entry, ...entries].slice(0, limit))
      return cloneEntry(entry)
    },

    /** 이름만 바꾼다. 없는 id면 null. */
    rename(id, name) {
      const index = entries.findIndex((entry) => entry.id === id)
      if (index < 0) return null

      const renamed = { ...entries[index], name: normalizeName(name, entries[index].name), updatedAt: now() }
      const next = entries.slice()
      next[index] = renamed
      commit(next)
      return cloneEntry(renamed)
    },

    /** id로 하나 제거. 제거했으면 true. */
    remove(id) {
      const next = entries.filter((entry) => entry.id !== id)
      if (next.length === entries.length) return false
      commit(next)
      return true
    },

    clear() {
      commit([])
    },

    get size() {
      return entries.length
    },

    /** 새로고침 후에도 남는 저장소인지. false면 UI가 "이번 세션만 유지됩니다"로 알린다. */
    get isPersistent() {
      return Boolean(storage)
    },

    /** 로드 중 버린 손상 항목 수. */
    get droppedOnLoad() {
      return droppedOnLoad
    },
  }
}

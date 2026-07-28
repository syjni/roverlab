import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createMemoryStorage } from '../src/history/safeStorage.js'
import {
  createUiSettingsStore,
  resolveRestoredMazeMode,
  clampSliderValue,
  UI_SETTINGS_KEY,
  UI_SETTINGS_KEY_V1,
  UI_SETTINGS_VERSION,
  DEFAULT_SENSOR_CONFIG,
  normalizeSensorConfig,
} from '../src/ui/uiSettingsStore.js'

test('storage가 null이면(사용 불가 환경) load는 null, save는 false를 돌려준다 - 던지지 않는다', () => {
  const store = createUiSettingsStore({ storage: null })
  assert.equal(store.load(), null)
  assert.equal(store.save({ mazeMode: 'preset' }), false)
  assert.equal(store.isPersistent, false)
})

test('저장한 설정을 그대로 불러온다', () => {
  const store = createUiSettingsStore({ storage: createMemoryStorage() })
  const settings = { mazeMode: 'random', sizeId: 'medium', carRatioId: '16:9' }

  assert.equal(store.save(settings), true)
  assert.deepEqual(store.load(), settings)
  assert.equal(store.isPersistent, true)
})

test('손상된 JSON은 조용히 버리고 null을 돌려준다(부팅 경로에서 던지지 않는다)', () => {
  const storage = createMemoryStorage({ [UI_SETTINGS_KEY]: '{not-json' })
  const store = createUiSettingsStore({ storage })
  assert.equal(store.load(), null)
})

test('배열이나 객체가 아닌 값이 저장돼 있으면 null을 돌려준다', () => {
  const storeArray = createUiSettingsStore({ storage: createMemoryStorage({ [UI_SETTINGS_KEY]: '[1,2,3]' }) })
  assert.equal(storeArray.load(), null)

  const storeNumber = createUiSettingsStore({ storage: createMemoryStorage({ [UI_SETTINGS_KEY]: '42' }) })
  assert.equal(storeNumber.load(), null)
})

test('읽기 자체가 던지는 storage에서도 load()는 조용히 null을 돌려준다', () => {
  const throwingStorage = {
    getItem() {
      throw new Error('boom')
    },
  }
  const store = createUiSettingsStore({ storage: throwingStorage })
  assert.doesNotThrow(() => store.load())
  assert.equal(store.load(), null)
})

test('쓰기가 던지는 storage에서도 save()는 던지지 않고 false를 돌려준다', () => {
  const throwingStorage = {
    getItem() {
      return null
    },
    setItem() {
      throw new Error('quota exceeded')
    },
  }
  const store = createUiSettingsStore({ storage: throwingStorage })
  assert.doesNotThrow(() => store.save({ mazeMode: 'preset' }))
  assert.equal(store.save({ mazeMode: 'preset' }), false)
})

/*
 * resolveRestoredMazeMode - 이 파일의 핵심 테스트.
 *
 * 저장된 모드가 'custom'인데 그 미로가 삭제된 상태로 부팅하면, 이 폴백이 없을 경우 복원 코드가
 * null 미로를 그대로 로드하려다 던지고 - 부팅 중 예외라 시뮬레이터 전체가 안 뜬다(uiSettingsStore.js
 * 상단 설명 참고). hasCustomMaze=false일 때 defaultMode로 내려앉는 것이 이 함수의 존재 이유다.
 */
const normalizeMazeMode = (mode) => (['preset', 'random', 'custom'].includes(mode) ? mode : 'preset')

test('custom 모드인데 저장 미로가 없으면(hasCustomMaze=false) 기본 모드로 폴백한다', () => {
  assert.equal(
    resolveRestoredMazeMode('custom', { hasCustomMaze: false, normalizeMazeMode, defaultMode: 'preset' }),
    'preset',
  )
})

test('custom 모드이고 저장 미로가 실제로 있으면(hasCustomMaze=true) custom을 유지한다', () => {
  assert.equal(
    resolveRestoredMazeMode('custom', { hasCustomMaze: true, normalizeMazeMode, defaultMode: 'preset' }),
    'custom',
  )
})

test('preset/random 모드는 hasCustomMaze와 무관하게 그대로 유지된다', () => {
  assert.equal(resolveRestoredMazeMode('preset', { hasCustomMaze: false, normalizeMazeMode, defaultMode: 'preset' }), 'preset')
  assert.equal(resolveRestoredMazeMode('random', { hasCustomMaze: false, normalizeMazeMode, defaultMode: 'preset' }), 'random')
})

test('모르는 모드 문자열은 normalizeMazeMode의 폴백을 그대로 따른다', () => {
  assert.equal(
    resolveRestoredMazeMode('labyrinth', { hasCustomMaze: false, normalizeMazeMode, defaultMode: 'preset' }),
    'preset',
  )
})

test('clampSliderValue: 범위 밖 값은 min/max로 눌러 담는다', () => {
  assert.equal(clampSliderValue(5, { min: 0.5, max: 1.5 }), 1.5)
  assert.equal(clampSliderValue(-1, { min: 0.5, max: 1.5 }), 0.5)
  assert.equal(clampSliderValue(1.2, { min: 0.5, max: 1.5 }), 1.2)
})

test('clampSliderValue: 숫자가 아니면 null을 돌려준다(호출부가 현재 값을 유지한다)', () => {
  assert.equal(clampSliderValue('abc', { min: 0.5, max: 1.5 }), null)
  assert.equal(clampSliderValue(undefined, { min: 0.5, max: 1.5 }), null)
  assert.equal(clampSliderValue(NaN, { min: 0.5, max: 1.5 }), null)
  assert.equal(clampSliderValue(null, { min: 0.5, max: 1.5 }), null)
})

test('clampSliderValue: 문자열 숫자는 변환해서 clamp한다("1.5" 같은 slider.value 형태)', () => {
  assert.equal(clampSliderValue('1.5', { min: 0.5, max: 1.5 }), 1.5)
  assert.equal(clampSliderValue('0.05', { min: 0.5, max: 1.5 }), 0.5)
})

// ---------------------------------------------------------------------------
// 4-11: v1 -> v2 마이그레이션 (PRD 8-1). RunHistory의 RUN_RESULT_VERSION(레코드 내부 버전
// 필드만 올림)과 달리, 이건 로컬스토리지 키 자체를 roverlab.settings.v1 -> v2로 바꾼다.
// ---------------------------------------------------------------------------

test('v1 키만 있으면 읽을 때 v2로 승격되고, v1 키는 삭제된다(일회성)', () => {
  const storage = createMemoryStorage({
    [UI_SETTINGS_KEY_V1]: JSON.stringify({ mazeMode: 'random', sizeId: 'medium', carRatioId: '16:9' }),
  })
  const store = createUiSettingsStore({ storage })

  const loaded = store.load()
  assert.equal(loaded.mazeMode, 'random')
  assert.equal(loaded.sizeId, 'medium')
  assert.equal(loaded.carRatioId, '16:9')
  assert.equal(loaded.version, UI_SETTINGS_VERSION)

  // v1 키는 승격 후 사라져야 한다(일회성 마이그레이션).
  assert.equal(storage.getItem(UI_SETTINGS_KEY_V1), null)
  // v2 키에 실제로 저장돼 있어야 다음 부팅부터는 마이그레이션을 다시 타지 않는다.
  assert.ok(storage.getItem(UI_SETTINGS_KEY))
})

test('v1 -> v2 승격 시 sensorConfig가 없던 v1 레코드에도 "전부 켜진" 기본 sensorConfig가 채워진다 (센서가 전부 꺼진 채 복원되는 사고 방지)', () => {
  const storage = createMemoryStorage({
    [UI_SETTINGS_KEY_V1]: JSON.stringify({ carRatioId: '3:2' }), // sensorConfig 필드 자체가 없다
  })
  const store = createUiSettingsStore({ storage })

  const loaded = store.load()
  assert.deepEqual(loaded.sensorConfig, DEFAULT_SENSOR_CONFIG)
  assert.equal(
    Object.values(loaded.sensorConfig).every((s) => s.enabled === true),
    true,
    '승격된 기록의 센서가 하나라도 꺼진 채로 복원되면 안 된다',
  )
})

test('v2 키가 이미 있으면 v1은 거들떠보지 않고(마이그레이션 없이) v2를 그대로 돌려준다', () => {
  const storage = createMemoryStorage({
    [UI_SETTINGS_KEY_V1]: JSON.stringify({ carRatioId: 'stale-v1-value' }),
    [UI_SETTINGS_KEY]: JSON.stringify({ carRatioId: '2:1', sensorConfig: DEFAULT_SENSOR_CONFIG }),
  })
  const store = createUiSettingsStore({ storage })

  const loaded = store.load()
  assert.equal(loaded.carRatioId, '2:1')
  // v1이 여전히 남아있어도(마이그레이션이 필요 없었으므로) 건드리지 않는다.
  assert.ok(storage.getItem(UI_SETTINGS_KEY_V1))
})

test('v1도 v2도 없으면 null이다(첫 방문과 동일하게 동작)', () => {
  const store = createUiSettingsStore({ storage: createMemoryStorage() })
  assert.equal(store.load(), null)
})

test('이미 저장된 v2 값은 정규화 없이 저장한 그대로 돌아온다(저장소의 기본 계약 유지 - 매 로드마다 값을 가공하지 않는다)', () => {
  const store = createUiSettingsStore({ storage: createMemoryStorage() })
  const settings = { mazeMode: 'random', sizeId: 'medium', carRatioId: '16:9' } // sensorConfig 없음
  store.save(settings)
  assert.deepEqual(store.load(), settings, 'v2로 직접 저장한 값은 sensorConfig가 없어도 그대로 돌아와야 한다')
})

// ---------------------------------------------------------------------------
// normalizeSensorConfig (4-11): F3/F4 UI 배선 전이라 지금은 SimulatorPage가 저장/복원 왕복에만
// 쓰지만, 화이트리스트 정규화 자체는 독립적으로 검증한다.
// ---------------------------------------------------------------------------

test('normalizeSensorConfig: null/undefined를 넣으면 완전한 기본값(전부 on)을 돌려준다', () => {
  assert.deepEqual(normalizeSensorConfig(null), DEFAULT_SENSOR_CONFIG)
  assert.deepEqual(normalizeSensorConfig(undefined), DEFAULT_SENSOR_CONFIG)
})

test('normalizeSensorConfig: 일부 센서/필드만 있으면 나머지는 기본값으로 채운다', () => {
  const result = normalizeSensorConfig({ front: { angle: 5 } })
  assert.equal(result.front.angle, 5)
  assert.equal(result.front.enabled, true) // 빠진 필드는 기본값(on)
  assert.deepEqual(result.left, DEFAULT_SENSOR_CONFIG.left) // 아예 없는 센서는 통째로 기본값
})

test('normalizeSensorConfig: enabled가 boolean이 아니면(0, undefined, "false" 등) 기본값(true)으로 되돌린다 - "꺼짐"으로 오인하지 않는다', () => {
  const result = normalizeSensorConfig({
    front: { enabled: 0 },
    left: { enabled: 'false' },
    right: { enabled: undefined },
  })
  assert.equal(result.front.enabled, true)
  assert.equal(result.left.enabled, true)
  assert.equal(result.right.enabled, true)
})

test('normalizeSensorConfig: 명시적으로 enabled:false인 센서는 존중한다(정규화가 사용자의 실제 선택까지 지우면 안 된다)', () => {
  // front는 F4(4-12)부터 절대 끌 수 없다는 별도 규칙이 생겼으므로(아래 테스트), 이 "일반적인
  // off 존중" 검증은 그 규칙의 적용을 받지 않는 다른 센서(rear)로 확인한다.
  const result = normalizeSensorConfig({ rear: { enabled: false } })
  assert.equal(result.rear.enabled, false)
})

// F4(4-12): front는 예제 알고리즘 전부가 의존하므로 어떤 입력을 줘도 절대 꺼지지 않는다
// (PRD 6-3) - 이건 위 "off 존중" 원칙보다 우선하는 도메인 불변식이라 이 테스트가 옳다.
test('normalizeSensorConfig(4-12): front는 enabled:false를 줘도 항상 true로 강제된다', () => {
  const result = normalizeSensorConfig({ front: { enabled: false } })
  assert.equal(result.front.enabled, true)
})

test('normalizeSensorConfig: 알 수 없는 센서 키/필드는 조용히 버린다', () => {
  const result = normalizeSensorConfig({ front: { angle: 1, madeUpField: 'x' }, madeUpSensor: { angle: 1 } })
  assert.equal(result.madeUpSensor, undefined)
  assert.equal(result.front.madeUpField, undefined)
})

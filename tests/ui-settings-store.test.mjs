import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createMemoryStorage } from '../src/history/safeStorage.js'
import {
  createUiSettingsStore,
  resolveRestoredMazeMode,
  clampSliderValue,
  UI_SETTINGS_KEY,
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

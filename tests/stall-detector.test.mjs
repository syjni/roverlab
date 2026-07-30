import test from 'node:test'
import assert from 'node:assert/strict'

import { StallDetector } from '../src/game/stallDetector.js'

const base = { x: 30, y: 30, cellSize: 60, autopilotEnabled: true, running: true, dtMs: 500 }

function observeMany(detector, frames) {
  let result
  for (const frame of frames) result = detector.observe({ ...base, ...frame })
  return result
}

test('반복 회전은 같은 셀·방향 패턴이 시간창 안에서 반복되면 감지한다', () => {
  const detector = new StallDetector()
  const result = observeMany(detector, [
    { angle: 0 }, { angle: Math.PI / 2 }, { angle: Math.PI }, { angle: Math.PI * 1.5 },
    { angle: 0 }, { angle: Math.PI / 2 }, { angle: Math.PI }, { angle: Math.PI * 1.5 },
  ])

  assert.equal(result.stalled, true)
  assert.equal(result.notify, true)
  assert.equal(detector.observe({ ...base, angle: 0 }).notify, false)
  assert.equal(detector.consumeNotification(), false)
})

test('정상 직진은 셀 좌표가 바뀌므로 감지하지 않는다', () => {
  const detector = new StallDetector()
  const result = observeMany(detector, Array.from({ length: 12 }, (_, i) => ({ x: 30 + i * 8, angle: 0 })))
  assert.equal(result.stalled, false)
})

test('정상 코너링은 방향이 바뀌어도 이동량이 충분하면 감지하지 않는다', () => {
  const detector = new StallDetector()
  const frames = [
    ...Array.from({ length: 5 }, (_, i) => ({ x: 30 + i * 12, angle: 0 })),
    ...Array.from({ length: 5 }, (_, i) => ({ x: 90, y: 30 + i * 12, angle: Math.PI / 2 })),
  ]
  assert.equal(observeMany(detector, frames).stalled, false)
})

test('잠깐 멈춤은 제한 시간과 반복 횟수를 채우기 전에는 감지하지 않는다', () => {
  const detector = new StallDetector()
  const result = observeMany(detector, [{ angle: 0 }, { angle: 0 }, { angle: 0 }, { angle: 0 }])
  assert.equal(result.stalled, false)
})

test('자동주행이 아니거나 주행 중이 아니면 감지하지 않는다', () => {
  const detector = new StallDetector()
  const result = observeMany(detector, Array.from({ length: 10 }, (_, i) => ({ angle: (i % 4) * Math.PI / 2, autopilotEnabled: false })))
  assert.equal(result.stalled, false)
  assert.equal(detector.observe({ ...base, angle: 0, running: false }).stalled, false)
})

test('reset은 기록과 한 번만 알림 상태를 함께 초기화한다', () => {
  const detector = new StallDetector()
  const frames = [0, 1, 2, 3, 0, 1, 2, 3].map((index) => ({ angle: index * Math.PI / 2 }))
  assert.equal(observeMany(detector, frames).notify, true)
  detector.reset()
  assert.equal(observeMany(detector, frames).notify, true)
})

test('빈 입력과 잘못된 좌표는 예외 없이 안전하게 무시한다', () => {
  const detector = new StallDetector()
  assert.doesNotThrow(() => detector.observe())
  assert.deepEqual(detector.observe(), { stalled: false, notify: false })
  assert.equal(detector.observe({ ...base, x: NaN, angle: Infinity }).stalled, false)
  assert.equal(detector.observe({ ...base, cellSize: 0 }).stalled, false)
})

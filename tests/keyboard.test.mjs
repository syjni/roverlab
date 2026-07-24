import test from 'node:test'
import assert from 'node:assert/strict'

import { createKeyboardInput, isKeyboardControlTarget } from '../src/input/keyboard.js'

function createFakeTarget() {
  const listeners = new Map()
  return {
    addEventListener(type, listener) {
      listeners.set(type, listener)
    },
    removeEventListener(type) {
      listeners.delete(type)
    },
    dispatch(type, event) {
      listeners.get(type)?.(event)
    },
  }
}

test('keyboard: 폼 컨트롤의 방향키 기본 동작을 가로채지 않는다', () => {
  const target = createFakeTarget()
  const keyboard = createKeyboardInput(target)
  let prevented = false

  target.dispatch('keydown', {
    code: 'ArrowRight',
    target: { closest: () => ({ tagName: 'INPUT' }) },
    preventDefault: () => {
      prevented = true
    },
  })

  assert.equal(keyboard.getState().right, false)
  assert.equal(prevented, false)
})

test('keyboard: 일반 화면의 방향키는 기존 수동주행 상태를 갱신한다', () => {
  const target = createFakeTarget()
  const keyboard = createKeyboardInput(target)
  const pageTarget = { closest: () => null }
  let prevented = 0
  const event = {
    code: 'ArrowUp',
    target: pageTarget,
    preventDefault: () => {
      prevented++
    },
  }

  target.dispatch('keydown', event)
  assert.equal(keyboard.getState().forward, true)

  target.dispatch('keyup', event)
  assert.equal(keyboard.getState().forward, false)
  assert.equal(prevented, 2)
})

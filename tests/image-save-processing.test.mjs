import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import { RUN_STATUS } from '../src/game/RunManager.js'
import { createImageCaptureState } from '../src/ui/imageCaptureState.js'
import {
  formatImageSaveFailure,
  formatImageSaveSuccess,
  syncImageSaveUi,
} from '../src/ui/imageSaveUi.js'

const simulatorSource = readFileSync(new URL('../src/ui/SimulatorPage.js', import.meta.url), 'utf8')

function fakeButton() {
  return {
    disabled: false,
    title: '',
    attributes: {},
    setAttribute(name, value) {
      this.attributes[name] = value
    },
  }
}

test('capture processing locks the save button and exposes busy state', () => {
  const state = createImageCaptureState()
  const button = fakeButton()
  const help = { textContent: '' }
  state.sync(RUN_STATUS.PAUSED)
  assert.ok(state.begin())

  syncImageSaveUi(button, RUN_STATUS.PAUSED, {
    helpElement: help,
    processing: state.getSnapshot().processing,
  })

  assert.equal(button.disabled, true)
  assert.equal(button.attributes['aria-busy'], 'true')
  assert.match(button.attributes['aria-label'], /처리 중/)
  assert.match(help.textContent, /캡처/)
})

test('success and failure messages include the selected scope and outcome', () => {
  const success = formatImageSaveSuccess('maze-dashboard', 'roverlab-maze-dashboard.png')
  assert.match(success, /미로 \+ 계기판/)
  assert.match(success, /저장이 완료/)
  assert.match(success, /roverlab-maze-dashboard\.png/)

  const failure = formatImageSaveFailure('dashboard', new Error('Canvas memory limit'))
  assert.match(failure, /계기판만/)
  assert.match(failure, /실패/)
  assert.match(failure, /Canvas memory limit/)
})

test('rapid duplicate starts produce only one active capture token', () => {
  const state = createImageCaptureState()
  state.sync(RUN_STATUS.FINISHED)

  const first = state.begin()
  const duplicate = state.begin()
  assert.ok(first)
  assert.equal(duplicate, null)
  assert.equal(state.getSnapshot().processing, true)

  assert.match(simulatorSource, /const captureToken = imageCaptureState\.begin\(\)/)
  assert.match(simulatorSource, /if \(!captureToken\) return/)
  assert.ok(
    simulatorSource.indexOf('processing: true') < simulatorSource.indexOf('await imageCaptureService.capture(scope)'),
    'the button must lock before async capture begins',
  )
})

test('a failed capture unlocks the state and can be retried', () => {
  const state = createImageCaptureState()
  const button = fakeButton()
  const help = { textContent: '' }
  state.sync(RUN_STATUS.PAUSED)

  const failedToken = state.begin()
  assert.equal(state.fail(failedToken), true)
  assert.equal(state.getSnapshot().processing, false)
  assert.equal(state.getSnapshot().canStart, true)

  syncImageSaveUi(button, RUN_STATUS.PAUSED, {
    helpElement: help,
    message: formatImageSaveFailure('maze', new Error('empty PNG blob')),
  })
  assert.equal(button.disabled, false)
  assert.equal(button.attributes['aria-busy'], 'false')
  assert.match(help.textContent, /미로만/)
  assert.match(help.textContent, /empty PNG blob/)

  const retryToken = state.begin()
  assert.ok(retryToken)
  assert.notEqual(retryToken, failedToken)
})
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { RUN_STATUS } from '../src/game/RunManager.js'
import { captureMazeCanvas, getImageSaveUiState } from '../src/ui/imageSaveUi.js'

const root = fileURLToPath(new URL('..', import.meta.url))
const simulatorPage = readFileSync(`${root}/src/ui/SimulatorPage.js`, 'utf8')

function fakeCanvas(result = { type: 'image/png' }) {
  const calls = []
  return {
    width: 1600,
    height: 900,
    calls,
    toBlob(callback, mimeType) {
      calls.push({ mimeType, width: this.width, height: this.height })
      callback(result)
    },
  }
}

test('captureMazeCanvas requests a PNG Blob at the Canvas backing-store size', async () => {
  const canvas = fakeCanvas()
  const blob = await captureMazeCanvas(canvas)

  assert.deepEqual(blob, { type: 'image/png' })
  assert.deepEqual(canvas.calls, [{ mimeType: 'image/png', width: 1600, height: 900 }])
})

test('PAUSED scene capture preserves the current Canvas scene', async () => {
  const canvas = fakeCanvas({ type: 'image/png', scene: 'paused-car-sensors-trail' })
  assert.equal(getImageSaveUiState(RUN_STATUS.PAUSED).disabled, false)

  const blob = await captureMazeCanvas(canvas)
  assert.equal(blob.scene, 'paused-car-sensors-trail')
})

test('FINISHED scene capture is enabled after the final render path', async () => {
  const canvas = fakeCanvas({ type: 'image/png', scene: 'finished-final-trail' })
  assert.equal(getImageSaveUiState(RUN_STATUS.FINISHED).disabled, false)

  const blob = await captureMazeCanvas(canvas)
  assert.equal(blob.scene, 'finished-final-trail')

  const rendered = simulatorPage.indexOf('renderCar(ctx, engine.car)')
  const enabled = simulatorPage.indexOf('if (wasRunning || justEnded) updateRunUi()')
  assert.ok(rendered >= 0)
  assert.ok(enabled > rendered, 'FINISHED UI must become available after the final render')
})

test('null Blob is rejected as a failed Canvas capture', async () => {
  await assert.rejects(() => captureMazeCanvas(fakeCanvas(null)), /empty PNG blob/)
})

test('toBlob exceptions and unsupported Canvas objects are rejected', async () => {
  const throwingCanvas = {
    toBlob() {
      throw new Error('toBlob failed')
    },
  }
  await assert.rejects(() => captureMazeCanvas(throwingCanvas), /toBlob failed/)
  await assert.rejects(() => captureMazeCanvas(null), TypeError)
})

test('SimulatorPage captures the current maze canvas only after the button is enabled', () => {
  assert.match(simulatorPage, /captureMazeCanvas\(canvas\)/)
  const update = simulatorPage.indexOf('syncImageSaveUi(imageSaveBtn, status')
  const click = simulatorPage.indexOf('imageSaveBtn?.addEventListener')
  assert.ok(update >= 0)
  assert.ok(click > update)
})

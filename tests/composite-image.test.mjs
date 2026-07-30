import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import {
  COMPOSITE_IMAGE_GAP,
  COMPOSITE_MAX_HEIGHT,
  COMPOSITE_MAX_WIDTH,
  calculateCompositeLayout,
  captureAndComposePng,
  composePngBlobs,
} from '../src/ui/compositeImage.js'

const root = fileURLToPath(new URL('..', import.meta.url))
const simulatorSource = readFileSync(`${root}/src/ui/SimulatorPage.js`, 'utf8')

function fakeCanvas() {
  const drawCalls = []
  const fillCalls = []
  const canvas = {
    width: 0,
    height: 0,
    drawCalls,
    fillCalls,
    getContext() {
      return {
        fillStyle: '',
        fillRect(...args) {
          fillCalls.push(args)
        },
        drawImage(...args) {
          drawCalls.push(args)
        },
      }
    },
    toBlob(callback, type) {
      callback({ type, width: this.width, height: this.height })
    },
  }
  return canvas
}

test('maze is drawn left and dashboard right with the configured gap', async () => {
  const canvas = fakeCanvas()
  const images = {
    maze: { id: 'maze', width: 1600, height: 900, close() {} },
    dashboard: { id: 'dashboard', width: 400, height: 900, close() {} },
  }
  const blob = await composePngBlobs({ id: 'maze' }, { id: 'dashboard' }, {
    decode: async (blob) => images[blob.id],
    canvasFactory: () => canvas,
  })

  assert.equal(blob.type, 'image/png')
  assert.deepEqual(canvas.fillCalls, [[0, 0, canvas.width, canvas.height]])
  assert.equal(canvas.drawCalls.length, 2)
  assert.equal(canvas.drawCalls[0][0].id, 'maze')
  assert.equal(canvas.drawCalls[0][1], 0)
  assert.equal(canvas.drawCalls[1][0].id, 'dashboard')
  assert.equal(canvas.drawCalls[1][1], canvas.drawCalls[0][3] + COMPOSITE_IMAGE_GAP)
})

test('both images preserve their original aspect ratio', () => {
  const layout = calculateCompositeLayout(
    { width: 1920, height: 1080 },
    { width: 480, height: 1200 },
  )
  assert.ok(Math.abs(layout.maze.width / layout.maze.height - 1920 / 1080) < 1e-12)
  assert.ok(Math.abs(layout.dashboard.width / layout.dashboard.height - 480 / 1200) < 1e-12)
  assert.equal(layout.maze.x, 0)
  assert.equal(layout.dashboard.x, layout.maze.width + COMPOSITE_IMAGE_GAP)
})

test('oversized captures are scaled within the maximum output dimensions', () => {
  const layout = calculateCompositeLayout(
    { width: 12000, height: 9000 },
    { width: 5000, height: 14000 },
  )
  assert.ok(layout.scale < 1)
  assert.ok(layout.width <= COMPOSITE_MAX_WIDTH)
  assert.ok(layout.height <= COMPOSITE_MAX_HEIGHT)
  assert.ok(layout.dashboard.x + layout.dashboard.width <= COMPOSITE_MAX_WIDTH + 1e-9)
})

test('if either capture fails the combined capture fails without composing a partial image', async () => {
  let composeCalls = 0
  await assert.rejects(
    () => captureAndComposePng({
      captureMaze: async () => ({ type: 'image/png' }),
      captureDashboard: async () => { throw new Error('dashboard capture failed') },
      compose: async () => { composeCalls += 1 },
    }),
    /dashboard capture failed/,
  )
  assert.equal(composeCalls, 0)
  assert.match(simulatorSource, /imageCaptureService\.capture\(scope\)/)
  assert.match(simulatorSource, /formatImageSaveFailure\(scope, error\)/)
})

test('a decode failure closes the successfully decoded counterpart', async () => {
  let closed = 0
  await assert.rejects(
    () => composePngBlobs({ id: 'maze' }, { id: 'dashboard' }, {
      decode: async (blob) => {
        if (blob.id === 'dashboard') throw new Error('decode failed')
        return { width: 100, height: 100, close: () => { closed += 1 } }
      },
      canvasFactory: fakeCanvas,
    }),
    /decode failed/,
  )
  assert.equal(closed, 1)
})
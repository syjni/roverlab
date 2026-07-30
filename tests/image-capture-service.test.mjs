import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import {
  IMAGE_CAPTURE_SCOPE,
  createImageCaptureService,
  normalizeImageCaptureScope,
} from '../src/ui/imageCaptureService.js'

const root = fileURLToPath(new URL('..', import.meta.url))
const simulatorSource = readFileSync(`${root}/src/ui/SimulatorPage.js`, 'utf8')
const png = (label) => new Blob([label], { type: 'image/png' })

function createHarness() {
  const calls = []
  const service = createImageCaptureService({
    captureMaze: async () => {
      calls.push('maze')
      return png('maze')
    },
    captureDashboard: async () => {
      calls.push('dashboard')
      return png('dashboard')
    },
    compose: async (mazeBlob, dashboardBlob) => {
      calls.push('compose')
      assert.equal(await mazeBlob.text(), 'maze')
      assert.equal(await dashboardBlob.text(), 'dashboard')
      return png('maze-dashboard')
    },
  })
  return { calls, service }
}

test('maze scope calls only the maze capture path', async () => {
  const { calls, service } = createHarness()
  const result = await service.capture(IMAGE_CAPTURE_SCOPE.MAZE)
  assert.deepEqual(calls, ['maze'])
  assert.equal(await result.text(), 'maze')
})

test('maze-dashboard captures both sources and then composes them', async () => {
  const { calls, service } = createHarness()
  const result = await service.capture(IMAGE_CAPTURE_SCOPE.MAZE_DASHBOARD)
  assert.deepEqual(calls.slice(0, 2).sort(), ['dashboard', 'maze'])
  assert.equal(calls[2], 'compose')
  assert.equal(await result.text(), 'maze-dashboard')
})

test('dashboard scope calls only the dashboard capture path', async () => {
  const { calls, service } = createHarness()
  const result = await service.capture(IMAGE_CAPTURE_SCOPE.DASHBOARD)
  assert.deepEqual(calls, ['dashboard'])
  assert.equal(await result.text(), 'dashboard')
})

test('unknown scope safely falls back to maze', async () => {
  assert.equal(normalizeImageCaptureScope('unexpected'), IMAGE_CAPTURE_SCOPE.MAZE)
  assert.equal(normalizeImageCaptureScope(null), IMAGE_CAPTURE_SCOPE.MAZE)
  const { calls, service } = createHarness()
  const result = await service.capture('unexpected')
  assert.deepEqual(calls, ['maze'])
  assert.equal(await result.text(), 'maze')
})

test('all three capture paths return PNG Blobs through one service', async () => {
  for (const scope of Object.values(IMAGE_CAPTURE_SCOPE)) {
    const { service } = createHarness()
    const result = await service.capture(scope)
    assert.ok(result instanceof Blob)
    assert.equal(result.type, 'image/png')
  }
  assert.match(simulatorSource, /imageCaptureService\.capture\(scope\)/)
  assert.doesNotMatch(simulatorSource, /scope === 'maze-dashboard'/)
})

test('service rejects a capture path that does not return a PNG Blob', async () => {
  const service = createImageCaptureService({
    captureMaze: async () => new Blob(['wrong'], { type: 'image/jpeg' }),
    captureDashboard: async () => png('dashboard'),
  })
  await assert.rejects(() => service.capture('maze'), /did not return a PNG Blob/)
})
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import { SimulationEngine } from '../src/engine/SimulationEngine.js'
import { RUN_STATUS } from '../src/game/RunManager.js'
import { createPresetMaze } from '../src/maze/presetMazes.js'
import { createImageCaptureState } from '../src/ui/imageCaptureState.js'
import { toRunMetricsView } from '../src/ui/runMetricsUi.js'

const simulatorSource = readFileSync(new URL('../src/ui/SimulatorPage.js', import.meta.url), 'utf8')
const png = Object.freeze({ type: 'image/png' })

test('capture state allows only PAUSED and FINISHED', () => {
  for (const status of [RUN_STATUS.PAUSED, RUN_STATUS.FINISHED]) {
    const state = createImageCaptureState()
    assert.equal(state.sync(status), true)
    const token = state.begin()
    assert.ok(token)
    assert.equal(state.commit(token, png), true)
    assert.equal(state.getSnapshot().latest, png)
  }

  for (const status of [RUN_STATUS.RUNNING, RUN_STATUS.IDLE, RUN_STATUS.CRASHED, RUN_STATUS.TIMEOUT]) {
    const state = createImageCaptureState()
    assert.equal(state.sync(status), false)
    assert.equal(state.begin(), null)
    assert.equal(state.getSnapshot().available, false)
  }
})

test('paused repeated captures retain the same car, trail, timer, and metrics', () => {
  const engine = new SimulationEngine({ maze: createPresetMaze() })
  engine.startRun(0)
  engine.tick(100, 0.05, { forward: true, backward: false, left: false, right: false })
  assert.equal(engine.pauseRun(100), true)

  const state = createImageCaptureState()
  state.sync(RUN_STATUS.PAUSED)
  const frozen = {
    car: { ...engine.car },
    trail: engine.trail.map((point) => ({ ...point })),
    metrics: toRunMetricsView(engine.getRunSnapshot()),
  }

  for (const now of [5100, 10100]) {
    engine.tick(now, 0.05, { forward: true, backward: false, left: false, right: true })
    const token = state.begin()
    assert.equal(state.commit(token, { type: 'image/png', now }), true)
    assert.deepEqual({
      car: { ...engine.car },
      trail: engine.trail.map((point) => ({ ...point })),
      metrics: toRunMetricsView(engine.getRunSnapshot()),
    }, frozen)
  }
})

test('resume and explicit initialization invalidate pending and previous captures', () => {
  const state = createImageCaptureState()
  state.sync(RUN_STATUS.PAUSED)
  const pausedToken = state.begin()
  assert.equal(state.commit(pausedToken, png), true)

  state.sync(RUN_STATUS.RUNNING)
  assert.equal(state.getSnapshot().latest, null)
  assert.equal(state.getSnapshot().available, false)
  assert.equal(state.commit(pausedToken, png), false)

  state.sync(RUN_STATUS.PAUSED)
  const pendingToken = state.begin()
  state.invalidate()
  assert.equal(state.commit(pendingToken, png), false)
  assert.equal(state.getSnapshot().latest, null)
})

test('maze changes, new runs, and resets explicitly clear capture state', () => {
  const loadMaze = simulatorSource.indexOf('function loadMaze(nextMaze')
  const loadInvalidate = simulatorSource.indexOf('imageCaptureState.invalidate()', loadMaze)
  const loadEngine = simulatorSource.indexOf('engine.loadMaze(nextMaze)', loadMaze)
  assert.ok(loadInvalidate > loadMaze && loadInvalidate < loadEngine)

  const editMaze = simulatorSource.indexOf('function onMazeEdited(edit)')
  const editInvalidate = simulatorSource.indexOf('imageCaptureState.invalidate()', editMaze)
  const editReset = simulatorSource.indexOf('engine.resetRun()', editMaze)
  assert.ok(editInvalidate > editMaze && editInvalidate < editReset)

  const start = simulatorSource.indexOf("startRunBtn.addEventListener('click'")
  const startInvalidate = simulatorSource.indexOf('imageCaptureState.invalidate()', start)
  const startEngine = simulatorSource.indexOf('engine.startRun(performance.now())', start)
  assert.ok(startInvalidate > start && startInvalidate < startEngine)

  const reset = simulatorSource.indexOf("resetRunBtn.addEventListener('click'")
  const resetInvalidate = simulatorSource.indexOf('imageCaptureState.invalidate()', reset)
  const resetEngine = simulatorSource.indexOf('engine.resetRun()', reset)
  assert.ok(resetInvalidate > reset && resetInvalidate < resetEngine)
})

test('FINISHED becomes saveable only after the justEnded final render', () => {
  assert.match(simulatorSource, /const \{ sensors, wasRunning, justEnded \} = engine\.tick/)
  const finalTrail = simulatorSource.lastIndexOf('renderTrail(ctx, engine.trail, engine.car.width)')
  const finalCar = simulatorSource.lastIndexOf('renderCar(ctx, engine.car)')
  const finalUi = simulatorSource.lastIndexOf('if (wasRunning || justEnded) updateRunUi()')
  assert.ok(finalTrail >= 0 && finalCar > finalTrail)
  assert.ok(finalUi > finalCar)

  const state = createImageCaptureState()
  assert.equal(state.sync(RUN_STATUS.FINISHED), true)
  assert.ok(state.begin())
})
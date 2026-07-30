import test from 'node:test'
import assert from 'node:assert/strict'

import { SimulationEngine } from '../src/engine/SimulationEngine.js'
import { RUN_STATUS } from '../src/game/RunManager.js'
import { createPresetMaze } from '../src/maze/presetMazes.js'

const NO_KEYS = { forward: false, backward: false, left: false, right: false }

test('SimulationEngine: 교착 감지는 실제 자동 주행 중에만 한 번 알리고 리셋 후 다시 알린다', () => {
  const engine = new SimulationEngine({ maze: createPresetMaze() })
  const statusMessages = []
  const observed = []
  let resetCount = 0
  engine.onStatusMessage = (message) => statusMessages.push(message)
  engine.stallDetector = {
    reset() {
      resetCount += 1
    },
    observe(input) {
      observed.push(input)
      return { stalled: true, notify: true }
    },
  }

  engine.autopilotEnabled = true
  engine.autoInput = { forward: false, backward: false, left: false, right: false, steer: 0 }
  engine.awaitingDriveResult = true
  engine.tick(16, 1 / 60, NO_KEYS)
  assert.equal(observed.length, 0, '주행 시작 전에는 감지기를 갱신하지 않는다')

  engine.startRun(100)
  engine.autopilotEnabled = false
  engine.tick(116, 1 / 60, NO_KEYS)
  assert.equal(observed.length, 0, '수동주행에서는 감지기를 갱신하지 않는다')

  engine.autopilotEnabled = true
  engine.awaitingDriveResult = true
  engine.tick(132, 1 / 60, NO_KEYS)
  engine.tick(148, 1 / 60, NO_KEYS)
  const stallMessages = statusMessages.filter((message) => message.startsWith('교착 감지:'))
  assert.equal(observed.length, 2)
  assert.equal(stallMessages.length, 1, '한 주행에서는 교착 경고를 한 번만 보낸다')
  assert.equal(engine.runManager.status, RUN_STATUS.RUNNING, '교착 경고가 종료 판정을 바꾸지 않는다')

  engine.resetRun()
  assert.equal(resetCount, 2, '생성 시점과 resetRun에서 감지기가 초기화된다')
  engine.startRun(200)
  engine.autopilotEnabled = true
  engine.awaitingDriveResult = true
  engine.tick(216, 1 / 60, NO_KEYS)
  assert.equal(statusMessages.filter((message) => message.startsWith('교착 감지:')).length, 2)
  assert.equal(observed.at(-1).running, true)
})


import test from 'node:test'
import assert from 'node:assert/strict'

import { computeSensors } from '../src/car/sensors.js'
import { DEFAULT_SENSOR_CONFIG } from '../src/car/sensorConfig.js'
import { SimulationEngine } from '../src/engine/SimulationEngine.js'
import { createPresetMaze } from '../src/maze/presetMazes.js'
import {
  createSensorConfigPanel,
  formatSensorConfigSummary,
  setSensorEnabled,
} from '../src/ui/sensorConfigPanel.js'

function carAtMazeStart(maze) {
  return {
    x: (maze.start.col + 0.5) * maze.cellSize,
    y: (maze.start.row + 0.5) * maze.cellSize,
    angle: 0,
    width: maze.cellSize * 0.5,
    length: maze.cellSize * 0.75,
  }
}

test('4-12: rear를 끄면 결과가 null이고 해당 센서의 레이캐스팅은 생략된다', () => {
  const maze = createPresetMaze()
  const car = carAtMazeStart(maze)
  let allEnabledCalls = 0
  let rearDisabledCalls = 0
  const allEnabled = computeSensors(maze, car, {
    raycast: () => {
      allEnabledCalls++
      return null
    },
  })
  const rearDisabled = computeSensors(maze, car, {
    sensorConfig: setSensorEnabled(DEFAULT_SENSOR_CONFIG, 'rear', false),
    raycast: () => {
      rearDisabledCalls++
      return null
    },
  })

  assert.notEqual(allEnabled.rear, null)
  assert.equal(rearDisabled.rear, null)
  assert.equal(rearDisabledCalls, (allEnabledCalls / 5) * 4)
})

test('4-12: 부분 설정 객체는 누락 필드를 꺼짐으로 오인하지 않는다', () => {
  const maze = createPresetMaze()
  const readings = computeSensors(maze, carAtMazeStart(maze), {
    sensorConfig: { rear: { enabled: false } },
  })
  assert.equal(readings.rear, null)
  assert.ok(readings.left)
  assert.ok(readings.right)
  assert.ok(readings.rightForward)
})

test('4-12: front는 어떤 UI 변경 요청으로도 끌 수 없고 요약은 활성 개수를 표시한다', () => {
  const frontOff = setSensorEnabled(DEFAULT_SENSOR_CONFIG, 'front', false)
  const rearOff = setSensorEnabled(frontOff, 'rear', false)
  assert.equal(frontOff.front.enabled, true)
  assert.equal(rearOff.rear.enabled, false)
  assert.equal(formatSensorConfigSummary(rearOff), '기본 배치 · 4개 활성')
})

test('4-12: 패널은 front 체크박스를 disabled로 만들고 나머지 센서를 조작 가능하게 둔다', () => {
  class FakeElement {
    constructor(ownerDocument) {
      this.ownerDocument = ownerDocument
      this.children = []
      this.dataset = {}
      this.listeners = {}
      this.checked = false
      this.disabled = false
      this.textContent = ''
    }
    replaceChildren() {
      this.children = []
    }
    append(...children) {
      this.children.push(...children)
    }
    addEventListener(type, handler) {
      this.listeners[type] = handler
    }
  }
  const doc = { createElement: () => new FakeElement(doc) }
  const container = new FakeElement(doc)
  const summary = new FakeElement(doc)
  createSensorConfigPanel({ container, summary })

  const rows = Object.fromEntries(container.children.map((row) => [row.children[2].dataset.sensorName, row]))
  assert.equal(rows.front.children[2].disabled, true)
  assert.equal(rows.rear.children[2].disabled, false)
  assert.equal(summary.textContent, '기본 배치 · 5개 활성')
})

test('4-12: 꺼진 센서 접근 경고는 자동주행 1회당 한 번만 발생한다', () => {
  const engine = new SimulationEngine({ maze: createPresetMaze() })
  const uiWarnings = []
  const consoleWarnings = []
  const originalWarn = console.warn
  console.warn = (message) => consoleWarnings.push(message)
  engine.onSensorWarning = (message) => uiWarnings.push(message)

  try {
    engine.setAutopilotEnabled(true)
    engine._handleSensorWarning(['rear'])
    engine._handleSensorWarning(['rear', 'left'])
    assert.equal(uiWarnings.length, 1)
    assert.equal(consoleWarnings.length, 1)

    engine.setAutopilotEnabled(false)
    engine.setAutopilotEnabled(true)
    engine._handleSensorWarning(['left'])
    assert.equal(uiWarnings.length, 2)
    assert.equal(consoleWarnings.length, 2)
  } finally {
    console.warn = originalWarn
  }
})

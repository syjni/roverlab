import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import { SimulationEngine } from '../src/engine/SimulationEngine.js'
import { createPresetMaze } from '../src/maze/presetMazes.js'
import { toRunMetricsView } from '../src/ui/runMetricsUi.js'
import {
  DASHBOARD_CAPTURE_EXCLUDE_SELECTOR,
  DASHBOARD_CAPTURE_REQUIRED_IDS,
  getDashboardCaptureContentSize,
} from '../src/ui/dashboardCapture.js'

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8')
const simulatorSource = readFileSync(new URL('../src/ui/SimulatorPage.js', import.meta.url), 'utf8')

function extractDivById(source, id) {
  const start = source.search(new RegExp(`<div\\s+id="${id}"`))
  assert.notEqual(start, -1, `missing #${id}`)
  const tags = source.slice(start).matchAll(/<div\b[^>]*>|<\/div>/g)
  let depth = 0
  for (const match of tags) {
    if (match[0] === '</div>') depth -= 1
    else depth += 1
    if (depth === 0) return source.slice(start, start + match.index + match[0].length)
  }
  throw new Error(`unclosed #${id}`)
}

const captureMarkup = extractDivById(html, 'dashboard-capture')

test('dashboard capture wrapper contains five sensors, vehicle state, and run metrics', () => {
  for (const id of DASHBOARD_CAPTURE_REQUIRED_IDS) {
    assert.match(captureMarkup, new RegExp(`id="${id}"`), `#${id} must be in the capture wrapper`)
  }
  assert.match(captureMarkup, /data-capture-region="dashboard"/)
})

test('controls and hidden panels are explicitly excluded from dashboard capture', () => {
  assert.equal(DASHBOARD_CAPTURE_EXCLUDE_SELECTOR.includes('button'), true)
  assert.equal(DASHBOARD_CAPTURE_EXCLUDE_SELECTOR.includes('select'), true)
  assert.match(captureMarkup, /id="metrics-summary"[^>]*data-capture-exclude/)
  for (const control of captureMarkup.matchAll(/<(button|select)\b([^>]*)>/g)) {
    assert.match(control[2], /data-capture-exclude/, `${control[1]} must opt out of capture`)
  }
  assert.doesNotMatch(captureMarkup, /id="legend-title"/)
  assert.doesNotMatch(captureMarkup, /id="image-save-scope"/)
})

test('paused dashboard timer and metrics remain frozen', () => {
  const engine = new SimulationEngine({ maze: createPresetMaze() })
  engine.startRun(0)
  engine.tick(100, 0.05, { forward: true, backward: false, left: false, right: false })
  assert.equal(engine.pauseRun(100), true)
  const before = toRunMetricsView(engine.getRunSnapshot())
  engine.tick(5100, 0.05, { forward: true, backward: false, left: false, right: true })
  const after = toRunMetricsView(engine.getRunSnapshot())
  assert.deepEqual(after, before)
  assert.match(simulatorSource, /setText\(metricElapsed, view\.elapsed\)/)
})

test('dashboard capture uses full content dimensions on mobile or scrolled layouts', () => {
  const region = { scrollWidth: 420, clientWidth: 320, scrollHeight: 1480, clientHeight: 560 }
  assert.deepEqual(getDashboardCaptureContentSize(region), { width: 420, height: 1480 })
  assert.match(css, /\.dashboard-capture\s*\{[\s\S]*?max-height:\s*none;[\s\S]*?overflow:\s*visible;/)
  assert.doesNotMatch(css, /@media[^{]*\{[\s\S]*?\.dashboard-capture\s*\{[^}]*display:\s*none/)
})
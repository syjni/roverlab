import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { RUN_STATUS } from '../src/game/RunManager.js'
import { bindPauseRunButton, syncPauseRunButton, syncRunConditionControls } from '../src/ui/pauseRunUi.js'

const html = readFileSync(fileURLToPath(new URL('../index.html', import.meta.url)), 'utf8')
const css = readFileSync(fileURLToPath(new URL('../src/style.css', import.meta.url)), 'utf8')
const simulatorPage = readFileSync(fileURLToPath(new URL('../src/ui/SimulatorPage.js', import.meta.url)), 'utf8')

function fakeButton() {
  return {
    disabled: false,
    attributes: {},
    setAttribute(name, value) {
      this.attributes[name] = value
    },
    addEventListener(name, handler) {
      this.listeners ??= {}
      this.listeners[name] = handler
    },
    click() {
      this.listeners?.click?.()
    },
  }
}

test('pause-run-btn이 DOM에 있고 키보드 포커스 가능한 button이다', () => {
  const match = html.match(/<button\s+id="pause-run-btn"[\s\S]*?<\/button>/)
  assert.ok(match)
  assert.match(match[0], /type="button"/)
  assert.match(match[0], /aria-label="주행 일시정지"/)
  assert.match(match[0], /title="주행 일시정지"/)
  assert.doesNotMatch(match[0], /tabindex="-1"/)
})

test('pause 버튼은 상태별 disabled, 아이콘, aria-label, title을 갱신한다', () => {
  const button = fakeButton()
  const icon = { textContent: '' }

  syncPauseRunButton(button, icon, RUN_STATUS.IDLE)
  assert.equal(button.disabled, true)
  assert.equal(icon.textContent, 'Ⅱ')
  assert.equal(button.attributes['aria-label'], '주행 일시정지')
  assert.equal(button.title, '주행 일시정지')

  syncPauseRunButton(button, icon, RUN_STATUS.RUNNING)
  assert.equal(button.disabled, false)
  assert.equal(icon.textContent, 'Ⅱ')
  assert.equal(button.attributes['aria-label'], '주행 일시정지')

  syncPauseRunButton(button, icon, RUN_STATUS.PAUSED)
  assert.equal(button.disabled, false)
  assert.equal(icon.textContent, '▶')
  assert.equal(button.attributes['aria-label'], '주행 재개')
  assert.equal(button.title, '주행 재개')

  syncPauseRunButton(button, icon, RUN_STATUS.FINISHED)
  assert.equal(button.disabled, true)
})

test('pause 버튼 동작은 실행 중 pause/resume을 정확히 한 번 호출한다', () => {
  const button = fakeButton()
  const calls = []
  const engine = {
    runManager: { status: RUN_STATUS.RUNNING },
    pauseRun(now) {
      calls.push(['pause', now])
      this.runManager.status = RUN_STATUS.PAUSED
      return true
    },
    resumeRun(now) {
      calls.push(['resume', now])
      this.runManager.status = RUN_STATUS.RUNNING
      return true
    },
  }

  let now = 100
  bindPauseRunButton(button, engine, { now: () => now })
  button.click()
  assert.deepEqual(calls, [['pause', 100]])
  now = 200
  button.click()
  assert.deepEqual(calls, [['pause', 100], ['resume', 200]])
})

test('pause 버튼은 외부 아이콘 CDN 없이 최소 터치 영역과 보조 버튼 스타일을 사용한다', () => {
  assert.match(html, /class="btn btn-outline btn-lg pause-run-btn"/)
  assert.match(html, /id="pause-run-icon"[^>]*aria-hidden="true"/)
  assert.match(css, /\.pause-run-btn\s*\{[\s\S]*?width:\s*44px;[\s\S]*?height:\s*44px;[\s\S]*?aspect-ratio:\s*1;/)
  assert.match(css, /\.run-actions\s*\{[\s\S]*?grid-template-columns:\s*minmax\(0, 1fr\) 44px auto/)
})
test('모든 상태에서 실행 조건 컨트롤은 RUNNING/PAUSED에만 잠기고 종료·IDLE에서 풀린다', () => {
  const controls = [{ disabled: false }, { disabled: false }]
  assert.equal(syncRunConditionControls(controls, RUN_STATUS.IDLE), false)
  assert.equal(controls.every((control) => control.disabled === false), true)
  assert.equal(syncRunConditionControls(controls, RUN_STATUS.RUNNING), true)
  assert.equal(controls.every((control) => control.disabled === true), true)
  assert.equal(syncRunConditionControls(controls, RUN_STATUS.PAUSED), true)
  assert.equal(controls.every((control) => control.disabled === true), true)
  assert.equal(syncRunConditionControls(controls, RUN_STATUS.FINISHED), false)
  assert.equal(controls.every((control) => control.disabled === false), true)
})

test('일시정지 중 리셋하면 IDLE UI로 돌아가고 관찰용 탭은 잠그지 않는다', () => {
  const controls = [{ disabled: false }]
  syncRunConditionControls(controls, RUN_STATUS.PAUSED)
  assert.equal(controls[0].disabled, true)
  syncRunConditionControls(controls, RUN_STATUS.IDLE)
  assert.equal(controls[0].disabled, false)
  assert.match(html, /data-stage-tab="canvas"/)
  assert.match(html, /data-stage-tab="code"/)
  assert.doesNotMatch(simulatorPage, /stageTabs\.(?:tabs|select).*disabled/)
})

test('일시정지 중 미로·차량·센서 위치 변경 컨트롤은 실행 조건 잠금 목록에 포함된다', () => {
  for (const id of [
    'maze-mode',
    'preset-select',
    'size-select',
    'regenerate-btn',
    'custom-maze-select',
    'car-ratio-select',
    'car-width-slider',
    'floor-material-select',
    'motor-power-slider',
    'turn-power-slider',
    'drag-slider',
    'sensor-placement-edit',
  ]) {
    assert.match(simulatorPage, new RegExp(`\\b${id}\\b`))
  }
  assert.match(simulatorPage, /syncRunConditionControls\(runConditionControls, status\)/)
  assert.match(simulatorPage, /engine\.runManager\.isActive\(\)/)
})

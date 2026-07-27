import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createStageTabs } from '../src/ui/stageTabs.js'

/*
 * jsdom 없이 createStageTabs(root)를 테스트하기 위한 최소 DOM 더블.
 * createStageTabs가 실제로 쓰는 인터페이스(querySelectorAll, dataset, getAttribute/setAttribute,
 * tabIndex, hidden, addEventListener, focus)만 흉내낸다.
 */
class FakeElement {
  constructor(dataset, initialAttrs = {}) {
    this.dataset = dataset
    this.attrs = new Map(Object.entries(initialAttrs))
    this.hidden = false
    this.tabIndex = -1
    this.focused = false
    this.listeners = new Map()
  }
  getAttribute(name) {
    return this.attrs.has(name) ? this.attrs.get(name) : null
  }
  setAttribute(name, value) {
    this.attrs.set(name, String(value))
  }
  addEventListener(type, handler) {
    if (!this.listeners.has(type)) this.listeners.set(type, [])
    this.listeners.get(type).push(handler)
  }
  dispatch(type, event = {}) {
    for (const handler of this.listeners.get(type) ?? []) handler(event)
  }
  focus() {
    this.focused = true
  }
}

function makeRoot({ initialActive = 'canvas' } = {}) {
  const canvasTab = new FakeElement({ stageTab: 'canvas' }, { 'aria-selected': String(initialActive === 'canvas') })
  const codeTab = new FakeElement({ stageTab: 'code' }, { 'aria-selected': String(initialActive === 'code') })
  const canvasPanel = new FakeElement({ stagePanel: 'canvas' })
  const codePanel = new FakeElement({ stagePanel: 'code' })
  canvasPanel.hidden = initialActive !== 'canvas'
  codePanel.hidden = initialActive !== 'code'

  const root = {
    querySelectorAll(selector) {
      if (selector === '[data-stage-tab]') return [canvasTab, codeTab]
      if (selector === '[data-stage-panel]') return [canvasPanel, codePanel]
      return []
    },
  }
  return { root, canvasTab, codeTab, canvasPanel, codePanel }
}

test('select()는 활성 탭의 aria-selected/hidden/tabindex를 함께 갱신한다', () => {
  const { root, canvasTab, codeTab, canvasPanel, codePanel } = makeRoot()
  const stageTabs = createStageTabs({ root })

  stageTabs.select('code')

  assert.equal(stageTabs.getActive(), 'code')
  assert.equal(canvasTab.getAttribute('aria-selected'), 'false')
  assert.equal(codeTab.getAttribute('aria-selected'), 'true')
  assert.equal(canvasPanel.hidden, true)
  assert.equal(codePanel.hidden, false)
  assert.equal(canvasTab.tabIndex, -1)
  assert.equal(codeTab.tabIndex, 0)
})

/*
 * 이 테스트가 이 파일의 핵심이다. 설정 복원처럼 외부에서 들어온 tabId를 그대로 select()에
 * 넘길 수 있는 호출부가 생기면서, 알 수 없는 값 하나가 두 패널을 동시에 hidden으로 만들
 * 위험이 생겼다 - 그걸 여기서 고정한다.
 */
test('알 수 없는 tabId로 select()를 불러도 현재 상태가 그대로 유지된다(패널이 모두 사라지지 않는다)', () => {
  const { root, canvasTab, codeTab, canvasPanel, codePanel } = makeRoot()
  const stageTabs = createStageTabs({ root })

  stageTabs.select('does-not-exist')

  assert.equal(stageTabs.getActive(), 'canvas')
  assert.equal(canvasPanel.hidden, false)
  assert.equal(codePanel.hidden, true) // 초기 상태(canvas가 활성) 그대로 유지된다
  assert.equal(canvasTab.getAttribute('aria-selected'), 'true')
  assert.equal(codeTab.getAttribute('aria-selected'), 'false')
})

test('onShowCanvas는 canvas 탭을 선택할 때만 불린다', () => {
  const { root } = makeRoot({ initialActive: 'code' })
  let calls = 0
  const stageTabs = createStageTabs({ root, onShowCanvas: () => calls++ })

  stageTabs.select('code')
  assert.equal(calls, 0)
  stageTabs.select('canvas')
  assert.equal(calls, 1)
})

test('onChange는 알 수 없는 탭에서는 불리지 않고, 유효한 전환에서만 불린다', () => {
  const { root } = makeRoot()
  const seen = []
  const stageTabs = createStageTabs({ root, onChange: (tabId) => seen.push(tabId) })

  stageTabs.select('nope')
  stageTabs.select('code')
  assert.deepEqual(seen, ['code'])
})

test('ArrowRight keydown은 다음 탭으로 포커스만 옮기고 선택을 바꾸지 않는다', () => {
  const { root, canvasTab, codeTab } = makeRoot()
  const stageTabs = createStageTabs({ root })

  canvasTab.dispatch('keydown', { key: 'ArrowRight', preventDefault() {} })

  assert.equal(codeTab.focused, true)
  assert.equal(stageTabs.getActive(), 'canvas') // 포커스만 이동, 활성 탭은 그대로(manual activation)
})

test('Enter keydown은 포커스된 탭을 실제로 활성화한다', () => {
  const { root, codeTab } = makeRoot()
  const stageTabs = createStageTabs({ root })

  codeTab.dispatch('keydown', { key: 'Enter', preventDefault() {} })

  assert.equal(stageTabs.getActive(), 'code')
})

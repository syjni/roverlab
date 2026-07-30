import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import {
  buildDashboardCaptureSnapshot,
  captureDashboardDom,
  dashboardSvgDataUrl,
  rasterizeDashboardSvg,
} from '../src/ui/dashboardDomCapture.js'

const root = fileURLToPath(new URL('..', import.meta.url))

function fakeStyle() {
  const values = new Map()
  return {
    values,
    setProperty(name, value) {
      values.set(name, value)
    },
  }
}

function fakeElement({ width = 346, height = 920 } = {}) {
  const element = {
    scrollWidth: width,
    clientWidth: width,
    scrollHeight: height,
    clientHeight: height,
    dataset: {},
    style: fakeStyle(),
    removed: false,
    children: [],
    cloneNode() {
      return fakeElement({ width, height })
    },
    querySelectorAll() {
      return []
    },
    getAttribute() {
      return null
    },
    removeAttribute() {},
    setAttribute() {},
    append(child) {
      this.children.push(child)
    },
    remove() {
      this.removed = true
    },
  }
  return element
}

function fakeCaptureEnvironment() {
  const appended = []
  const documentRef = {
    body: {
      append(element) {
        appended.push(element)
      },
    },
    createElement() {
      return fakeElement()
    },
  }
  const computed = {
    0: '--palette-green',
    1: 'color',
    length: 2,
    getPropertyValue(name) {
      return name === '--palette-green' ? '#49a91b' : 'rgb(34, 48, 42)'
    },
    getPropertyPriority() {
      return ''
    },
  }
  return { appended, documentRef, windowRef: { getComputedStyle: () => computed } }
}

test('dashboard DOM capture resolves a PNG and rejects failures', async () => {
  let successCleanups = 0
  const png = { type: 'image/png' }
  const result = await captureDashboardDom({}, {
    buildSnapshot: () => ({ svg: '<svg/>', width: 10, height: 20, cleanup: () => { successCleanups += 1 } }),
    rasterize: async () => png,
  })
  assert.equal(result, png)
  assert.equal(successCleanups, 1)

  let failureCleanups = 0
  await assert.rejects(
    () => captureDashboardDom({}, {
      buildSnapshot: () => ({ svg: '<svg/>', width: 10, height: 20, cleanup: () => { failureCleanups += 1 } }),
      rasterize: async () => { throw new Error('render failed') },
    }),
    /render failed/,
  )
  assert.equal(failureCleanups, 1)
})

test('snapshot includes CSS variables, Korean text, numbers, and status badge text', () => {
  const region = fakeElement()
  const env = fakeCaptureEnvironment()
  const snapshot = buildDashboardCaptureSnapshot(region, {
    ...env,
    serialize: (clone) => {
      const vars = [...clone.style.values].map(([key, value]) => `${key}:${value}`).join(';')
      return `<section style="${vars}"><span class="sensor-state">CLEAR</span><b>센서 관측 12.34초</b></section>`
    },
  })

  assert.match(snapshot.svg, /--palette-green:#49a91b/)
  assert.match(snapshot.svg, /센서 관측 12\.34초/)
  assert.match(snapshot.svg, /sensor-state">CLEAR/)
  assert.match(snapshot.svg, /foreignObject/)
  assert.equal(snapshot.width, 346)
  assert.equal(snapshot.height, 920)
  snapshot.cleanup()
})

test('temporary DOM is cleaned and SVG rasterization uses a self-contained data URL', async () => {
  const region = fakeElement()
  const successEnv = fakeCaptureEnvironment()
  const snapshot = buildDashboardCaptureSnapshot(region, {
    ...successEnv,
    serialize: () => '<section>dashboard</section>',
  })
  assert.equal(successEnv.appended[0].removed, false)
  snapshot.cleanup()
  assert.equal(successEnv.appended[0].removed, true)

  let imageSource = ''
  class FakeImage {
    set src(value) {
      imageSource = value
      queueMicrotask(() => this.onload())
    }
  }
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => ({ scale() {}, drawImage() {} }),
    toBlob: (callback, type) => callback({ type }),
  }
  const blob = await rasterizeDashboardSvg('<svg><text>계기판</text></svg>', 20, 30, {
    documentRef: { createElement: () => canvas },
    ImageCtor: FakeImage,
    pixelRatio: 2,
  })
  assert.equal(blob.type, 'image/png')
  assert.match(imageSource, /^data:image\/svg\+xml;charset=utf-8,/)
  assert.match(decodeURIComponent(imageSource), /계기판/)
  assert.equal(canvas.width, 40)
  assert.equal(canvas.height, 60)

  await assert.rejects(
    () => rasterizeDashboardSvg('<svg/>', 20, 30, {
      documentRef: { createElement: () => canvas },
      ImageCtor: class { constructor() { throw new Error('image unavailable') } },
      pixelRatio: 1,
    }),
    /image unavailable/,
  )
  assert.match(dashboardSvgDataUrl('<svg/>'), /^data:image\/svg\+xml;charset=utf-8,/)
})
test('built dashboard capture chunk contains no external network request path', () => {
  execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build'], { cwd: root, stdio: 'pipe' })
  const assetDir = `${root}/dist/assets`
  const chunks = readdirSync(assetDir)
    .filter((name) => name.endsWith('.js'))
    .map((name) => readFileSync(`${assetDir}/${name}`, 'utf8'))
  const captureChunk = chunks.find((source) => source.includes('dashboardCaptureTemporary'))
  assert.ok(captureChunk, 'dashboard capture code must be present in the production bundle')
  assert.doesNotMatch(captureChunk, /fetch\(["']https?:|url\(\s*["']?https?:|(?:src|href)=["']https?:/i)
  assert.doesNotMatch(captureChunk, /html2canvas|dom-to-image|cdnjs|unpkg|jsdelivr/i)
})

test('internal Canvas is embedded as a PNG data URL before SVG rasterization', () => {
  const source = readFileSync(`${root}/src/ui/dashboardDomCapture.js`, 'utf8')
  assert.match(source, /canvas\.toDataURL\('image\/png'\)/)
  assert.match(source, /documentRef\.createElement\('img'\)/)
})
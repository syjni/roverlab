import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { RUN_STATUS } from '../src/game/RunManager.js'
import {
  IMAGE_SAVE_SCOPES,
  getImageSaveUiState,
  isImageSaveAvailable,
  syncImageSaveUi,
} from '../src/ui/imageSaveUi.js'

const root = fileURLToPath(new URL('..', import.meta.url))
const html = readFileSync(`${root}/index.html`, 'utf8')
const css = readFileSync(`${root}/src/style.css`, 'utf8')
const simulatorPage = readFileSync(`${root}/src/ui/SimulatorPage.js`, 'utf8')

function fakeButton() {
  return {
    disabled: false,
    attributes: {},
    setAttribute(name, value) {
      this.attributes[name] = value
    },
  }
}

test('??? ?? ??? ? ???? ???? ?????', () => {
  assert.deepEqual(
    IMAGE_SAVE_SCOPES.map(({ value }) => value),
    ['maze', 'maze-dashboard', 'dashboard'],
  )

  const select = html.match(/<select id="image-save-scope"[\s\S]*?<\/select>/)?.[0]
  assert.ok(select)
  assert.match(select, /<option value="maze">[^<]+<\/option>/)
  assert.match(select, /<option value="maze-dashboard">[^<]+<\/option>/)
  assert.match(select, /<option value="dashboard">[^<]+<\/option>/)
  assert.doesNotMatch(select, /selected/)
})

test('??? ??? PAUSED? FINISHED??? ????', () => {
  for (const status of [RUN_STATUS.IDLE, RUN_STATUS.RUNNING, RUN_STATUS.CRASHED, RUN_STATUS.TIMEOUT]) {
    assert.equal(isImageSaveAvailable(status), false)
    assert.equal(getImageSaveUiState(status).disabled, true)
  }
  for (const status of [RUN_STATUS.PAUSED, RUN_STATUS.FINISHED]) {
    assert.equal(isImageSaveAvailable(status), true)
    assert.equal(getImageSaveUiState(status).disabled, false)
  }
})

test('?? ??? ??? disabled? ??? ??? ?????', () => {
  const button = fakeButton()
  const help = { textContent: '' }

  syncImageSaveUi(button, RUN_STATUS.IDLE, { helpElement: help })
  assert.equal(button.disabled, true)
  assert.notEqual(button.attributes['aria-label'], '\uC774\uBBF8\uC9C0 \uC800\uC7A5')
  assert.equal(button.title, button.attributes['aria-label'])
  assert.match(help.textContent, /./)

  syncImageSaveUi(button, RUN_STATUS.PAUSED, { helpElement: help })
  assert.equal(button.disabled, false)
  assert.equal(button.attributes['aria-label'], '\uC774\uBBF8\uC9C0 \uC800\uC7A5')
  assert.equal(button.title, '\uC774\uBBF8\uC9C0 \uC800\uC7A5')
  assert.match(help.textContent, /PNG/)

  syncImageSaveUi(button, RUN_STATUS.FINISHED, { helpElement: help })
  assert.equal(button.disabled, false)
})

test('??? ?? ??? ??? ??? ??? label ??? DOM? ??', () => {
  const match = html.match(/<button\s+id="image-save-btn"[\s\S]*?<\/button>/)
  assert.ok(match)
  assert.match(match[0], /type="button"/)
  assert.match(match[0], /aria-describedby="image-save-help"/)
  assert.match(match[0], /<span[^>]*aria-hidden="true"[\s\S]*?<svg/)
  assert.match(html, /<label class="sr-only" for="image-save-scope">[^<]+<\/label>/)
  assert.match(simulatorPage, /syncImageSaveUi\(imageSaveBtn, status, \{ helpElement: imageSaveHelp \}\)/)
})

test('the floppy save menu starts collapsed and controls a separate options panel', () => {
  const trigger = html.match(/<button\s+id="image-save-menu-btn"[\s\S]*?<\/button>/)?.[0]
  const panel = html.match(/<div\s+id="image-save-panel"[^>]*>/)?.[0]

  assert.ok(trigger)
  assert.match(trigger, /aria-expanded="false"/)
  assert.match(trigger, /aria-controls="image-save-panel"/)
  assert.match(trigger, /<svg[\s\S]*?<path d="M4 3h13l3 3v15H4z"/)
  assert.ok(panel)
  assert.match(panel, /\shidden/)
})

test('the persistent save button uses a separate dock and the canvas uses its own viewport', () => {
  assert.match(css, /\.maze-stage\s*\{[\s\S]*?display:\s*grid;[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\)/)
  assert.match(css, /\.maze-viewport\s*\{[\s\S]*?grid-area:\s*1\s*\/\s*1;[\s\S]*?justify-content:\s*center;/)
  assert.match(css, /\.image-save-dock\s*\{[\s\S]*?position:\s*relative;[\s\S]*?grid-area:\s*1\s*\/\s*1;[\s\S]*?justify-self:\s*end;/)
  assert.match(css, /\.image-save-controls\s*\{[\s\S]*?display:\s*grid;/)
  assert.match(simulatorPage, /container:\s*mazeViewport/)
  assert.match(simulatorPage, /classList\.toggle\('is-save-panel-open', open\)/)
  assert.match(simulatorPage, /event\.key !== 'Escape'/)
})

test('??????? ????? ?? ??? updateRunUi? ?? ??? ?? ?????', () => {
  assert.match(simulatorPage, /startRunBtn\.addEventListener\('click'/)
  assert.match(simulatorPage, /resetRunBtn\.addEventListener\('click'/)
  assert.match(simulatorPage, /engine\.loadMaze\(nextMaze\)/)
  assert.match(simulatorPage, /bindPauseRunButton\(pauseRunBtn, engine/)
  assert.match(simulatorPage, /syncImageSaveUi\(imageSaveBtn, status/)
})

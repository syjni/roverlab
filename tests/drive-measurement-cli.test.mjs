import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'

import { isDirectExecution } from '../scripts/drive-measurement.mjs'

test('4-14: measure CLI detects direct execution from a platform path', () => {
  const moduleUrl = new URL('../scripts/drive-measurement.mjs', import.meta.url)
  const modulePath = fileURLToPath(moduleUrl)

  assert.equal(isDirectExecution(modulePath, moduleUrl.href), true)
  assert.equal(isDirectExecution('', moduleUrl.href), false)
  assert.equal(isDirectExecution(fileURLToPath(import.meta.url), moduleUrl.href), false)
})

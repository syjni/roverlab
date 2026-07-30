import test from 'node:test'
import assert from 'node:assert/strict'

import {
  buildCaptureFilename,
  downloadPngBlob,
  ensurePngExtension,
  sanitizeFilenameSegment,
} from '../src/ui/imageDownload.js'

const fixedDate = new Date(2026, 6, 30, 14, 5, 9)
const expectedTimestamp = '20260730-140509'

for (const scope of ['maze', 'maze-dashboard', 'dashboard']) {
  test(`filename includes the ${scope} scope`, () => {
    assert.equal(
      buildCaptureFilename({ scope, maze: 'practice', algorithm: 'left-hand', now: fixedDate }),
      `roverlab-${scope}-practice-left-hand-${expectedTimestamp}.png`,
    )
  })
}

test('Korean is preserved while spaces and special characters become hyphens', () => {
  assert.equal(sanitizeFilenameSegment('  연습 미로 / 16×16 : 완주?  '), '연습-미로-16-16-완주')
  assert.equal(sanitizeFilenameSegment('우수법 + P제어***'), '우수법-P제어')
  assert.equal(
    buildCaptureFilename({
      scope: 'dashboard',
      maze: '연습 미로/16×16',
      algorithm: '우수법 + P제어?',
      now: fixedDate,
    }),
    `roverlab-dashboard-연습-미로-16-16-우수법-P제어-${expectedTimestamp}.png`,
  )
})

test('Object URL and temporary anchor are created and always cleaned', () => {
  const events = []
  const anchor = {
    href: '',
    download: '',
    hidden: false,
    click() { events.push('click') },
    remove() { events.push('remove') },
  }
  const documentRef = {
    body: { append(value) { assert.equal(value, anchor); events.push('append') } },
    createElement(tag) { assert.equal(tag, 'a'); return anchor },
  }
  const URLRef = {
    createObjectURL(blob) { assert.equal(blob.type, 'image/png'); events.push('create'); return 'blob:roverlab' },
    revokeObjectURL(url) { assert.equal(url, 'blob:roverlab'); events.push('revoke') },
  }

  const downloaded = downloadPngBlob(new Blob(['png'], { type: 'image/png' }), 'capture', { documentRef, URLRef })
  assert.equal(downloaded, 'capture.png')
  assert.equal(anchor.href, 'blob:roverlab')
  assert.equal(anchor.hidden, true)
  assert.deepEqual(events, ['create', 'append', 'click', 'remove', 'revoke'])
})

test('cleanup still runs when the download click throws', () => {
  const events = []
  const anchor = {
    click() { throw new Error('click failed') },
    remove() { events.push('remove') },
  }
  assert.throws(
    () => downloadPngBlob(new Blob(['png'], { type: 'image/png' }), 'capture.png', {
      documentRef: { body: { append() {} }, createElement: () => anchor },
      URLRef: {
        createObjectURL: () => 'blob:failed',
        revokeObjectURL: () => events.push('revoke'),
      },
    }),
    /click failed/,
  )
  assert.deepEqual(events, ['remove', 'revoke'])
})

test('PNG extension is present exactly once', () => {
  assert.equal(ensurePngExtension('capture'), 'capture.png')
  assert.equal(ensurePngExtension('capture.png'), 'capture.png')
  assert.equal(ensurePngExtension('capture.PNG.png'), 'capture.png')
  assert.equal(
    buildCaptureFilename({ scope: 'maze', maze: 'practice.png', algorithm: 'algo.PNG', now: fixedDate }),
    `roverlab-maze-practice-algo-${expectedTimestamp}.png`,
  )
})
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const engineSource = readFileSync(`${root}/src/engine/SimulationEngine.js`, 'utf8')
const pageSource = readFileSync(`${root}/src/ui/SimulatorPage.js`, 'utf8')
const cssSource = readFileSync(`${root}/src/style.css`, 'utf8')

test('교착 안내는 원인과 조정할 다음 행동을 한 문장에 담는다', () => {
  const match = engineSource.match(/'교착 감지: ([^']+)'/)
  assert.ok(match, '교착 안내 문구가 있어야 한다')
  assert.match(match[1], /같은 자리에서 반복 회전/)
  assert.match(match[1], /회전 민감도와 센서 배치를 조정/)
  assert.equal((match[1].match(/\./g) ?? []).length, 1, '한 문장 안에서 원인과 행동을 분리한다')
})

test('교착 안내는 오류 스타일이 아닌 부드러운 stalled 표시를 사용하고 일반 메시지에서 해제한다', () => {
  assert.match(pageSource, /message\.startsWith\('교착 감지:'\)/)
  assert.match(pageSource, /driveStatus\.dataset\.status = 'stalled'/)
  assert.match(pageSource, /driveStatus\.removeAttribute\('data-status'\)/)
  assert.match(cssSource, /#drive-status\[data-status='stalled'\][\s\S]*?background: #f2deda/)
})

test('좁은 화면의 상태 문구가 컨테이너를 밀어내지 않도록 줄바꿈 규칙을 갖는다', () => {
  assert.match(cssSource, /#drive-status[\s\S]*?max-width: 100%/)
  assert.match(cssSource, /#drive-status[\s\S]*?overflow-wrap: anywhere/)
  assert.match(cssSource, /#drive-status[\s\S]*?white-space: normal/)
})

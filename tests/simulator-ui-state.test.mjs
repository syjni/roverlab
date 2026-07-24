import { test } from 'node:test'
import assert from 'node:assert/strict'
import { getResetDriveStatus, syncAutopilotToggle } from '../src/ui/simulatorUiState.js'

test('syncAutopilotToggle: 체크박스는 엔진의 실제 자동주행 상태를 반영한다', () => {
  const toggle = { checked: false }
  const engine = { autopilotEnabled: true }

  syncAutopilotToggle(toggle, engine)
  assert.equal(toggle.checked, true)

  engine.autopilotEnabled = false
  syncAutopilotToggle(toggle, engine)
  assert.equal(toggle.checked, false)
})

test('getResetDriveStatus: 리셋 후 엔진의 코드 준비 및 자동주행 상태에 맞는 문구를 반환한다', () => {
  assert.equal(
    getResetDriveStatus({ autopilotEnabled: false, driveRunner: { ready: false } }),
    '코드를 불러오면 자동 주행을 켤 수 있어요.',
  )
  assert.equal(
    getResetDriveStatus({ autopilotEnabled: false, driveRunner: { ready: true } }),
    'drive(sensor) 로드 완료 - 자동 주행을 켤 수 있어요.',
  )
  assert.equal(
    getResetDriveStatus({ autopilotEnabled: true, driveRunner: { ready: true } }),
    '자동 주행 중',
  )
})

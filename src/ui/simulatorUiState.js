const DRIVE_STATUS_INITIAL = '코드를 불러오면 자동 주행을 켤 수 있어요.'
const DRIVE_STATUS_READY = 'drive(sensor) 로드 완료 - 자동 주행을 켤 수 있어요.'

export function syncAutopilotToggle(toggle, engine) {
  if (toggle && engine) toggle.checked = engine.autopilotEnabled
}

export function getResetDriveStatus(engine) {
  if (engine.autopilotEnabled) return '자동 주행 중'
  return engine.driveRunner?.ready ? DRIVE_STATUS_READY : DRIVE_STATUS_INITIAL
}

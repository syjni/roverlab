import { RUN_STATUS } from '../game/RunManager.js'

export function getPauseRunUiState(status) {
  if (status === RUN_STATUS.PAUSED) {
    return { disabled: false, icon: '▶', label: '주행 재개' }
  }
  if (status === RUN_STATUS.RUNNING) {
    return { disabled: false, icon: 'Ⅱ', label: '주행 일시정지' }
  }
  return { disabled: true, icon: 'Ⅱ', label: '주행 일시정지' }
}

export function syncPauseRunButton(button, icon, status, { disabled = false, labelElement = null } = {}) {
  if (!button) return
  const state = getPauseRunUiState(status)
  button.disabled = state.disabled || disabled
  button.setAttribute('aria-label', state.label)
  button.title = state.label
  if (icon) icon.textContent = state.icon
  if (labelElement) labelElement.textContent = state.label
}

export function syncRunConditionControls(controls, status) {
  const locked = status === RUN_STATUS.RUNNING || status === RUN_STATUS.PAUSED
  for (const control of controls ?? []) {
    if (control) control.disabled = locked
  }
  return locked
}

export function toggleRunPause(engine, now) {
  if (engine.runManager.status === RUN_STATUS.RUNNING) return engine.pauseRun(now)
  if (engine.runManager.status === RUN_STATUS.PAUSED) return engine.resumeRun(now)
  return false
}

export function bindPauseRunButton(button, engine, { now = () => performance.now(), onChange = () => {} } = {}) {
  if (!button) return () => {}
  const handleClick = () => {
    if (!toggleRunPause(engine, now())) return
    onChange()
  }
  button.addEventListener('click', handleClick)
  return handleClick
}
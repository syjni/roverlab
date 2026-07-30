import {
  ALWAYS_ENABLED_SENSOR,
  ANGLE_MAX_DEG,
  ANGLE_MIN_DEG,
  ANGLE_STEP_DEG,
  DEFAULT_SENSOR_CONFIG,
  SENSOR_NAMES,
  countEnabledSensors,
  isDefaultSensorConfig,
  normalizeSensorConfig,
} from '../car/sensorConfig.js'

export const SENSOR_LABELS = {
  front: '전방',
  left: '좌측',
  right: '우측',
  rightForward: '우전방',
  rear: '후방',
}

export function formatSensorConfigSummary(config) {
  const normalized = normalizeSensorConfig(config)
  const layout = isDefaultSensorConfig(normalized) ? '기본 배치' : '사용자 배치'
  return `${layout} · ${countEnabledSensors(normalized)}개 활성`
}

export function setSensorEnabled(config, name, enabled) {
  const next = normalizeSensorConfig(config)
  if (!SENSOR_NAMES.includes(name) || name === ALWAYS_ENABLED_SENSOR) return next
  next[name] = { ...next[name], enabled: Boolean(enabled) }
  return next
}

/**
 * 센서 사용 여부·각도·드래그할 센서 선택을 한 행에서 관리한다.
 * 오프셋은 캔버스에서 직접 조정하므로 이 패널에서는 읽기 전용으로 보여준다.
 */
export function createSensorConfigPanel({
  container,
  summary,
  resetButton,
  initialConfig = DEFAULT_SENSOR_CONFIG,
  onChange = () => {},
  onSelect = () => {},
} = {}) {
  let config = normalizeSensorConfig(initialConfig)
  let selectedSensor = SENSOR_NAMES[0]
  let placementEditing = false
  let runLocked = false
  const controls = new Map()
  const doc = container?.ownerDocument ?? globalThis.document

  function updateSummary() {
    if (summary) summary.textContent = formatSensorConfigSummary(config)
  }

  function renderState() {
    for (const name of SENSOR_NAMES) {
      const control = controls.get(name)
      if (!control) continue
      const entry = config[name]
      control.enabled.checked = entry.enabled
      control.enabled.disabled = runLocked || placementEditing || name === ALWAYS_ENABLED_SENSOR
      control.angle.value = String(entry.angle)
      control.angle.disabled = runLocked || placementEditing
      control.angleOutput.textContent = `${entry.angle}°`
      control.offset.textContent = `앞뒤 ${formatOffset(entry.offsetX)} · 좌우 ${formatOffset(entry.offsetY)}`
      control.row.dataset.selected = String(name === selectedSensor)
      control.select.setAttribute('aria-pressed', String(name === selectedSensor))
    }
    container?.classList.toggle('is-placement-editing', placementEditing)
    updateSummary()
  }

  function getConfig() {
    return normalizeSensorConfig(config)
  }

  function setConfig(nextConfig, { emit = false } = {}) {
    config = normalizeSensorConfig(nextConfig)
    renderState()
    if (emit) onChange(getConfig())
  }

  function reset({ emit = true } = {}) {
    setConfig(DEFAULT_SENSOR_CONFIG, { emit })
  }

  function selectSensor(name, { emit = true } = {}) {
    if (!SENSOR_NAMES.includes(name)) return
    selectedSensor = name
    renderState()
    if (emit) onSelect(name)
  }

  function setRunLocked(locked) {
    runLocked = Boolean(locked)
    if (resetButton) resetButton.disabled = runLocked || placementEditing
    renderState()
  }

  function setPlacementEditing(editing) {
    placementEditing = Boolean(editing)
    if (resetButton) resetButton.disabled = runLocked || placementEditing
    renderState()
  }

  if (container && doc) {
    container.replaceChildren()
    for (const name of SENSOR_NAMES) {
      const row = doc.createElement('div')
      row.className = 'sensor-config-row'
      row.dataset.sensorName = name

      const select = doc.createElement('button')
      select.type = 'button'
      select.className = 'sensor-config-select'
      select.textContent = SENSOR_LABELS[name] ?? name
      select.addEventListener('click', () => selectSensor(name))

      const enabledLabel = doc.createElement('label')
      enabledLabel.className = 'sensor-config-enabled'
      const state = doc.createElement('span')
      state.className = 'sensor-config-state'
      state.textContent = name === ALWAYS_ENABLED_SENSOR ? '항상 사용' : '사용'
      const enabled = doc.createElement('input')
      enabled.type = 'checkbox'
      enabled.dataset.sensorName = name
      enabled.title = name === ALWAYS_ENABLED_SENSOR
        ? '전방 센서는 모든 예제 알고리즘에 필요하므로 끌 수 없습니다.'
        : `${SENSOR_LABELS[name]} 센서 사용`
      enabled.addEventListener('change', () => {
        config = setSensorEnabled(config, name, enabled.checked)
        renderState()
        onChange(getConfig())
      })
      enabledLabel.append(state, enabled)

      const angleLabel = doc.createElement('label')
      angleLabel.className = 'sensor-config-angle'
      const angleText = doc.createElement('span')
      angleText.textContent = '각도'
      const angle = doc.createElement('input')
      angle.type = 'range'
      angle.min = String(ANGLE_MIN_DEG)
      angle.max = String(ANGLE_MAX_DEG)
      angle.step = String(ANGLE_STEP_DEG)
      angle.dataset.sensorAngle = name
      const angleOutput = doc.createElement('output')
      angle.addEventListener('input', () => {
        config[name] = { ...config[name], angle: Number(angle.value) }
        renderState()
        onChange(getConfig())
      })
      angleLabel.append(angleText, angle, angleOutput)

      const offset = doc.createElement('span')
      offset.className = 'sensor-config-offset'

      row.append(select, enabledLabel, angleLabel, offset)
      controls.set(name, { row, select, enabled, angle, angleOutput, offset })
      container.append(row)
    }
  }

  resetButton?.addEventListener('click', () => reset())
  renderState()

  return {
    getConfig,
    setConfig,
    reset,
    selectSensor,
    getSelectedSensor: () => selectedSensor,
    setPlacementEditing,
    setRunLocked,
  }
}

function formatOffset(value) {
  if (value === 0) return '0.00'
  return `${value > 0 ? '+' : ''}${value.toFixed(2)}`
}

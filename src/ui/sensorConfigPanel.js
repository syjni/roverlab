import {
  ALWAYS_ENABLED_SENSOR,
  DEFAULT_SENSOR_CONFIG,
  SENSOR_NAMES,
  countEnabledSensors,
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
  return `기본 배치 · ${countEnabledSensors(config)}개 활성`
}

export function setSensorEnabled(config, name, enabled) {
  const next = normalizeSensorConfig(config)
  if (!SENSOR_NAMES.includes(name) || name === ALWAYS_ENABLED_SENSOR) return next
  next[name] = { ...next[name], enabled: Boolean(enabled) }
  return next
}

/**
 * 4-12의 센서 on/off UI. 4-13에서 같은 행에 각도·오프셋 컨트롤을 덧붙일 수 있도록
 * 센서별 행을 데이터 기반으로 만든다.
 */
export function createSensorConfigPanel({
  container,
  summary,
  resetButton,
  initialConfig = DEFAULT_SENSOR_CONFIG,
  onChange = () => {},
} = {}) {
  let config = normalizeSensorConfig(initialConfig)
  const inputs = new Map()
  const doc = container?.ownerDocument ?? globalThis.document

  function updateSummary() {
    if (summary) summary.textContent = formatSensorConfigSummary(config)
  }

  function renderState() {
    for (const name of SENSOR_NAMES) {
      const input = inputs.get(name)
      if (input) input.checked = config[name].enabled
    }
    updateSummary()
  }

  function setConfig(nextConfig, { emit = false } = {}) {
    config = normalizeSensorConfig(nextConfig)
    renderState()
    if (emit) onChange(getConfig())
  }

  function getConfig() {
    return normalizeSensorConfig(config)
  }

  function reset({ emit = true } = {}) {
    setConfig(DEFAULT_SENSOR_CONFIG, { emit })
  }

  if (container && doc) {
    container.replaceChildren()
    for (const name of SENSOR_NAMES) {
      const label = doc.createElement('label')
      label.className = 'sensor-config-row'

      const text = doc.createElement('span')
      text.className = 'sensor-config-name'
      text.textContent = SENSOR_LABELS[name] ?? name

      const input = doc.createElement('input')
      input.type = 'checkbox'
      input.dataset.sensorName = name
      input.checked = config[name].enabled
      input.disabled = name === ALWAYS_ENABLED_SENSOR
      if (input.disabled) {
        input.title = '전방 센서는 모든 예제 알고리즘에 필요하므로 끌 수 없습니다.'
        label.title = input.title
      }
      input.addEventListener('change', () => {
        config = setSensorEnabled(config, name, input.checked)
        renderState()
        onChange(getConfig())
      })

      const state = doc.createElement('span')
      state.className = 'sensor-config-state'
      state.textContent = input.disabled ? '항상 사용' : '사용'

      label.append(text, state, input)
      inputs.set(name, input)
      container.append(label)
    }
  }

  resetButton?.addEventListener('click', () => reset())
  renderState()

  return { getConfig, setConfig, reset }
}

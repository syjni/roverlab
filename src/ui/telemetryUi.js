export const SENSOR_STATE = {
  CLEAR: 'clear',
  NEAR: 'near',
  BLOCKED: 'blocked',
  UNKNOWN: 'unknown',
}

export const SENSOR_STATE_LABEL = {
  [SENSOR_STATE.CLEAR]: 'CLEAR',
  [SENSOR_STATE.NEAR]: 'NEAR',
  [SENSOR_STATE.BLOCKED]: 'BLOCKED',
  [SENSOR_STATE.UNKNOWN]: 'UNKNOWN',
}

/**
 * Display-only proximity classification. The thresholds mirror the wall and
 * opening checks used by the bundled drive(sensor) examples; they never feed
 * back into physics, collision, sensor measurement, or autonomous control.
 */
export function getSensorState(distance, cellSize) {
  if (!Number.isFinite(distance) || !Number.isFinite(cellSize) || cellSize <= 0) {
    return SENSOR_STATE.UNKNOWN
  }

  if (distance <= cellSize * 0.6) return SENSOR_STATE.BLOCKED
  if (distance < cellSize * 1.3) return SENSOR_STATE.NEAR
  return SENSOR_STATE.CLEAR
}

export function formatSensorDistance(distance) {
  return Number.isFinite(distance) ? String(Math.round(distance)) : '-'
}

export function formatHeading(angle) {
  if (!Number.isFinite(angle)) return '-'
  const degrees = ((angle * 180) / Math.PI + 360) % 360
  return `${Math.round(degrees)}°`
}

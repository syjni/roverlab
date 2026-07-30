export const DASHBOARD_CAPTURE_SELECTOR = '#dashboard-capture'

export const DASHBOARD_CAPTURE_REQUIRED_IDS = Object.freeze([
  'sensor-front-metric',
  'sensor-left-metric',
  'sensor-right-metric',
  'sensor-right-forward-metric',
  'sensor-rear-metric',
  'vehicle-speed',
  'vehicle-heading',
  'vehicle-control-mode',
  'metric-elapsed',
  'metric-distance',
  'metric-distance-px',
  'metric-collisions',
  'metric-turns',
  'metric-control',
])

export const DASHBOARD_CAPTURE_EXCLUDE_SELECTOR =
  'button, select, [hidden], .hidden, [data-capture-exclude]'

export function getDashboardCaptureRegion(root = document) {
  return root?.querySelector?.(DASHBOARD_CAPTURE_SELECTOR) ?? null
}

export function getDashboardCaptureContentSize(region) {
  if (!region) return { width: 0, height: 0 }
  return {
    width: Math.max(region.scrollWidth || 0, region.clientWidth || 0),
    height: Math.max(region.scrollHeight || 0, region.clientHeight || 0),
  }
}

export function getMissingDashboardCaptureIds(region) {
  if (!region?.querySelector) return [...DASHBOARD_CAPTURE_REQUIRED_IDS]
  return DASHBOARD_CAPTURE_REQUIRED_IDS.filter((id) => !region.querySelector(`#${id}`))
}
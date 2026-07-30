import { captureAndComposePng } from './compositeImage.js'

export const IMAGE_CAPTURE_SCOPE = Object.freeze({
  MAZE: 'maze',
  MAZE_DASHBOARD: 'maze-dashboard',
  DASHBOARD: 'dashboard',
})

export function normalizeImageCaptureScope(scope) {
  return Object.values(IMAGE_CAPTURE_SCOPE).includes(scope) ? scope : IMAGE_CAPTURE_SCOPE.MAZE
}

export function isPngBlob(value) {
  return value?.type === 'image/png' && typeof value.arrayBuffer === 'function'
}

function requireCaptureFunction(value, name) {
  if (typeof value !== 'function') throw new TypeError(`${name} capture function is required.`)
  return value
}

export function createImageCaptureService({ captureMaze, captureDashboard, compose } = {}) {
  const maze = requireCaptureFunction(captureMaze, 'Maze')
  const dashboard = requireCaptureFunction(captureDashboard, 'Dashboard')

  async function capture(scope) {
    const normalizedScope = normalizeImageCaptureScope(scope)
    let result

    if (normalizedScope === IMAGE_CAPTURE_SCOPE.DASHBOARD) {
      result = await dashboard()
    } else if (normalizedScope === IMAGE_CAPTURE_SCOPE.MAZE_DASHBOARD) {
      result = await captureAndComposePng({
        captureMaze: maze,
        captureDashboard: dashboard,
        ...(compose ? { compose } : {}),
      })
    } else {
      result = await maze()
    }

    if (!isPngBlob(result)) {
      throw new TypeError(`The ${normalizedScope} capture path did not return a PNG Blob.`)
    }
    return result
  }

  return Object.freeze({ capture })
}
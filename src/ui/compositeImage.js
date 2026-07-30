export const COMPOSITE_IMAGE_GAP = 32
export const COMPOSITE_MAX_WIDTH = 4096
export const COMPOSITE_MAX_HEIGHT = 4096

function positiveDimension(value, name) {
  const number = Number(value)
  if (!Number.isFinite(number) || number <= 0) throw new TypeError(`${name} must be a positive number.`)
  return number
}

export function calculateCompositeLayout(
  mazeSize,
  dashboardSize,
  {
    gap = COMPOSITE_IMAGE_GAP,
    maxWidth = COMPOSITE_MAX_WIDTH,
    maxHeight = COMPOSITE_MAX_HEIGHT,
  } = {},
) {
  const mazeWidth = positiveDimension(mazeSize?.width, 'maze width')
  const mazeHeight = positiveDimension(mazeSize?.height, 'maze height')
  const dashboardWidth = positiveDimension(dashboardSize?.width, 'dashboard width')
  const dashboardHeight = positiveDimension(dashboardSize?.height, 'dashboard height')
  const safeGap = Math.max(0, Number(gap) || 0)
  const safeMaxWidth = positiveDimension(maxWidth, 'maximum width')
  const safeMaxHeight = positiveDimension(maxHeight, 'maximum height')
  const availableWidth = Math.max(1, safeMaxWidth - safeGap)
  const scale = Math.min(
    1,
    availableWidth / (mazeWidth + dashboardWidth),
    safeMaxHeight / Math.max(mazeHeight, dashboardHeight),
  )

  const scaledMazeWidth = mazeWidth * scale
  const scaledMazeHeight = mazeHeight * scale
  const scaledDashboardWidth = dashboardWidth * scale
  const scaledDashboardHeight = dashboardHeight * scale
  const outputWidth = Math.min(safeMaxWidth, Math.ceil(scaledMazeWidth + safeGap + scaledDashboardWidth))
  const outputHeight = Math.min(safeMaxHeight, Math.ceil(Math.max(scaledMazeHeight, scaledDashboardHeight)))

  return {
    width: outputWidth,
    height: outputHeight,
    scale,
    gap: safeGap,
    maze: { x: 0, y: 0, width: scaledMazeWidth, height: scaledMazeHeight },
    dashboard: {
      x: scaledMazeWidth + safeGap,
      y: 0,
      width: scaledDashboardWidth,
      height: scaledDashboardHeight,
    },
  }
}

export async function decodePngBlob(blob, { createImageBitmapRef = globalThis.createImageBitmap, ImageCtor = globalThis.Image, URLRef = globalThis.URL } = {}) {
  if (!blob) throw new TypeError('PNG blob is required for composition.')
  if (typeof createImageBitmapRef === 'function') return createImageBitmapRef(blob)
  if (typeof ImageCtor !== 'function' || !URLRef?.createObjectURL) {
    throw new Error('This browser cannot decode PNG blobs for composition.')
  }

  return new Promise((resolve, reject) => {
    const url = URLRef.createObjectURL(blob)
    const cleanup = () => URLRef.revokeObjectURL(url)
    let image
    try {
      image = new ImageCtor()
    } catch (error) {
      cleanup()
      reject(error)
      return
    }
    image.onload = () => {
      cleanup()
      resolve(image)
    }
    image.onerror = () => {
      cleanup()
      reject(new Error('A PNG capture could not be decoded for composition.'))
    }
    image.src = url
  })
}

export async function composePngBlobs(
  mazeBlob,
  dashboardBlob,
  {
    decode = decodePngBlob,
    canvasFactory = () => document.createElement('canvas'),
    ...layoutOptions
  } = {},
) {
  let mazeImage
  let dashboardImage
  try {
    const decoded = await Promise.allSettled([decode(mazeBlob), decode(dashboardBlob)])
    const failed = decoded.find((result) => result.status === 'rejected')
    if (failed) {
      for (const result of decoded) {
        if (result.status === 'fulfilled') result.value?.close?.()
      }
      throw failed.reason
    }
    mazeImage = decoded[0].value
    dashboardImage = decoded[1].value
    const layout = calculateCompositeLayout(mazeImage, dashboardImage, layoutOptions)
    const canvas = canvasFactory()
    canvas.width = layout.width
    canvas.height = layout.height
    const context = canvas.getContext?.('2d')
    if (!context) throw new Error('Composite PNG canvas context is unavailable.')

    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, layout.width, layout.height)
    context.drawImage(
      mazeImage,
      layout.maze.x,
      layout.maze.y,
      layout.maze.width,
      layout.maze.height,
    )
    context.drawImage(
      dashboardImage,
      layout.dashboard.x,
      layout.dashboard.y,
      layout.dashboard.width,
      layout.dashboard.height,
    )

    return await new Promise((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob)
        else reject(new Error('Composite canvas returned an empty PNG blob.'))
      }, 'image/png')
    })
  } finally {
    mazeImage?.close?.()
    dashboardImage?.close?.()
  }
}

export async function captureAndComposePng({ captureMaze, captureDashboard, compose = composePngBlobs }) {
  if (typeof captureMaze !== 'function' || typeof captureDashboard !== 'function') {
    throw new TypeError('Both maze and dashboard capture functions are required.')
  }
  const [mazeBlob, dashboardBlob] = await Promise.all([captureMaze(), captureDashboard()])
  return compose(mazeBlob, dashboardBlob)
}
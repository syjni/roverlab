import {
  DASHBOARD_CAPTURE_EXCLUDE_SELECTOR,
  getDashboardCaptureContentSize,
} from './dashboardCapture.js'

const SVG_NS = 'http://www.w3.org/2000/svg'
const XHTML_NS = 'http://www.w3.org/1999/xhtml'
const EXTERNAL_URL = /(?:url\(\s*["']?https?:|^(?:https?:)?\/\/)/i
const RESOURCE_ATTRIBUTES = ['src', 'srcset', 'href', 'poster']

function inlineComputedStyle(source, target, windowRef) {
  const computed = windowRef.getComputedStyle(source)
  for (let index = 0; index < computed.length; index += 1) {
    const property = computed[index]
    const value = computed.getPropertyValue(property)
    if (!EXTERNAL_URL.test(value)) {
      target.style.setProperty(property, value, computed.getPropertyPriority(property))
    }
  }
}

function removeExternalResources(element) {
  for (const attribute of RESOURCE_ATTRIBUTES) {
    const value = element.getAttribute?.(attribute)
    if (value && EXTERNAL_URL.test(value)) element.removeAttribute(attribute)
  }
}

function replaceCanvases(sourceRoot, cloneRoot, documentRef) {
  const sources = [sourceRoot, ...sourceRoot.querySelectorAll('canvas')].filter(
    (element) => element.tagName?.toLowerCase() === 'canvas',
  )
  const clones = [cloneRoot, ...cloneRoot.querySelectorAll('canvas')].filter(
    (element) => element.tagName?.toLowerCase() === 'canvas',
  )

  sources.forEach((canvas, index) => {
    const cloneCanvas = clones[index]
    if (!cloneCanvas || typeof canvas.toDataURL !== 'function') return
    const image = documentRef.createElement('img')
    image.src = canvas.toDataURL('image/png')
    image.width = canvas.width
    image.height = canvas.height
    image.alt = canvas.getAttribute?.('aria-label') || ''
    cloneCanvas.replaceWith(image)
  })
}

export function buildDashboardCaptureSnapshot(
  region,
  { documentRef = document, windowRef = window, serialize = (node) => new XMLSerializer().serializeToString(node) } = {},
) {
  if (!region?.cloneNode || !documentRef?.body || !windowRef?.getComputedStyle) {
    throw new TypeError('Dashboard region does not support DOM capture.')
  }

  const { width, height } = getDashboardCaptureContentSize(region)
  if (width <= 0 || height <= 0) throw new Error('Dashboard capture region has no visible content.')

  const host = documentRef.createElement('div')
  host.dataset.dashboardCaptureTemporary = 'true'
  host.setAttribute('aria-hidden', 'true')
  Object.assign(host.style, {
    position: 'fixed',
    left: '-100000px',
    top: '0',
    width: `${width}px`,
    height: `${height}px`,
    overflow: 'visible',
    pointerEvents: 'none',
  })

  const clone = region.cloneNode(true)
  clone.removeAttribute?.('id')
  clone.dataset.dashboardCaptureClone = 'true'
  Object.assign(clone.style, {
    width: `${width}px`,
    height: 'auto',
    maxHeight: 'none',
    overflow: 'visible',
  })

  host.append(clone)
  documentRef.body.append(host)

  try {
    const sourceElements = [region, ...region.querySelectorAll('*')]
    const cloneElements = [clone, ...clone.querySelectorAll('*')]
    sourceElements.forEach((source, index) => {
      const target = cloneElements[index]
      if (!target) return
      inlineComputedStyle(source, target, windowRef)
      removeExternalResources(target)
    })
    clone.querySelectorAll(DASHBOARD_CAPTURE_EXCLUDE_SELECTOR).forEach((element) => element.remove())
    replaceCanvases(region, clone, documentRef)

    const markup = serialize(clone)
    if (/(?:src|href|poster)=["']https?:|url\(\s*["']?https?:/i.test(markup)) {
      throw new Error('Dashboard capture contains an external network resource.')
    }

    const svg = `<svg xmlns="${SVG_NS}" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><foreignObject width="100%" height="100%"><div xmlns="${XHTML_NS}">${markup}</div></foreignObject></svg>`
    return { svg, width, height, cleanup: () => host.remove() }
  } catch (error) {
    host.remove()
    throw error
  }
}

export function dashboardSvgDataUrl(svg) {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

export function rasterizeDashboardSvg(
  svg,
  width,
  height,
  {
    documentRef = document,
    ImageCtor = Image,
    pixelRatio = Math.max(1, window.devicePixelRatio || 1),
  } = {},
) {
  return new Promise((resolve, reject) => {
    let image
    try {
      image = new ImageCtor()
    } catch (error) {
      reject(error)
      return
    }
    image.onload = () => {
      try {
        const canvas = documentRef.createElement('canvas')
        canvas.width = Math.ceil(width * pixelRatio)
        canvas.height = Math.ceil(height * pixelRatio)
        const context = canvas.getContext('2d')
        if (!context) throw new Error('Dashboard PNG canvas context is unavailable.')
        context.scale(pixelRatio, pixelRatio)
        context.drawImage(image, 0, 0, width, height)
        canvas.toBlob((blob) => {
          if (blob) resolve(blob)
          else reject(new Error('Dashboard canvas returned an empty PNG blob.'))
        }, 'image/png')
      } catch (error) {
        reject(error)
      }
    }
    image.onerror = () => {
      reject(new Error('Dashboard SVG could not be rendered.'))
    }
    image.src = dashboardSvgDataUrl(svg)
  })
}
export async function captureDashboardDom(region, options = {}) {
  let snapshot
  try {
    snapshot = (options.buildSnapshot || buildDashboardCaptureSnapshot)(region, options)
    return await (options.rasterize || rasterizeDashboardSvg)(
      snapshot.svg,
      snapshot.width,
      snapshot.height,
      options,
    )
  } finally {
    snapshot?.cleanup?.()
  }
}
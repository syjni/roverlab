import { isPngBlob, normalizeImageCaptureScope } from './imageCaptureService.js'

const INVALID_FILENAME_CHARACTERS = /[^\p{L}\p{N}._-]+/gu
const TRAILING_PNG = /(?:\.png)+$/i

function pad2(value) {
  return String(value).padStart(2, '0')
}

export function formatCaptureTimestamp(date = new Date()) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) throw new TypeError('A valid capture date is required.')
  return `${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}-${pad2(date.getHours())}${pad2(date.getMinutes())}${pad2(date.getSeconds())}`
}

export function sanitizeFilenameSegment(value, fallback = 'unknown') {
  const normalized = String(value ?? '')
    .normalize('NFC')
    .replace(TRAILING_PNG, '')
    .replace(INVALID_FILENAME_CHARACTERS, '-')
    .replace(/-+/g, '-')
    .replace(/^[.-]+|[.-]+$/g, '')
  return normalized || fallback
}

export function ensurePngExtension(filename) {
  const base = String(filename ?? '').trim().replace(TRAILING_PNG, '')
  return `${base || 'roverlab-capture'}.png`
}

export function buildCaptureFilename({ scope, maze, algorithm, now = new Date() } = {}) {
  const safeScope = normalizeImageCaptureScope(scope)
  const parts = [
    'roverlab',
    safeScope,
    sanitizeFilenameSegment(maze, 'maze'),
    sanitizeFilenameSegment(algorithm, 'algorithm'),
    formatCaptureTimestamp(now),
  ]
  return ensurePngExtension(parts.join('-'))
}

export function downloadPngBlob(blob, filename, { documentRef = document, URLRef = URL } = {}) {
  if (!isPngBlob(blob)) throw new TypeError('A PNG Blob is required for download.')
  if (!documentRef?.body || typeof documentRef.createElement !== 'function') {
    throw new TypeError('A document body is required for download.')
  }
  if (!URLRef?.createObjectURL || !URLRef?.revokeObjectURL) {
    throw new TypeError('Object URL support is required for download.')
  }

  const objectUrl = URLRef.createObjectURL(blob)
  let anchor = null
  try {
    anchor = documentRef.createElement('a')
    anchor.href = objectUrl
    anchor.download = ensurePngExtension(filename)
    anchor.hidden = true
    documentRef.body.append(anchor)
    anchor.click()
    return anchor.download
  } finally {
    anchor?.remove?.()
    URLRef.revokeObjectURL(objectUrl)
  }
}
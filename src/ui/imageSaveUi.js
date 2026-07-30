import { RUN_STATUS } from '../game/RunManager.js'

export const IMAGE_SAVE_SCOPES = Object.freeze([
  { value: 'maze', label: '\uBBF8\uB85C\uB9CC' },
  { value: 'maze-dashboard', label: '\uBBF8\uB85C + \uACC4\uAE30\uD310' },
  { value: 'dashboard', label: '\uACC4\uAE30\uD310\uB9CC' },
])

const IMAGE_SAVE_DISABLED_REASON = '\uC8FC\uD589\uC744 \uC77C\uC2DC\uC815\uC9C0\uD558\uAC70\uB098 \uC644\uB8CC\uD558\uBA74 \uC774\uBBF8\uC9C0\uB97C \uC800\uC7A5\uD560 \uC218 \uC788\uC2B5\uB2C8\uB2E4.'

export function isImageSaveAvailable(status) {
  return status === RUN_STATUS.PAUSED || status === RUN_STATUS.FINISHED
}

export function getImageSaveUiState(status, { processing = false } = {}) {
  if (processing) {
    return {
      disabled: true,
      label: '이미지 저장 처리 중',
      description: '선택한 범위를 PNG로 캡처하고 있습니다.',
    }
  }

  if (isImageSaveAvailable(status)) {
    return {
      disabled: false,
      label: '\uC774\uBBF8\uC9C0 \uC800\uC7A5',
      description: '\uC120\uD0DD\uD55C \uBC94\uC704\uC758 \uC774\uBBF8\uC9C0\uB97C PNG\uB85C \uC800\uC7A5\uD569\uB2C8\uB2E4.',
    }
  }

  return {
    disabled: true,
    label: `\uC774\uBBF8\uC9C0 \uC800\uC7A5 \uBD88\uAC00. ${IMAGE_SAVE_DISABLED_REASON}`,
    description: IMAGE_SAVE_DISABLED_REASON,
  }
}

export function syncImageSaveUi(button, status, { helpElement = null, processing = false, message = null } = {}) {
  if (!button) return
  const state = getImageSaveUiState(status, { processing })
  button.disabled = state.disabled
  button.setAttribute('aria-label', state.label)
  button.title = state.label
  button.setAttribute('aria-busy', processing ? 'true' : 'false')
  if (helpElement) helpElement.textContent = message ?? state.description
}

export function getImageCaptureScopeLabel(scope) {
  return IMAGE_SAVE_SCOPES.find((option) => option.value === scope)?.label ?? IMAGE_SAVE_SCOPES[0].label
}

export function formatImageSaveSuccess(scope, filename) {
  return `${getImageCaptureScopeLabel(scope)} 이미지 저장이 완료되었습니다: ${filename}`
}

export function formatImageSaveFailure(scope, error) {
  const reason = error instanceof Error && error.message.trim()
    ? error.message.trim()
    : '알 수 없는 캡처 오류'
  return `${getImageCaptureScopeLabel(scope)} 이미지 저장에 실패했습니다. 원인: ${reason}`
}
export function captureMazeCanvas(canvas) {
  if (!canvas || typeof canvas.toBlob !== 'function') {
    return Promise.reject(new TypeError('Maze canvas does not support PNG capture.'))
  }

  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob((blob) => {
        if (blob === null) {
          reject(new Error('Maze canvas returned an empty PNG blob.'))
          return
        }
        resolve(blob)
      }, 'image/png')
    } catch (error) {
      reject(error)
    }
  })
}

import { RUN_STATUS } from '../game/RunManager.js'
import { isImageSaveAvailable } from './imageSaveUi.js'

export function createImageCaptureState({ onInvalidate = null } = {}) {
  let status = RUN_STATUS.IDLE
  let revision = 0
  let latest = null
  let activeToken = null

  function clearLatest() {
    latest = null
    onInvalidate?.()
  }

  function invalidate() {
    revision += 1
    activeToken = null
    clearLatest()
  }

  function sync(nextStatus) {
    if (nextStatus !== status) {
      status = nextStatus
      invalidate()
    } else if (!isImageSaveAvailable(status) && (latest !== null || activeToken !== null)) {
      invalidate()
    }
    return isImageSaveAvailable(status)
  }

  function begin() {
    if (!isImageSaveAvailable(status) || activeToken !== null) return null
    activeToken = Object.freeze({ revision, status })
    return activeToken
  }

  function isCurrent(token) {
    return Boolean(
      token &&
      token === activeToken &&
      token.revision === revision &&
      token.status === status &&
      isImageSaveAvailable(status),
    )
  }

  function commit(token, blob) {
    if (!isCurrent(token)) return false
    latest = blob
    activeToken = null
    return true
  }

  function fail(token) {
    if (!isCurrent(token)) return false
    activeToken = null
    clearLatest()
    return true
  }

  function getSnapshot() {
    const available = isImageSaveAvailable(status)
    return Object.freeze({
      status,
      revision,
      latest,
      available,
      processing: activeToken !== null,
      canStart: available && activeToken === null,
    })
  }

  return Object.freeze({ sync, begin, commit, fail, invalidate, isCurrent, getSnapshot })
}
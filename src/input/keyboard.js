/** 방향키와 WASD를 모두 지원하는 키보드 입력 상태 추적기. */
const KEY_MAP = {
  ArrowUp: 'forward',
  KeyW: 'forward',
  ArrowDown: 'backward',
  KeyS: 'backward',
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
}

export function isKeyboardControlTarget(eventTarget) {
  return Boolean(eventTarget?.closest?.('input, select, textarea, button, a, [contenteditable="true"]'))
}

export function createKeyboardInput(target = window) {
  const state = { forward: false, backward: false, left: false, right: false }

  function setKey(code, isDown, event) {
    const action = KEY_MAP[code]
    if (!action) return
    state[action] = isDown
    // 방향키로 페이지가 스크롤되는 것을 방지
    event?.preventDefault?.()
  }

  const onKeyDown = (e) => {
    if (isKeyboardControlTarget(e.target)) return
    setKey(e.code, true, e)
  }
  const onKeyUp = (e) => {
    const action = KEY_MAP[e.code]
    if (!action) return
    state[action] = false
    if (!isKeyboardControlTarget(e.target)) e.preventDefault()
  }

  target.addEventListener('keydown', onKeyDown)
  target.addEventListener('keyup', onKeyUp)

  return {
    getState: () => ({ ...state }),
    dispose: () => {
      target.removeEventListener('keydown', onKeyDown)
      target.removeEventListener('keyup', onKeyUp)
    },
  }
}

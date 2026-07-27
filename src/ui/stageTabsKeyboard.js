/**
 * 스테이지 탭의 키보드 탐색 로직(순수 함수, DOM 비의존).
 *
 * WAI-ARIA APG의 tabs 패턴 중 "manual activation"을 따른다: 화살표 키는 포커스만 옮기고,
 * 실제 탭 전환(패널 표시 변경)은 Enter/Space에서만 일어난다. 이 탭셋은 코드 편집기를 담고
 * 있어서 automatic activation(화살표 = 즉시 전환)을 쓰면, 코드 탭에서 편집 중 ←를 누르는
 * 순간 즉시 select('canvas')가 불려 편집기 패널이 hidden 처리되고 포커스가 튄다.
 *
 * DOM 이벤트 배선은 stageTabs.js가 담당하고, 여기서는 순수 계산만 한다 - 그래야 jsdom 없이도
 * node:test로 이동/활성화 로직을 검증할 수 있다.
 */

const MOVE_DELTA = {
  ArrowRight: 1,
  ArrowDown: 1,
  ArrowLeft: -1,
  ArrowUp: -1,
}

/**
 * 화살표/Home/End 입력에 대해 다음에 포커스를 줄 탭의 인덱스를 계산한다.
 * 처리하지 않는 키(활성화 키 포함)는 null을 반환한다 - 호출부가 activation 여부를 따로 판단한다.
 *
 * @param {string} key event.key
 * @param {number} currentIndex 현재 포커스된 탭의 인덱스
 * @param {number} tabCount 전체 탭 개수
 * @returns {number|null}
 */
export function getNextFocusIndex(key, currentIndex, tabCount) {
  if (tabCount <= 0) return null

  if (key in MOVE_DELTA) {
    return (currentIndex + MOVE_DELTA[key] + tabCount) % tabCount
  }
  if (key === 'Home') return 0
  if (key === 'End') return tabCount - 1
  return null
}

/** Enter/Space만 지금 포커스된 탭을 "활성화"한다(선택 반영). */
export function isActivationKey(key) {
  return key === 'Enter' || key === ' ' || key === 'Spacebar'
}

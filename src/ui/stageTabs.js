import { getNextFocusIndex, isActivationKey } from './stageTabsKeyboard.js'

/**
 * 중앙 스테이지의 탭 전환 (시뮬레이션 캔버스 ↔ drive(sensor) 코드 편집기).
 *
 * 이전 레이아웃의 "코드 패널 확장 버튼"을 대체한다. 캔버스가 화면의 시각적 중심을
 * 유지해야 하므로, 코드 편집기는 같은 영역을 탭으로 차지하고 필요할 때만 앞으로 나온다.
 *
 * 주의: 숨겨진(display:none) 동안에는 .maze-stage의 clientWidth/Height가 0이 되어
 * canvasFit이 계산을 건너뛴다. 그래서 캔버스 탭으로 돌아올 때 리사이즈를 한 번 예약한다.
 *
 * 키보드 접근성: roving tabindex + manual activation(WAI-ARIA APG). 화살표/Home/End는
 * 포커스만 옮기고(tabIndex 0인 탭만 Tab 키 순환에 들어온다), Enter/Space에서만 실제로
 * 탭을 전환한다. 이동 계산 자체는 stageTabsKeyboard.js의 순수 함수에 위임한다.
 *
 * @param {{onShowCanvas?: () => void, onChange?: (tabId: string) => void, root?: ParentNode}} options
 * @returns {{select(tabId: string): void, getActive(): string}}
 */
export function createStageTabs({ onShowCanvas, onChange, root = document } = {}) {
  const tabs = Array.from(root.querySelectorAll('[data-stage-tab]'))
  const panels = Array.from(root.querySelectorAll('[data-stage-panel]'))
  let active = tabs.find((tab) => tab.getAttribute('aria-selected') === 'true')?.dataset.stageTab ?? 'canvas'

  function syncTabindex() {
    for (const tab of tabs) {
      tab.tabIndex = tab.dataset.stageTab === active ? 0 : -1
    }
  }

  function select(tabId) {
    // 알 수 없는 tabId는 무시한다 - 그러지 않으면 아래 두 루프가 "일치하는 탭 없음"으로
    // 평가되어 aria-selected가 전부 false, 모든 패널이 hidden=true가 된다(패널이 통째로
    // 사라지는 사고). 설정 복원처럼 외부에서 들어온 값을 그대로 넘길 수 있는 호출부에서 중요하다.
    if (!tabs.some((tab) => tab.dataset.stageTab === tabId)) return

    active = tabId

    for (const tab of tabs) {
      tab.setAttribute('aria-selected', String(tab.dataset.stageTab === tabId))
    }
    for (const panel of panels) {
      panel.hidden = panel.dataset.stagePanel !== tabId
    }
    syncTabindex()

    if (tabId === 'canvas') onShowCanvas?.()
    onChange?.(tabId)
  }

  for (const tab of tabs) {
    tab.addEventListener('click', () => select(tab.dataset.stageTab))

    tab.addEventListener('keydown', (event) => {
      const currentIndex = tabs.indexOf(tab)
      const nextIndex = getNextFocusIndex(event.key, currentIndex, tabs.length)
      if (nextIndex !== null) {
        // 포커스만 옮긴다 - select()는 부르지 않는다(automatic activation이 아니다).
        event.preventDefault()
        tabs[nextIndex].focus()
        return
      }
      if (isActivationKey(event.key)) {
        event.preventDefault()
        select(tab.dataset.stageTab)
      }
    })
  }

  syncTabindex()

  return {
    select,
    getActive: () => active,
  }
}

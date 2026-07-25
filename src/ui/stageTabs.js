/**
 * 중앙 스테이지의 탭 전환 (시뮬레이션 캔버스 ↔ drive(sensor) 코드 편집기).
 *
 * 이전 레이아웃의 "코드 패널 확장 버튼"을 대체한다. 캔버스가 화면의 시각적 중심을
 * 유지해야 하므로, 코드 편집기는 같은 영역을 탭으로 차지하고 필요할 때만 앞으로 나온다.
 *
 * 주의: 숨겨진(display:none) 동안에는 .maze-stage의 clientWidth/Height가 0이 되어
 * canvasFit이 계산을 건너뛴다. 그래서 캔버스 탭으로 돌아올 때 리사이즈를 한 번 예약한다.
 *
 * @param {{onShowCanvas?: () => void, onChange?: (tabId: string) => void}} options
 * @returns {{select(tabId: string): void, getActive(): string}}
 */
export function createStageTabs({ onShowCanvas, onChange } = {}) {
  const tabs = Array.from(document.querySelectorAll('[data-stage-tab]'))
  const panels = Array.from(document.querySelectorAll('[data-stage-panel]'))
  let active = tabs.find((tab) => tab.getAttribute('aria-selected') === 'true')?.dataset.stageTab ?? 'canvas'

  function select(tabId) {
    active = tabId

    for (const tab of tabs) {
      tab.setAttribute('aria-selected', String(tab.dataset.stageTab === tabId))
    }
    for (const panel of panels) {
      panel.hidden = panel.dataset.stagePanel !== tabId
    }

    if (tabId === 'canvas') onShowCanvas?.()
    onChange?.(tabId)
  }

  for (const tab of tabs) {
    tab.addEventListener('click', () => select(tab.dataset.stageTab))
  }

  return {
    select,
    getActive: () => active,
  }
}

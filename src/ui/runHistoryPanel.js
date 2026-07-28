/**
 * 하단 "알고리즘 비교 + 최근 실행 기록" 패널의 DOM 렌더러.
 *
 * 두 개의 컬렉션을 다룬다 (개발 스펙 3-2 / 4-4의 역할 분리를 그대로 옮긴 것):
 *   - historyStore: 주행이 끝나면 자동으로 쌓이는 "실행 로그"(RunHistory).
 *   - compareStore: 사용자가 "비교에 추가"로 직접 고른 결과들(비교 뷰의 데이터 소스).
 * 둘 다 같은 save/list/remove/clear 인터페이스라서, 나중에 어느 쪽이든 영속 저장소로
 * 갈아끼울 때 이 파일은 바뀌지 않는다.
 *
 * 값 계산/포맷은 전부 runHistoryUi.js(순수 모듈)가 하고, 이 파일은 뷰모델을 받아
 * 요소를 만들고 텍스트만 채운다.
 */

import { toCompareView, toHistoryItemView } from './runHistoryUi.js'
import { computeCompareChartLayout, drawCompareChart, resolveChartColor } from './compareChart.js'

function el(tag, className, text) {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

function compareNumberCell(text, isBest) {
  const node = el('span', 'compare-num', text)
  if (isBest) node.dataset.best = 'true'
  return node
}

/** F5: "설정" 컬럼 셀. formatTuningBadge(runHistoryUi.js)가 만든 뷰모델을 그대로 옮긴다. */
function tuningCell(row) {
  const node = el('span', 'tuning-badge', row.tuningText)
  node.dataset.variant = row.tuningVariant
  node.title = row.tuningTitle
  return node
}

/**
 * @param {{
 *   historyStore: {list(): object[], save(r: object): object|null, remove(id: string): boolean, clear(): void},
 *   compareStore: {list(): object[], save(r: object): object|null, remove(id: string): boolean, clear(): void},
 *   knownAlgorithmIds?: string[],
 *   onRerun?: (result: object) => void,
 * }} options
 *   onRerun: 기록 항목의 "다시 실행"을 눌렀을 때. 미로 스냅샷 복원과 코드 로드는 호출부가 한다
 *   (이 파일은 엔진을 모른다). 스냅샷이 없는 옛 기록에서는 버튼이 비활성이라 호출되지 않는다.
 * @returns {{render(): void, addToCompare(result: object): boolean}}
 */
export function createRunHistoryPanel({ historyStore, compareStore, knownAlgorithmIds = [], onRerun }) {
  const compareRows = document.querySelector('#compare-rows')
  const compareEmpty = document.querySelector('#compare-empty')
  const compareCount = document.querySelector('#compare-count')
  const compareContext = document.querySelector('#compare-context')
  const compareTuningWarning = document.querySelector('#compare-tuning-warning')
  const historyList = document.querySelector('#history-list')
  const historyEmpty = document.querySelector('#history-empty')
  const clearHistoryBtn = document.querySelector('#clear-history-btn')

  // 표 / 차트 토글
  const compareTable = document.querySelector('#compare-table')
  const compareChartWrap = document.querySelector('#compare-chart-wrap')
  const compareChart = document.querySelector('#compare-chart')
  const compareViewButtons = [...document.querySelectorAll('#compare-view-tabs [data-compare-view]')]
  /** 'table' | 'chart' */
  let compareViewMode = 'table'

  /** 같은 실행을 두 번 담지 않는다. */
  function isInCompare(id) {
    return compareStore.list().some((entry) => entry.id === id)
  }

  function addToCompare(result) {
    if (!result || isInCompare(result.id)) return false
    const saved = compareStore.save(result)
    if (!saved) return false
    render()
    return true
  }

  /**
   * 차트를 그린다. 캔버스 크기는 CSS 폭과 레이아웃이 계산한 높이로 맞춘다.
   * devicePixelRatio를 곱한 물리 해상도를 쓰되 ctx에 같은 배율을 걸어, 그리는 코드는 CSS
   * 픽셀 좌표만 다루게 한다(canvasFit.js와 같은 방식).
   */
  function renderChart(view) {
    if (!compareChart || compareViewMode !== 'chart') return
    const ctx = compareChart.getContext('2d')
    if (!ctx) return

    const cssWidth = Math.max(240, Math.round(compareChart.getBoundingClientRect().width) || 320)
    const layout = computeCompareChartLayout({ rows: view.rows, width: cssWidth })
    const dpr = window.devicePixelRatio || 1

    compareChart.style.height = `${layout.height}px`
    compareChart.width = Math.max(1, Math.round(layout.width * dpr))
    compareChart.height = Math.max(1, Math.round(layout.height * dpr))
    // width/height 대입은 변환과 내용을 리셋하므로 매번 다시 건다.
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

    drawCompareChart(ctx, {
      layout,
      // CSS 변수는 Canvas가 해석하지 못한다 - 캔버스 기준으로 실제 색을 뽑아 쓴다.
      colorOf: (color) => resolveChartColor(color, compareChart),
    })
  }

  function syncCompareViewMode() {
    for (const button of compareViewButtons) {
      button.setAttribute('aria-pressed', String(button.dataset.compareView === compareViewMode))
    }
    const showChart = compareViewMode === 'chart'
    compareTable?.classList.toggle('hidden', showChart)
    compareChartWrap?.classList.toggle('hidden', !showChart)
  }

  for (const button of compareViewButtons) {
    button.addEventListener('click', () => {
      compareViewMode = button.dataset.compareView === 'chart' ? 'chart' : 'table'
      syncCompareViewMode()
      render()
    })
  }

  // 패널 폭이 바뀌면 차트를 다시 그린다(표는 CSS 그리드라 그럴 필요가 없다).
  if (typeof ResizeObserver !== 'undefined' && compareChartWrap) {
    new ResizeObserver(() => {
      if (compareViewMode === 'chart') renderChart(toCompareView(compareStore.list(), knownAlgorithmIds))
    }).observe(compareChartWrap)
  }

  function renderCompare(view) {
    // 차트 뷰에서도 개수/문맥 문구와 빈 상태는 같은 값을 쓴다.
    renderChart(view)
    if (!compareRows) return
    compareRows.replaceChildren()

    for (const row of view.rows) {
      const line = el('div', 'compare-row compare-body-row')
      line.setAttribute('role', 'row')

      const algo = el('div', 'compare-algo')
      const dot = el('span', 'compare-algo-dot')
      dot.style.background = row.color
      const name = el('div', 'compare-algo-name')
      name.append(el('strong', null, row.algorithmLabel))
      name.append(
        el(
          'small',
          null,
          row.isDifferentMaze
            ? `${row.mazeText} · 다른 미로 · ${row.runModeText}`
            : `${row.mazeText} · ${row.runModeText} · ${row.recordedAtText}`,
        ),
      )
      algo.append(dot, name)

      const outcome = el('span', 'result-pill', row.outcomeText)
      outcome.dataset.status = row.status

      // 행 제거: 저장소에 remove(id)는 원래 있었고 UI만 없었다.
      const removeBtn = el('button', 'row-remove', '×')
      removeBtn.type = 'button'
      removeBtn.title = '이 행을 비교표에서 제거'
      removeBtn.setAttribute('aria-label', `${row.algorithmLabel} 결과를 비교표에서 제거`)
      removeBtn.addEventListener('click', () => {
        compareStore.remove(row.id)
        render()
      })

      line.append(
        algo,
        outcome,
        compareNumberCell(row.elapsedText, row.bestElapsed),
        compareNumberCell(row.distanceText, row.bestDistance),
        compareNumberCell(row.collisionsText, row.bestCollisions),
        compareNumberCell(row.turnsText, row.bestTurns),
        tuningCell(row),
        removeBtn,
      )
      compareRows.append(line)
    }

    if (compareCount) compareCount.textContent = `${view.count}개`
    if (compareEmpty) compareEmpty.classList.toggle('hidden', !view.isEmpty)
    // 담긴 결과가 없으면 차트 대신 안내 문구만 보인다(빈 캔버스를 띄우지 않는다).
    compareChartWrap?.classList.toggle('hidden', compareViewMode !== 'chart' || view.isEmpty)
    compareTable?.classList.toggle('hidden', compareViewMode === 'chart')
    // F5(PRD 7-5 (2)): 기준 행과 설정이 다른 행이 섞여 있으면 별도 배너로 경고한다 -
    // hasMixedMazes와 별개 신호라(같은 미로에서도 설정만 다를 수 있다) 문맥 문구에 욱여넣지 않는다.
    compareTuningWarning?.classList.toggle('hidden', view.isEmpty || !view.hasMixedTuning)
    if (compareContext) {
      compareContext.textContent = view.isEmpty
        ? '주행이 끝난 뒤 결과를 담으면 같은 표에서 나란히 비교할 수 있습니다'
        : view.hasMixedMazes
          ? `기준 미로 ${view.baselineMazeText} · 미로가 다른 행은 따로 표시했습니다 · ★는 완주 결과 중 최소값`
          : `미로 ${view.baselineMazeText} · 시간·거리·충돌·회전은 낮을수록 좋습니다 · ★는 완주 결과 중 최소값`
    }
  }

  function renderHistory(results) {
    if (!historyList) return
    historyList.replaceChildren()

    for (const result of results) {
      const view = toHistoryItemView(result, knownAlgorithmIds)
      const item = el('li', 'history-item')

      const dot = el('span', 'history-dot')
      dot.style.background = view.color

      const body = el('div', 'history-body')
      body.append(el('strong', null, view.algorithmLabel))
      body.append(el('small', null, view.metaText))

      const pill = el('span', 'result-pill', view.outcomeText)
      pill.dataset.status = view.status

      const added = isInCompare(view.id)
      const addBtn = el('button', 'history-add', added ? '비교 중' : '비교')
      addBtn.type = 'button'
      addBtn.disabled = added
      addBtn.title = added ? '이미 비교표에 있습니다' : '이 결과를 비교표에 추가'
      addBtn.addEventListener('click', () => addToCompare(result))

      // "이 미로로 다시 실행": mazeSnapshot이 있는 기록만 가능하다. 스냅샷이 없으면 어떤 미로에서
      // 나온 결과인지 복원할 수 없으므로, 그럴듯하게 다른 미로로 실행하는 대신 비활성으로 둔다.
      const canRerun = Boolean(result?.mazeSnapshot) && typeof onRerun === 'function'
      const rerunBtn = el('button', 'history-rerun', '다시 실행')
      rerunBtn.type = 'button'
      rerunBtn.disabled = !canRerun
      rerunBtn.title = canRerun
        ? '이 미로와 코드를 그대로 불러옵니다'
        : '이 기록에는 미로 스냅샷이 없어 복원할 수 없습니다'
      if (canRerun) rerunBtn.addEventListener('click', () => onRerun(result))

      item.append(dot, body, pill, addBtn, rerunBtn)
      historyList.append(item)
    }

    const isEmpty = results.length === 0
    if (historyEmpty) historyEmpty.classList.toggle('hidden', !isEmpty)
    historyList.classList.toggle('hidden', isEmpty)
    if (clearHistoryBtn) clearHistoryBtn.disabled = isEmpty && compareStore.list().length === 0
  }

  function render() {
    renderCompare(toCompareView(compareStore.list(), knownAlgorithmIds))
    renderHistory(historyStore.list())
  }

  clearHistoryBtn?.addEventListener('click', () => {
    historyStore.clear()
    compareStore.clear()
    render()
  })

  return { render, addToCompare }
}

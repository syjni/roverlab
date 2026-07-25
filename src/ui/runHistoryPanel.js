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

/**
 * @param {{
 *   historyStore: {list(): object[], save(r: object): object|null, clear(): void},
 *   compareStore: {list(): object[], save(r: object): object|null, clear(): void},
 *   knownAlgorithmIds?: string[],
 * }} options
 * @returns {{render(): void, addToCompare(result: object): boolean}}
 */
export function createRunHistoryPanel({ historyStore, compareStore, knownAlgorithmIds = [] }) {
  const compareRows = document.querySelector('#compare-rows')
  const compareEmpty = document.querySelector('#compare-empty')
  const compareCount = document.querySelector('#compare-count')
  const compareContext = document.querySelector('#compare-context')
  const historyList = document.querySelector('#history-list')
  const historyEmpty = document.querySelector('#history-empty')
  const clearHistoryBtn = document.querySelector('#clear-history-btn')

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

  function renderCompare(view) {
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

      line.append(
        algo,
        outcome,
        compareNumberCell(row.elapsedText, row.bestElapsed),
        compareNumberCell(row.distanceText, row.bestDistance),
        compareNumberCell(row.collisionsText, row.bestCollisions),
        compareNumberCell(row.turnsText, row.bestTurns),
      )
      compareRows.append(line)
    }

    if (compareCount) compareCount.textContent = `${view.count}개`
    if (compareEmpty) compareEmpty.classList.toggle('hidden', !view.isEmpty)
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

      item.append(dot, body, pill, addBtn)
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

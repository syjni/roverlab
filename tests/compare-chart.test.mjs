/**
 * 비교 차트: 좌표 계산(순수 함수)과 색 해석만 검증한다. 실제 칠하기는 jsdom 스모크로 확인한다.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import {
  CHART_METRICS,
  CHART_STYLE,
  computeCompareChartLayout,
  extractCssVarName,
  resolveChartColor,
} from '../src/ui/compareChart.js'
import { createRunResult } from '../src/game/RunHistory.js'
import { toCompareView } from '../src/ui/runHistoryUi.js'

function snapshot(overrides = {}) {
  return {
    status: 'finished',
    success: true,
    elapsedMs: 4000,
    distancePx: 400,
    distanceCells: 10,
    collisions: 1,
    turns: 4,
    controlMode: 'auto',
    runMode: 'easy',
    mazeSize: { rows: 12, cols: 12 },
    ...overrides,
  }
}

function viewOf(results) {
  return toCompareView(results, ['left-hand', 'right-hand'])
}

test('지표마다 그룹을 만들고, 행 수만큼 막대를 만든다', () => {
  const view = viewOf([
    createRunResult({ snapshot: snapshot(), algorithmId: 'left-hand', mazeId: 'a#1', id: '1' }),
    createRunResult({ snapshot: snapshot({ elapsedMs: 8000 }), algorithmId: 'right-hand', mazeId: 'a#1', id: '2' }),
  ])

  const layout = computeCompareChartLayout({ rows: view.rows, width: 600 })
  assert.equal(layout.groups.length, CHART_METRICS.length)
  for (const group of layout.groups) assert.equal(group.bars.length, 2)
  assert.deepEqual(
    layout.groups.map((group) => group.label),
    CHART_METRICS.map((metric) => metric.label),
  )
})

test('막대 길이는 같은 지표 안의 최대값 기준이고, 트랙을 넘지 않는다', () => {
  const view = viewOf([
    createRunResult({ snapshot: snapshot({ elapsedMs: 2000 }), mazeId: 'a#1', id: 'fast' }),
    createRunResult({ snapshot: snapshot({ elapsedMs: 4000 }), mazeId: 'a#1', id: 'slow' }),
  ])

  const layout = computeCompareChartLayout({ rows: view.rows, width: 600 })
  const elapsed = layout.groups[0].bars
  const byId = Object.fromEntries(elapsed.map((bar) => [bar.id, bar]))

  assert.equal(byId.slow.width, layout.trackWidth, '최대값 막대는 트랙을 꽉 채운다')
  assert.ok(Math.abs(byId.fast.width - layout.trackWidth / 2) <= 1, '절반 값은 절반 길이')
  for (const group of layout.groups) {
    for (const bar of group.bars) assert.ok(bar.width <= layout.trackWidth)
  }
})

test('값이 0이어도 막대가 완전히 사라지지 않는다 (행이 있다는 건 보여야 한다)', () => {
  const view = viewOf([
    createRunResult({ snapshot: snapshot({ collisions: 0 }), mazeId: 'a#1', id: 'clean' }),
    createRunResult({ snapshot: snapshot({ collisions: 5 }), mazeId: 'a#1', id: 'crashy' }),
  ])

  const collisions = computeCompareChartLayout({ rows: view.rows, width: 600 }).groups[2]
  const clean = collisions.bars.find((bar) => bar.id === 'clean')
  assert.equal(clean.value, 0)
  assert.equal(clean.width, CHART_STYLE.minBarWidth)
})

test('모든 값이 0인 지표도 안전하다 (0으로 나누지 않는다)', () => {
  const view = viewOf([
    createRunResult({ snapshot: snapshot({ collisions: 0 }), mazeId: 'a#1', id: '1' }),
    createRunResult({ snapshot: snapshot({ collisions: 0 }), mazeId: 'a#1', id: '2' }),
  ])
  const collisions = computeCompareChartLayout({ rows: view.rows, width: 600 }).groups[2]
  for (const bar of collisions.bars) assert.equal(bar.width, CHART_STYLE.minBarWidth)
})

test('막대는 서로 겹치지 않고 위에서 아래로 쌓인다', () => {
  const view = viewOf([
    createRunResult({ snapshot: snapshot(), mazeId: 'a#1', id: '1' }),
    createRunResult({ snapshot: snapshot(), mazeId: 'a#1', id: '2' }),
    createRunResult({ snapshot: snapshot(), mazeId: 'a#1', id: '3' }),
  ])

  const layout = computeCompareChartLayout({ rows: view.rows, width: 600 })
  const allBars = layout.groups.flatMap((group) => group.bars)
  for (let i = 1; i < allBars.length; i += 1) {
    assert.ok(allBars[i].y >= allBars[i - 1].y + allBars[i - 1].height, '막대가 겹친다')
  }
  const last = allBars[allBars.length - 1]
  assert.ok(layout.height >= last.y + last.height, '캔버스 높이가 마지막 막대를 담지 못한다')
})

test('빈 목록도 안전하고, 높이가 0이 되지 않는다', () => {
  const layout = computeCompareChartLayout({ rows: [], width: 400 })
  assert.equal(layout.groups.every((group) => group.bars.length === 0), true)
  assert.ok(layout.height > 0)
})

test('표의 ★와 "다른 미로" 표시를 차트도 그대로 쓴다 (두 뷰가 어긋나지 않게)', () => {
  const view = viewOf([
    createRunResult({ snapshot: snapshot({ elapsedMs: 3000 }), mazeId: 'a#1', id: 'best' }),
    createRunResult({ snapshot: snapshot({ elapsedMs: 9000 }), mazeId: 'a#1', id: 'worse' }),
    createRunResult({ snapshot: snapshot({ elapsedMs: 500 }), mazeId: 'b#2', id: 'other-maze' }),
  ])

  const elapsed = computeCompareChartLayout({ rows: view.rows, width: 600 }).groups[0].bars
  const byId = Object.fromEntries(elapsed.map((bar) => [bar.id, bar]))

  assert.equal(byId.best.isBest, true)
  assert.equal(byId['other-maze'].isBest, false)
  assert.equal(byId['other-maze'].muted, true, '기준 미로가 아닌 행은 흐리게 그린다')
})

test('CSS 변수 참조를 알아내고, 해석할 수 없으면 폴백 색을 쓴다', () => {
  assert.equal(extractCssVarName('var(--algo-b)'), '--algo-b')
  assert.equal(extractCssVarName('var( --algo-c )'), '--algo-c')
  assert.equal(extractCssVarName('#ff0000'), null)
  assert.equal(extractCssVarName(undefined), null)

  // Node에는 window가 없다 - 여기서 던지면 차트가 통째로 안 그려진다.
  assert.equal(resolveChartColor('#123456'), '#123456')
  assert.equal(resolveChartColor('var(--algo-b)', null, '#000'), '#000')
})

test('index.html의 표/차트 토글 값이 두 개뿐이다', () => {
  const html = readFileSync(fileURLToPath(new URL('../index.html', import.meta.url)), 'utf8')
  const views = [...html.matchAll(/data-compare-view="([^"]*)"/g)].map((m) => m[1])
  assert.deepEqual(views.sort(), ['chart', 'table'])
  assert.ok(html.includes('id="compare-chart"'))
  assert.ok(html.includes('id="compare-table"'))
})

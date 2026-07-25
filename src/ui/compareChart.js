/**
 * 비교표의 "차트" 뷰 - 외부 라이브러리 없이 Canvas로 그리는 가로 막대 차트.
 *
 * ## 두 개로 나눈 이유
 *  - `computeCompareChartLayout`: 숫자 → 사각형 좌표만 계산하는 순수 함수. DOM/Canvas를 모르고
 *    Node 테스트로 검증한다("값이 0일 때 막대가 사라지지 않는가", "최대값 막대가 폭을 넘지 않는가").
 *  - `drawCompareChart`: 계산된 좌표를 ctx에 칠하기만 한다.
 *
 * ## 값 계산은 여기서 하지 않는다
 * 지표 숫자와 표시 문자열은 `runHistoryUi.toCompareView`가 만든 뷰모델을 그대로 쓴다. 차트와
 * 표가 서로 다른 계산을 하면 같은 화면에서 다른 값이 보이게 된다.
 *
 * ## 색: CSS 변수를 그대로 쓸 수 없다
 * `getAlgorithmColor`는 `'var(--algo-b)'` 문자열을 돌려준다. 이걸 `ctx.fillStyle`에 넣으면
 * **무시된다**(검정/투명으로 그려진다). Canvas는 CSS 변수를 해석하지 않기 때문이다.
 * 그래서 `getComputedStyle`로 실제 색을 뽑아 쓴다 - 표와 차트의 색이 어긋나지 않게 하려면
 * 반드시 같은 `getAlgorithmColor` 결과를 해석해서 써야 한다.
 */

/** 차트에 그리는 지표들. 표의 열 순서와 같게 유지한다. */
export const CHART_METRICS = [
  { key: 'elapsedMs', label: '주행 시간', textKey: 'elapsedText' },
  { key: 'distanceCells', label: '이동 거리', textKey: 'distanceText' },
  { key: 'collisions', label: '충돌', textKey: 'collisionsText' },
  { key: 'turns', label: '회전', textKey: 'turnsText' },
]

/** 레이아웃 상수 (매직 넘버 금지). 단위는 CSS 픽셀. */
export const CHART_STYLE = {
  paddingX: 14,
  paddingTop: 10,
  paddingBottom: 12,
  groupTitleHeight: 20,
  groupGap: 16,
  barHeight: 14,
  barGap: 6,
  labelWidth: 116,
  valueWidth: 74,
  /** 값이 0이어도 "행이 있다"는 것은 보이게 남기는 최소 길이. */
  minBarWidth: 2,
}

/**
 * 뷰모델 행들 → 그릴 사각형 좌표.
 *
 * 막대 길이는 **같은 지표 안에서의 최대값** 기준으로 정규화한다(지표마다 단위가 달라 하나의
 * 축으로 묶을 수 없다). 최대값이 0이면(전부 0) 모든 막대를 최소 길이로 둔다.
 *
 * @param {{rows: object[], width: number, metrics?: object[], style?: object}} input
 * @returns {{width:number, height:number, groups: Array<{
 *   label:string, titleY:number, bars: Array<{
 *     id:string, label:string, color:string, muted:boolean, isBest:boolean,
 *     x:number, y:number, width:number, height:number, value:number, valueText:string,
 *   }>}>}}
 */
export function computeCompareChartLayout({ rows, width, metrics = CHART_METRICS, style = CHART_STYLE }) {
  const list = Array.isArray(rows) ? rows : []
  const chartWidth = Math.max(120, Number.isFinite(width) ? width : 320)
  const trackLeft = style.paddingX + style.labelWidth
  const trackWidth = Math.max(20, chartWidth - trackLeft - style.valueWidth - style.paddingX)

  const groups = []
  let y = style.paddingTop

  for (const metric of metrics) {
    const values = list.map((row) => (Number.isFinite(row[metric.key]) ? row[metric.key] : 0))
    const max = values.length > 0 ? Math.max(...values) : 0

    const titleY = y
    y += style.groupTitleHeight

    const bars = list.map((row, index) => {
      const value = values[index]
      const ratio = max > 0 ? value / max : 0
      const barWidth = Math.max(style.minBarWidth, Math.round(trackWidth * ratio))
      const bar = {
        id: row.id,
        label: row.algorithmLabel,
        color: row.color,
        muted: Boolean(row.isDifferentMaze),
        isBest: Boolean(row[bestFlagFor(metric.key)]),
        x: trackLeft,
        y,
        width: barWidth,
        height: style.barHeight,
        value,
        valueText: row[metric.textKey] ?? String(value),
      }
      y += style.barHeight + style.barGap
      return bar
    })

    // 마지막 막대 뒤의 barGap은 그룹 간격으로 대체한다.
    if (bars.length > 0) y -= style.barGap
    y += style.groupGap

    groups.push({ label: metric.label, titleY, bars })
  }

  const height = Math.max(1, y - style.groupGap + style.paddingBottom)
  return { width: chartWidth, height, groups, trackLeft, trackWidth }
}

/** 지표 키 → toCompareView가 붙여둔 ★ 플래그 이름. */
function bestFlagFor(key) {
  if (key === 'elapsedMs') return 'bestElapsed'
  if (key === 'distanceCells') return 'bestDistance'
  if (key === 'collisions') return 'bestCollisions'
  if (key === 'turns') return 'bestTurns'
  return 'none'
}

/**
 * `'var(--algo-b)'` → `'--algo-b'`. CSS 변수 참조가 아니면 null.
 * (색 문자열을 그대로 쓸 수 있는지 판단하는 용도이므로 정규식 하나로 충분하다.)
 */
export function extractCssVarName(value) {
  const match = /^var\(\s*(--[\w-]+)\s*\)$/.exec(String(value ?? '').trim())
  return match ? match[1] : null
}

/**
 * CSS 변수 참조를 실제 색 문자열로 바꾼다. Canvas는 변수를 해석하지 못한다.
 *
 * @param {string} value getAlgorithmColor의 결과
 * @param {Element} element 변수를 읽을 기준 요소(보통 캔버스 자신)
 * @param {string} fallback 변수를 못 찾았을 때
 */
export function resolveChartColor(value, element, fallback = '#8891ad') {
  const name = extractCssVarName(value)
  if (!name) return value || fallback
  if (!element || typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') return fallback
  const resolved = window.getComputedStyle(element).getPropertyValue(name).trim()
  return resolved || fallback
}

/**
 * 레이아웃대로 막대 차트를 그린다.
 *
 * @param {CanvasRenderingContext2D} ctx 이미 dpr 변환이 걸린 컨텍스트
 * @param {{layout: object, colorOf: (color: string) => string, palette?: object}} options
 *   colorOf: 뷰모델의 색 문자열을 실제 색으로 바꾸는 함수(resolveChartColor를 감싸서 넘긴다)
 */
export function drawCompareChart(ctx, { layout, colorOf, palette = {} }) {
  const colors = {
    title: '#1a2038',
    label: '#56607b',
    value: '#1a2038',
    track: '#eff1fa',
    ...palette,
  }
  const style = CHART_STYLE

  ctx.clearRect(0, 0, layout.width, layout.height)
  ctx.textBaseline = 'middle'

  for (const group of layout.groups) {
    ctx.fillStyle = colors.title
    ctx.font = '700 11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'
    ctx.textAlign = 'left'
    ctx.fillText(group.label, style.paddingX, group.titleY + style.groupTitleHeight / 2)

    for (const bar of group.bars) {
      const centerY = bar.y + bar.height / 2

      // 알고리즘 이름 (길면 잘라낸다 - 캔버스에는 ellipsis가 없다)
      ctx.fillStyle = colors.label
      ctx.font = '600 11px system-ui, sans-serif'
      ctx.textAlign = 'left'
      ctx.fillText(truncateToWidth(ctx, bar.label, style.labelWidth - 8), style.paddingX, centerY)

      // 트랙(배경) + 막대
      ctx.fillStyle = colors.track
      roundRect(ctx, layout.trackLeft, bar.y, layout.trackWidth, bar.height, 4)
      ctx.fill()

      ctx.save()
      // 기준 미로가 아닌 행은 흐리게 - 표의 "다른 미로" 표시와 같은 의미다.
      if (bar.muted) ctx.globalAlpha = 0.42
      ctx.fillStyle = colorOf(bar.color)
      roundRect(ctx, bar.x, bar.y, bar.width, bar.height, 4)
      ctx.fill()
      ctx.restore()

      // 값 + ★(표와 같은 기준)
      ctx.fillStyle = colors.value
      ctx.font = '650 11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'
      ctx.textAlign = 'right'
      ctx.fillText(
        bar.isBest ? `${bar.valueText} ★` : bar.valueText,
        layout.width - style.paddingX,
        centerY,
      )
    }
  }
}

function truncateToWidth(ctx, text, maxWidth) {
  const value = String(text ?? '')
  if (ctx.measureText(value).width <= maxWidth) return value
  let cut = value
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > maxWidth) {
    cut = cut.slice(0, -1)
  }
  return `${cut}…`
}

function roundRect(ctx, x, y, width, height, radius) {
  const r = Math.min(radius, height / 2, Math.max(0, width / 2))
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.lineTo(x + width - r, y)
  ctx.quadraticCurveTo(x + width, y, x + width, y + r)
  ctx.lineTo(x + width, y + height - r)
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height)
  ctx.lineTo(x + r, y + height)
  ctx.quadraticCurveTo(x, y + height, x, y + height - r)
  ctx.lineTo(x, y + r)
  ctx.quadraticCurveTo(x, y, x + r, y)
  ctx.closePath()
}

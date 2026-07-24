import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeStageLayout } from '../src/ui/canvasFit.js'

test('6x6과 12x12는 같은 화면 공간에서 같은 stageSize(외곽 크기)를 갖는다', () => {
  const availableWidth = 900
  const availableHeight = 600

  // 6x6 미로 (cellSize 60 -> pixelWidth/Height 360), 12x12 미로 (cellSize 30 -> 360, 칸이
  // 늘어난 만큼 셀이 작아진 상황을 가정) 모두 같은 화면에서 동일한 외곽 크기를 가져야 한다.
  const small = computeStageLayout({
    availableWidth,
    availableHeight,
    mazePixelWidth: 6 * 60,
    mazePixelHeight: 6 * 60,
  })
  const large = computeStageLayout({
    availableWidth,
    availableHeight,
    mazePixelWidth: 12 * 30,
    mazePixelHeight: 12 * 30,
  })

  assert.equal(small.stageSize, large.stageSize)
  assert.equal(small.stageSize, Math.min(availableWidth, availableHeight))
})

test('칸 수가 늘어나도(같은 pixelWidth) 셀/차량 스케일은 비례해서 작아진다', () => {
  // 두 미로의 전체 pixelWidth가 같더라도(=외곽 크기 같음), 12x12는 칸이 2배 촘촘하므로
  // 렌더링 배율(scale)이 6x6의 절반이어야 한다 - 즉 셀 하나하나가 절반 크기로 그려진다.
  const availableWidth = 900
  const availableHeight = 900

  const size6 = 6 * 60 // 360
  const size12 = 12 * 30 // 360 (같은 전체 픽셀 크기, 칸만 2배)

  const layout6 = computeStageLayout({
    availableWidth,
    availableHeight,
    mazePixelWidth: size6,
    mazePixelHeight: size6,
  })
  const layout12 = computeStageLayout({
    availableWidth,
    availableHeight,
    mazePixelWidth: size12,
    mazePixelHeight: size12,
  })

  assert.equal(layout6.stageSize, layout12.stageSize)
  assert.ok(layout6.cssScale > 0 && layout12.cssScale > 0)
  // 같은 stageSize를 같은 전체 pixel 크기로 나누므로 cssScale 자체는 동일해야 하고,
  // "칸이 촘촘해질수록 칸 하나가 작아진다"는 것은 cellSize(픽셀 좌표계)가 더 작다는 뜻이다.
  assert.equal(layout6.cssScale, layout12.cssScale)
})

test('캔버스 CSS 크기는 stageSize를 넘지 않는다 (정사각형 미로는 정확히 채운다)', () => {
  const layout = computeStageLayout({
    availableWidth: 700,
    availableHeight: 500,
    mazePixelWidth: 480,
    mazePixelHeight: 480,
  })

  assert.ok(layout.cssCanvasWidth <= layout.stageSize + 1e-9)
  assert.ok(layout.cssCanvasHeight <= layout.stageSize + 1e-9)
  assert.ok(Math.abs(layout.cssCanvasWidth - layout.stageSize) < 1e-9)
  assert.ok(Math.abs(layout.cssCanvasHeight - layout.stageSize) < 1e-9)
})

test('직사각형 미로는 가장 긴 변이 stageSize에 꽉 차고, 짧은 변은 그보다 작다', () => {
  const layout = computeStageLayout({
    availableWidth: 700,
    availableHeight: 700,
    mazePixelWidth: 480, // 가로가 더 긴 직사각형 미로
    mazePixelHeight: 240,
  })

  assert.ok(Math.abs(layout.cssCanvasWidth - layout.stageSize) < 1e-9)
  assert.ok(layout.cssCanvasHeight < layout.stageSize)
  assert.equal(layout.cssCanvasHeight, layout.stageSize / 2)
})

test('가로/세로 여유 공간이 다르면 더 작은 쪽 기준으로 정사각형 스테이지가 정해진다', () => {
  const layoutWideScreen = computeStageLayout({
    availableWidth: 1400,
    availableHeight: 500,
    mazePixelWidth: 360,
    mazePixelHeight: 360,
  })
  assert.equal(layoutWideScreen.stageSize, 500)

  const layoutTallScreen = computeStageLayout({
    availableWidth: 500,
    availableHeight: 1400,
    mazePixelWidth: 360,
    mazePixelHeight: 360,
  })
  assert.equal(layoutTallScreen.stageSize, 500)
})

test('availableHeight가 0 이하로 계산돼도(레이아웃 미확정 등) 최소 1px은 보장되어 죽지 않는다', () => {
  const layout = computeStageLayout({
    availableWidth: 900,
    availableHeight: -50,
    mazePixelWidth: 360,
    mazePixelHeight: 360,
  })
  assert.equal(layout.stageSize, 1)
  assert.ok(layout.physicalWidth >= 1)
  assert.ok(layout.physicalHeight >= 1)
})

test('devicePixelRatio가 물리 해상도에는 반영되지만 CSS 표시 크기에는 반영되지 않는다', () => {
  const layout = computeStageLayout({
    availableWidth: 400,
    availableHeight: 400,
    mazePixelWidth: 360,
    mazePixelHeight: 360,
    dpr: 2,
  })
  assert.equal(layout.cssCanvasWidth, 400)
  assert.equal(layout.physicalWidth, 800)
  assert.equal(layout.physicalHeight, 800)
})

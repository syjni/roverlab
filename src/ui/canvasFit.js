/**
 * 캔버스를 "시뮬레이션 스테이지"에 맞춰 리사이즈하는 로직 (main.js에서 분리, Phase 1 리팩터링).
 *
 * 설계 원칙 (미로가 칸 수와 무관하게 항상 화면의 주요 콘텐츠로 크게 보이도록):
 *
 * 1. 스테이지(정사각형)의 한 변 크기는 오직 "화면에서 실제로 쓸 수 있는 가로/세로 공간"만으로
 *    정해진다 - maze.pixelWidth/pixelHeight(칸 수 x cellSize)에는 전혀 의존하지 않는다.
 *    그래서 6x6이든 12x12든 같은 화면에서는 스테이지 크기가 항상 동일하다. 칸이 많아질수록
 *    그 안에 더 촘촘히(칸 하나가 더 작게) 그려질 뿐이다.
 *      stageSize = min(availableWidth, availableHeight)
 *    (이미지의 object-fit: contain과 같은 발상이지만, "정사각형 박스를 먼저 정하고 그 안에
 *    미로를 맞추는" 순서라는 점이 다르다 - 직사각형 미로도 항상 같은 스테이지 안에서 가장 긴
 *    변이 꽉 차게 배치되고, 짧은 변 쪽은 남는 공간에 중앙 정렬된다. 실제 중앙 정렬은
 *    style.css의 `.maze-column main`이 담당한다.)
 * 2. 렌더 배율(scale) = stageSize / max(maze.pixelWidth, maze.pixelHeight). 이 배율 하나가
 *    셀 크기·벽 두께(렌더러가 cellSize 비례로 그림)·차량 크기(엔진이 cellSize 비례로 설정)를
 *    전부 같은 비율로 축소/확대한다 - 칸 수가 늘면 이 배율이 작아지면서 전부 비례해서 작아진다.
 * 3. 캔버스의 물리 해상도(canvas.width/height)는 CSS 표시 크기와 별도로 devicePixelRatio를
 *    곱해서 계산한다 - 고해상도(레티나) 화면에서도 흐릿해지지 않는다.
 *
 * @param {{canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D, container: Element,
 *          stage?: Element, belowElements?: Element[]}} options
 *   container: CSS가 확보한 시뮬레이션 작업 영역(.maze-column). 캔버스 크기는 이 요소의
 *     실제 clientWidth/clientHeight만을 기준으로 정한다.
 *   stage: 정사각형 박스로 만들 요소(보통 <main>). 지정하면 width/height를 직접 설정해서
 *     캔버스보다 넓은 스테이지 안에서 중앙 정렬이 가능해진다(직사각형 미로 대비).
 * @returns {{setMazeSource(fn: () => object): void, resize(): void, scheduleResize(): void}}
 */
/**
 * 스테이지/캔버스 크기를 계산하는 순수 함수 (DOM에 전혀 의존하지 않아 Node 테스트에서
 * 직접 검증할 수 있다 - "6x6과 12x12가 같은 화면에서 같은 외곽 크기를 갖는다"는 요구사항이
 * 바로 이 함수의 동작이므로, 여기서 분리해둬야 회귀 테스트가 가능하다).
 *
 * @param {{availableWidth:number, availableHeight:number, mazePixelWidth:number,
 *          mazePixelHeight:number, dpr?:number}} input
 * @returns {{stageSize:number, cssScale:number, cssCanvasWidth:number, cssCanvasHeight:number,
 *            physicalWidth:number, physicalHeight:number, scale:number}}
 */
export function computeStageLayout({ availableWidth, availableHeight, mazePixelWidth, mazePixelHeight, dpr = 1 }) {
  // 스테이지(정사각형)는 칸 수와 무관하게 "화면에서 실제로 쓸 수 있는 공간"만으로 정해진다.
  // (레이아웃이 아직 안 잡힌 첫 프레임 등 availableHeight가 비정상적으로 작거나 음수여도
  // 최소 1px은 보장해 렌더링 자체가 죽지 않게 한다.)
  const stageSize = Math.max(1, Math.min(availableWidth, availableHeight))

  // 가장 긴 변이 스테이지에 꽉 차도록 배율을 정한다. 정사각형 미로(현재 모든 프리셋/랜덤
  // 크기가 정사각형)라면 두 변이 같아 스테이지를 완전히 채운다.
  const longestPixelSide = Math.max(mazePixelWidth, mazePixelHeight)
  const cssScale = stageSize / longestPixelSide
  const scale = cssScale * dpr

  const cssCanvasWidth = mazePixelWidth * cssScale
  const cssCanvasHeight = mazePixelHeight * cssScale

  return {
    stageSize,
    cssScale,
    cssCanvasWidth,
    cssCanvasHeight,
    physicalWidth: Math.max(1, Math.round(mazePixelWidth * scale)),
    physicalHeight: Math.max(1, Math.round(mazePixelHeight * scale)),
    scale,
  }
}

export function createCanvasFitter({ canvas, ctx, container, stage, belowElements = [] }) {
  let getMaze = () => null
  // 마지막으로 실제 적용된 레이아웃. 캔버스 클릭 -> 미로 좌표 역변환처럼 "지금 화면에 어떤
  // 배율이 걸려 있는지"를 알아야 하는 쪽이 getLayout()으로 읽는다. 아직 한 번도 크기를
  // 잡지 못했으면(레이아웃 미확정, 코드 탭이라 스테이지가 display:none 등) null이다.
  let lastLayout = null

  function getOuterHeight(element) {
    if (!element) return 0

    const rect = element.getBoundingClientRect()
    const style = window.getComputedStyle(element)
    const marginTop = Number.parseFloat(style.marginTop) || 0
    const marginBottom = Number.parseFloat(style.marginBottom) || 0
    return rect.height + marginTop + marginBottom
  }

  function resize() {
    const maze = getMaze()
    if (!container || !maze) return

    const availableWidth = container.clientWidth
    const containerHeight = container.clientHeight
    if (!availableWidth || !containerHeight) {
      // 코드 탭이라 스테이지가 display:none인 경우 등. 여기서 lastLayout을 그대로 두면
      // getLayout()이 "이전 미로 기준의 낡은 배율"을 유효한 값처럼 돌려주게 된다
      // (미로를 바꾸면 loadMaze -> resize()가 이 분기로 빠진다). 무효화하는 쪽이 안전하다.
      lastLayout = null
      return
    }

    // CSS가 확보한 작업 영역에서 캔버스 아래 UI의 실제 높이와 여백만 제외한다.
    // 문서에서 container가 아래로 밀려도 viewport 좌표(containerTop)는 크기 계산에 관여하지 않는다.
    const belowCanvasHeight = belowElements.reduce((sum, element) => sum + getOuterHeight(element), 0)
    const availableHeight = Math.max(1, containerHeight - belowCanvasHeight)

    const layout = computeStageLayout({
      availableWidth,
      availableHeight,
      mazePixelWidth: maze.pixelWidth,
      mazePixelHeight: maze.pixelHeight,
      dpr: window.devicePixelRatio || 1,
    })

    if (stage) {
      stage.style.width = `${layout.stageSize}px`
      stage.style.height = `${layout.stageSize}px`
    }

    canvas.style.width = `${layout.cssCanvasWidth}px`
    canvas.style.height = `${layout.cssCanvasHeight}px`
    canvas.width = layout.physicalWidth
    canvas.height = layout.physicalHeight
    // canvas.width/height 대입은 브라우저가 변환/내용을 리셋하므로, 크기를 바꿀 때마다 다시 설정한다.
    ctx.setTransform(layout.scale, 0, 0, layout.scale, 0, 0)
    lastLayout = layout
  }

  let resizeRaf = null
  function scheduleResize() {
    if (resizeRaf !== null) return
    resizeRaf = requestAnimationFrame(() => {
      resizeRaf = null
      resize()
    })
  }

  window.addEventListener('resize', scheduleResize)
  if (typeof ResizeObserver !== 'undefined' && container) {
    new ResizeObserver(scheduleResize).observe(container)
  }

  return {
    /** 리사이즈 계산 시 "현재 미로"를 가져올 함수를 등록한다(미로가 바뀌어도 항상 최신값 참조). */
    setMazeSource(fn) {
      getMaze = fn
    },
    /**
     * 마지막으로 적용된 레이아웃(computeStageLayout의 반환값)을 돌려준다.
     *
     * null이면 "지금은 좌표를 믿을 수 없다"는 뜻이다 - 아직 한 번도 계산되지 않았거나,
     * 컨테이너가 화면에서 사라져(코드 탭 등) 마지막 계산이 무효화된 경우. 호출부는 이때
     * 클릭을 그냥 무시하면 된다. 낡은 배율을 반환하는 일은 없다.
     *
     * 주의: 캔버스 클릭 좌표를 미로 좌표로 되돌릴 때는 여기의 cssScale을 쓰거나
     * canvas.getBoundingClientRect().width로 나눈다. canvas.width는 devicePixelRatio가
     * 곱해진 "물리 픽셀"이라 레티나 화면에서 2배 어긋난다.
     */
    getLayout() {
      return lastLayout
    },
    resize,
    scheduleResize,
  }
}

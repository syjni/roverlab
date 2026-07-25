import { renderMaze, renderCar, renderSensors, renderTrail } from '../render/renderer.js'
import { computeSensors } from '../car/sensors.js'
import { PRESETS, RANDOM_SIZE_OPTIONS, getPresetById, getRandomSizeById, generateDfsMaze } from '../maze/mazeCatalog.js'
import { CAR_RATIO_OPTIONS, DEFAULT_CAR_RATIO_ID, getCarRatioById } from '../car/carRatioOptions.js'
import { FLOOR_MATERIALS, DEFAULT_FLOOR_MATERIAL_ID, getFloorMaterialById } from '../car/floorMaterials.js'
import { createKeyboardInput } from '../input/keyboard.js'
import { EXAMPLE_ALGORITHMS, getExampleById } from '../examples/exampleAlgorithms.js'
import { RUN_STATUS } from '../game/RunManager.js'
import { SimulationEngine } from '../engine/SimulationEngine.js'
import { createCanvasFitter } from './canvasFit.js'
import { createCodeHighlighter } from './codeEditor.js'
import { getResetDriveStatus, syncAutopilotToggle } from './simulatorUiState.js'
import {
  SENSOR_STATE_LABEL,
  formatHeading,
  formatSensorDistance,
  getSensorState,
} from './telemetryUi.js'
import { toRunMetricsView } from './runMetricsUi.js'

const RUN_STATUS_LABEL = {
  [RUN_STATUS.IDLE]: '대기 중',
  [RUN_STATUS.RUNNING]: '실행 중',
  [RUN_STATUS.FINISHED]: '도착',
  [RUN_STATUS.CRASHED]: '충돌',
  [RUN_STATUS.TIMEOUT]: '시간 초과',
}

/**
 * 시뮬레이터 워크스페이스(index.html)를 부트스트랩한다.
 *
 * Phase 1 리팩터링: 원래 main.js 하나가 DOM 조회, 이벤트 배선, 시뮬레이션 루프, 캔버스 리사이즈,
 * 코드 문법 강조를 전부 떠안고 있었다. 이 함수는 그중 "DOM 조회 + 이벤트 배선 + 렌더 루프"만
 * 담당하고, 실제 시뮬레이션 로직은 SimulationEngine에, 캔버스 리사이즈는 canvasFit.js에, 코드
 * 하이라이트는 codeEditor.js에 위임한다. 동작은 리팩터링 전과 100% 동일하게 유지했다.
 *
 * @param {{onFatalError?: (message: string, error?: Error) => void}} options
 * @returns {SimulationEngine} 브라우저 콘솔 디버깅 등에 쓸 수 있도록 엔진 인스턴스를 반환한다.
 */
export function mountSimulatorPage({ onFatalError } = {}) {
  function showFatalError(message, error) {
    onFatalError?.(message, error)
  }

  const canvas = document.querySelector('#maze-canvas')
  const ctx = canvas.getContext('2d')

  if (!ctx) {
    showFatalError('이 브라우저에서 Canvas 2D를 사용할 수 없어 시뮬레이터를 표시할 수 없습니다. 최신 브라우저로 시도해 주세요.')
    throw new Error('2D canvas context unavailable')
  }

  const mazeStage = document.querySelector('.maze-stage')
  const canvasFitter = createCanvasFitter({
    canvas,
    ctx,
    container: mazeStage,
    stage: mazeStage?.querySelector('main') ?? null,
  })
  // 설정 패널 토글 뒤 반응형 레이아웃이 안정된 프레임에서 캔버스 크기를 한 번 더 확인한다.
  document.querySelector('.settings-panel')?.addEventListener('toggle', canvasFitter.scheduleResize)

  const sensorMetrics = {
    front: {
      value: document.querySelector('#sensor-front'),
      state: document.querySelector('#sensor-front-state'),
      container: document.querySelector('#sensor-front-metric'),
    },
    left: {
      value: document.querySelector('#sensor-left'),
      state: document.querySelector('#sensor-left-state'),
      container: document.querySelector('#sensor-left-metric'),
    },
    right: {
      value: document.querySelector('#sensor-right'),
      state: document.querySelector('#sensor-right-state'),
      container: document.querySelector('#sensor-right-metric'),
    },
  }
  const vehicleSpeed = document.querySelector('#vehicle-speed')
  const vehicleHeading = document.querySelector('#vehicle-heading')
  const vehicleControlMode = document.querySelector('#vehicle-control-mode')

  // Run Metrics 표시 요소 (값은 engine.getRunSnapshot()에서만 읽는다)
  const metricDistance = document.querySelector('#metric-distance')
  const metricDistancePx = document.querySelector('#metric-distance-px')
  const metricCollisions = document.querySelector('#metric-collisions')
  const metricTurns = document.querySelector('#metric-turns')
  const metricControl = document.querySelector('#metric-control')
  const metricsSummary = document.querySelector('#metrics-summary')
  const metricsOutcome = document.querySelector('#metrics-outcome')
  const metricsSummaryStatus = document.querySelector('#metrics-summary-status')
  const summaryTime = document.querySelector('#summary-time')
  const summaryDistance = document.querySelector('#summary-distance')
  const summaryCollisions = document.querySelector('#summary-collisions')
  const summaryTurns = document.querySelector('#summary-turns')
  const summaryControl = document.querySelector('#summary-control')
  const summaryMode = document.querySelector('#summary-mode')
  const summaryMaze = document.querySelector('#summary-maze')

  const codeInput = document.querySelector('#drive-code')
  const codeHighlighter = createCodeHighlighter({
    codeInput,
    highlightCode: document.querySelector('#drive-code-highlight'),
    highlightPre: document.querySelector('.code-editor-highlight'),
  })
  const exampleSelect = document.querySelector('#example-select')
  const loadCodeBtn = document.querySelector('#load-code-btn')
  const autopilotToggle = document.querySelector('#autopilot-toggle')
  const driveStatus = document.querySelector('#drive-status')

  const startRunBtn = document.querySelector('#start-run-btn')
  const resetRunBtn = document.querySelector('#reset-run-btn')
  const runStatusLabel = document.querySelector('#run-status')
  const runTimerLabel = document.querySelector('#run-timer')
  const runModeSelect = document.querySelector('#run-mode-select')

  for (const example of EXAMPLE_ALGORITHMS) {
    const option = document.createElement('option')
    option.value = example.id
    option.textContent = example.label
    exampleSelect.appendChild(option)
  }
  codeInput.value = EXAMPLE_ALGORITHMS[0].code
  codeHighlighter.update()

  exampleSelect.addEventListener('change', () => {
    codeInput.value = getExampleById(exampleSelect.value).code
    codeHighlighter.update()
  })

  const mazeModeSelect = document.querySelector('#maze-mode')
  const presetSelect = document.querySelector('#preset-select')
  const sizeSelect = document.querySelector('#size-select')
  const regenerateBtn = document.querySelector('#regenerate-btn')
  const presetSelectWrap = document.querySelector('#preset-select-wrap')
  const sizeSelectWrap = document.querySelector('#size-select-wrap')

  for (const preset of PRESETS) {
    const option = document.createElement('option')
    option.value = preset.id
    option.textContent = preset.label
    presetSelect.appendChild(option)
  }
  for (const size of RANDOM_SIZE_OPTIONS) {
    const option = document.createElement('option')
    option.value = size.id
    option.textContent = size.label
    sizeSelect.appendChild(option)
  }

  const engine = new SimulationEngine({ maze: PRESETS[0].build() })
  engine.onStatusMessage = (message) => {
    driveStatus.textContent = message
    syncAutopilotToggle(autopilotToggle, engine)
    updateVehicleTelemetry()
  }
  canvasFitter.setMazeSource(() => engine.maze)

  if (runModeSelect) runModeSelect.value = engine.runMode
  runModeSelect?.addEventListener('change', () => {
    engine.setRunMode(runModeSelect.value)
  })

  // --- 차량 설정 패널 (8일차 개선 #3, #5, #6) ---
  const carRatioSelect = document.querySelector('#car-ratio-select')
  const floorMaterialSelect = document.querySelector('#floor-material-select')
  const motorPowerSlider = document.querySelector('#motor-power-slider')
  const turnPowerSlider = document.querySelector('#turn-power-slider')
  const dragSlider = document.querySelector('#drag-slider')
  const motorPowerValue = document.querySelector('#motor-power-value')
  const turnPowerValue = document.querySelector('#turn-power-value')
  const dragValue = document.querySelector('#drag-value')

  for (const option of CAR_RATIO_OPTIONS) {
    const el = document.createElement('option')
    el.value = option.id
    el.textContent = option.label
    carRatioSelect.appendChild(el)
  }
  carRatioSelect.value = DEFAULT_CAR_RATIO_ID

  for (const material of FLOOR_MATERIALS) {
    const el = document.createElement('option')
    el.value = material.id
    el.textContent = material.label
    floorMaterialSelect.appendChild(el)
  }
  floorMaterialSelect.value = DEFAULT_FLOOR_MATERIAL_ID

  // 차체 비율(#3): 통로 폭 스케일(#4)은 그대로 두고 length/width 비율만 바꾼다.
  carRatioSelect.addEventListener('change', () => {
    engine.setCarRatio(getCarRatioById(carRatioSelect.value).ratio)
  })

  // (요구사항 3, 선택) 바닥 재질을 바꿀 때마다 유효 마찰/가속/최고속도/회전 수치를 화면에 노출한다.
  const floorMaterialInfo = document.querySelector('#floor-material-info')
  function updateFloorMaterialInfo() {
    if (!floorMaterialInfo) return
    const material = getFloorMaterialById(floorMaterialSelect.value)
    const effectiveFriction = Math.round(engine.car.baseFriction * material.drag * engine.car.dragScale)
    floorMaterialInfo.textContent =
      `마찰 ${effectiveFriction} · 가속 ×${material.traction.toFixed(2)} · ` +
      `최고속도 ×${material.maxSpeedScale.toFixed(2)} · 회전 ×${material.turnEfficiency.toFixed(2)}`
  }

  // 바닥 재질(#5): acceleration/maxSpeed/turnSpeed/friction 배율이 한 번에 바뀐다.
  floorMaterialSelect.addEventListener('change', () => {
    engine.setFloorMaterial(getFloorMaterialById(floorMaterialSelect.value))
    updateFloorMaterialInfo()
  })

  // 모터 힘/회전 민감도/감속·저항 슬라이더(#6): 바닥 재질 배율 위에 곱으로 미세조정한다.
  function formatSliderPercent(value) {
    return `${Math.round(Number(value) * 100)}%`
  }
  function updateMotorTuning() {
    engine.setMotorTuning({
      motorPowerScale: Number(motorPowerSlider.value),
      turnPowerScale: Number(turnPowerSlider.value),
      dragScale: Number(dragSlider.value),
    })
    motorPowerValue.textContent = formatSliderPercent(motorPowerSlider.value)
    turnPowerValue.textContent = formatSliderPercent(turnPowerSlider.value)
    dragValue.textContent = formatSliderPercent(dragSlider.value)
    updateFloorMaterialInfo() // 감속·저항 슬라이더도 유효 마찰에 곱해지므로 같이 갱신한다.
  }
  motorPowerSlider.addEventListener('input', updateMotorTuning)
  turnPowerSlider.addEventListener('input', updateMotorTuning)
  dragSlider.addEventListener('input', updateMotorTuning)
  updateMotorTuning()

  function loadMaze(nextMaze) {
    engine.loadMaze(nextMaze)
    updateRunUi()
    refreshTelemetry()
    refreshRunMetrics()
    canvasFitter.resize()
    window.__maze__ = engine.maze
  }

  function applySelectedPreset() {
    loadMaze(getPresetById(presetSelect.value).build())
  }

  function applySelectedRandomSize() {
    loadMaze(generateDfsMaze(getRandomSizeById(sizeSelect.value)))
  }

  mazeModeSelect.addEventListener('change', () => {
    const isRandom = mazeModeSelect.value === 'random'
    presetSelectWrap.classList.toggle('hidden', isRandom)
    sizeSelectWrap.classList.toggle('hidden', !isRandom)
    regenerateBtn.classList.toggle('hidden', !isRandom)
    if (isRandom) applySelectedRandomSize()
    else applySelectedPreset()
  })
  presetSelect.addEventListener('change', applySelectedPreset)
  sizeSelect.addEventListener('change', applySelectedRandomSize)
  regenerateBtn.addEventListener('click', applySelectedRandomSize)

  const keyboard = createKeyboardInput(window)

  loadCodeBtn.addEventListener('click', () => {
    autopilotToggle.checked = false
    autopilotToggle.disabled = true

    engine
      .loadDriveCode(codeInput.value)
      .then(() => {
        autopilotToggle.disabled = false
      })
      .catch(() => {
        // 상태 메시지는 engine.onStatusMessage가 이미 driveStatus에 표시했다 -
        // 여기서는 unhandled rejection만 막는다(토글은 실패 시 계속 비활성 상태로 둔다).
      })
  })

  autopilotToggle.addEventListener('change', (event) => {
    engine.setAutopilotEnabled(event.target.checked)
    updateVehicleTelemetry()
  })

  function updateRunUi() {
    runStatusLabel.textContent = RUN_STATUS_LABEL[engine.runManager.status]
    runStatusLabel.dataset.status = engine.runManager.status
    runTimerLabel.textContent = `${(engine.runManager.elapsedMs / 1000).toFixed(2)}초`
    const isRunning = engine.runManager.isRunning()
    startRunBtn.disabled = isRunning
    startRunBtn.textContent = isRunning ? '실행 중' : '주행 시작'
    // 주행 판정 중에는 모드를 바꿀 수 없게 막는다 (중간 변경 방지).
    if (runModeSelect) runModeSelect.disabled = isRunning
  }

  startRunBtn.addEventListener('click', () => {
    engine.startRun(performance.now())
    updateRunUi()
    refreshRunMetrics()
  })

  resetRunBtn.addEventListener('click', () => {
    engine.resetRun()
    if (runModeSelect) runModeSelect.value = engine.runMode
    syncAutopilotToggle(autopilotToggle, engine)
    driveStatus.textContent = getResetDriveStatus(engine)
    updateRunUi()
    refreshTelemetry()
    refreshRunMetrics()
  })

  // 코드 패널 확장 버튼 (레이아웃 개편): 미로/캔버스 크기는 그대로 두고, 코드 패널만
  // position:absolute 오버레이로 더 넓게 띄워 미로 위에 겹쳐 보이게 한다(style.css
  // .workspace.code-expanded .code-panel 참고). 그리드 트랙 자체(30:70)는 바뀌지 않으므로
  // 캔버스를 다시 계산할 필요가 없다.
  const expandCodeBtn = document.querySelector('#expand-code-btn')
  const workspaceEl = document.querySelector('#workspace')
  let codeExpanded = false
  expandCodeBtn?.addEventListener('click', () => {
    codeExpanded = !codeExpanded
    workspaceEl?.classList.toggle('code-expanded', codeExpanded)
    expandCodeBtn.setAttribute('aria-expanded', String(codeExpanded))
    expandCodeBtn.textContent = codeExpanded ? '«' : '»'
    expandCodeBtn.title = codeExpanded ? '코드 영역 원래대로' : '코드 영역 넓게 보기'
  })

  let lastTime = performance.now()

  function setText(element, value) {
    if (element && element.textContent !== value) element.textContent = value
  }

  function updateVehicleTelemetry() {
    setText(vehicleSpeed, String(Math.round(engine.car.speed)))
    setText(vehicleHeading, formatHeading(engine.car.angle))
    setText(vehicleControlMode, engine.autopilotEnabled ? 'AUTO' : 'MANUAL')
  }

  function updateTelemetry(sensors) {
    for (const direction of ['front', 'left', 'right']) {
      const metric = sensorMetrics[direction]
      const distance = sensors[direction]?.distance
      const state = getSensorState(distance, engine.maze.cellSize)

      setText(metric.value, formatSensorDistance(distance))
      setText(metric.state, SENSOR_STATE_LABEL[state])
      if (metric.container.dataset.state !== state) metric.container.dataset.state = state
    }
    updateVehicleTelemetry()
  }

  function refreshTelemetry() {
    updateTelemetry(computeSensors(engine.maze, engine.car))
  }

  // Run Metrics: 스냅샷을 한 번 읽어 표시만 갱신한다. 여기서 지표를 다시 계산하지 않고,
  // engine.metrics 내부에 직접 접근하지도 않는다. 기존 요소의 text/class만 바꾼다.
  function updateRunMetrics(snapshot) {
    const view = toRunMetricsView(snapshot)

    setText(metricDistance, view.distanceCells)
    setText(metricDistancePx, `${view.distancePx} px`)
    setText(metricCollisions, view.collisions)
    setText(metricTurns, view.turns)
    setText(metricControl, view.controlMode)

    if (metricsSummary.dataset.status !== view.status) metricsSummary.dataset.status = view.status

    // 종료(finished/crashed/timeout)에서만 결과 요약을 보여준다. 실행 중/대기 중에는 숨긴다.
    if (view.isTerminal) {
      setText(metricsOutcome, view.successText)
      setText(metricsSummaryStatus, view.statusText)
      setText(summaryTime, view.elapsed)
      setText(summaryDistance, `${view.distanceCells} cells`)
      setText(summaryCollisions, view.collisions)
      setText(summaryTurns, view.turns)
      setText(summaryControl, view.controlMode)
      setText(summaryMode, view.runMode)
      setText(summaryMaze, view.mazeSize)
      if (metricsSummary.hidden) {
        metricsSummary.hidden = false
        metricsSummary.classList.remove('hidden')
      }
    } else if (!metricsSummary.hidden) {
      metricsSummary.hidden = true
      metricsSummary.classList.add('hidden')
    }
  }

  function refreshRunMetrics() {
    updateRunMetrics(engine.getRunSnapshot())
  }

  function frame(now) {
    try {
      // 탭 전환 등으로 dt가 비정상적으로 커지는 것을 방지 (최대 50ms로 clamp)
      const dt = Math.min((now - lastTime) / 1000, 0.05)
      lastTime = now

      const { sensors, wasRunning } = engine.tick(now, dt, keyboard.getState())
      updateTelemetry(sensors)
      refreshRunMetrics()

      if (wasRunning) {
        updateRunUi()
      } else {
        runTimerLabel.textContent = `${(engine.runManager.elapsedMs / 1000).toFixed(2)}초`
      }

      renderMaze(ctx, engine.maze)
      renderTrail(ctx, engine.trail, engine.car.width)
      renderSensors(ctx, engine.car, sensors)
      renderCar(ctx, engine.car)
    } catch (err) {
      // 렌더 루프 안에서 예상 못한 예외가 나면 조용히 멈추는 대신 사용자에게 알리고 루프를 중단한다.
      // (여기서 requestAnimationFrame을 다시 부르지 않으므로 같은 에러가 매 프레임 반복되지 않는다.)
      showFatalError('시뮬레이션 실행 중 오류가 발생해 멈췄습니다. "리셋"을 눌러보거나 페이지를 새로고침해 주세요.', err)
      return
    }

    requestAnimationFrame(frame)
  }

  updateRunUi()
  updateFloorMaterialInfo()
  refreshTelemetry()
  refreshRunMetrics()
  canvasFitter.resize()
  requestAnimationFrame(frame)

  // 개발 확인용: 브라우저 콘솔에서 상태를 바로 확인할 수 있도록 노출
  window.__maze__ = engine.maze
  window.__car__ = engine.car
  window.__driveRunner__ = engine.driveRunner
  window.__runManager__ = engine.runManager

  return engine
}

import { renderMaze, renderCar, renderSensors, renderTrail } from '../render/renderer.js'
import { computeSensors } from '../car/sensors.js'
import { PRESETS, RANDOM_SIZE_OPTIONS, getPresetById, getRandomSizeById, generateDfsMaze } from '../maze/mazeCatalog.js'
import { CAR_RATIO_OPTIONS, DEFAULT_CAR_RATIO_ID, getCarRatioById } from '../car/carRatioOptions.js'
import { FLOOR_MATERIALS, DEFAULT_FLOOR_MATERIAL_ID, getFloorMaterialById } from '../car/floorMaterials.js'
import { createKeyboardInput } from '../input/keyboard.js'
import { EXAMPLE_ALGORITHMS, getExampleById } from '../examples/exampleAlgorithms.js'
import { RUN_STATUS } from '../game/RunManager.js'
import { createRunResult, createSessionRunHistoryStore, isRecordableStatus } from '../game/RunHistory.js'
import { SimulationEngine } from '../engine/SimulationEngine.js'
import { createCanvasFitter } from './canvasFit.js'
import { createCodeHighlighter } from './codeEditor.js'
import { createStageTabs } from './stageTabs.js'
import { createRunHistoryPanel } from './runHistoryPanel.js'
import { getAlgorithmColor, formatMazeDimensions } from './runHistoryUi.js'
import { getResetDriveStatus, syncAutopilotToggle } from './simulatorUiState.js'
import { assertMazeModeCoverage, isMazeFieldHidden, normalizeMazeMode } from './mazeModes.js'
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

  // 중앙 스테이지 탭(시뮬레이션 ↔ 코드). 코드 탭에 있는 동안 .maze-stage는 display:none이라
  // clientWidth/Height가 0이 되고 canvasFit이 계산을 건너뛴다 - 캔버스로 돌아오는 순간
  // 레이아웃이 잡힌 다음 프레임에 크기를 다시 맞춘다.
  createStageTabs({ onShowCanvas: canvasFitter.scheduleResize })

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
  // 버튼 안에 아이콘 <span>이 함께 있으므로 문구는 라벨 요소에만 쓴다(버튼 textContent를 덮으면 아이콘이 지워진다).
  const startRunLabel = document.querySelector('#start-run-label')
  const resetRunBtn = document.querySelector('#reset-run-btn')
  const runStatusLabel = document.querySelector('#run-status')
  const runTimerLabel = document.querySelector('#run-timer')
  const runModeSelect = document.querySelector('#run-mode-select')

  // 상단 바 / 캔버스 헤더의 "지금 어떤 환경인지" 표시 요소들
  const envChipLabel = document.querySelector('#env-chip-label')
  const mazeTag = document.querySelector('#maze-tag')
  const algoTagLabel = document.querySelector('#algo-tag-label')
  const algoTagDot = document.querySelector('#algo-tag .algo-dot')
  const addToCompareBtn = document.querySelector('#add-to-compare-btn')
  const addToCompareLabel = document.querySelector('#add-to-compare-label')

  // RunHistory: 주행이 끝나면 자동으로 쌓이는 실행 로그 + 사용자가 직접 고른 비교 목록.
  // 이번 단계 구현체는 "이번 세션 메모리"다(새로고침하면 사라진다). 영속 저장이 필요해지면
  // 같은 save/list/remove/clear 인터페이스를 구현하는 저장소로 이 두 줄만 교체하면 된다.
  const EXAMPLE_IDS = EXAMPLE_ALGORITHMS.map((example) => example.id)
  const historyStore = createSessionRunHistoryStore()
  const compareStore = createSessionRunHistoryStore()
  const historyPanel = createRunHistoryPanel({
    historyStore,
    compareStore,
    knownAlgorithmIds: EXAMPLE_IDS,
  })

  for (const example of EXAMPLE_ALGORITHMS) {
    const option = document.createElement('option')
    option.value = example.id
    option.textContent = example.label
    exampleSelect.appendChild(option)
  }
  codeInput.value = EXAMPLE_ALGORITHMS[0].code
  codeHighlighter.update()

  /** 캔버스 헤더의 알고리즘 태그(이름 + 구분색)를 현재 선택값에 맞춘다. */
  function updateAlgorithmTag() {
    const example = getExampleById(exampleSelect.value)
    if (algoTagLabel) algoTagLabel.textContent = example.label
    if (algoTagDot) algoTagDot.style.background = getAlgorithmColor(example.id, EXAMPLE_IDS)
  }

  exampleSelect.addEventListener('change', () => {
    codeInput.value = getExampleById(exampleSelect.value).code
    codeHighlighter.update()
    updateAlgorithmTag()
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

  // 차체 비율(#3): 비율과 함께 그 비율이 요구하는 셀 대비 차폭까지 넘긴다. 길쭉한 2:1은
  // 기본 차폭이면 차체 길이가 셀을 꽉 채워 정지 상태로도 벽에 닿기 때문이다(carRatioOptions.js).
  carRatioSelect.addEventListener('change', () => {
    const option = getCarRatioById(carRatioSelect.value)
    engine.setCarRatio(option.ratio, option.widthScale)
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

  /*
   * ---- 미로 생성 방식(모드) 배선 ----
   * mazeModes.js의 "모드 -> 보여줄 필드" 표를 그대로 따른다. 여기서는 모드마다
   * (1) 미로를 어떻게 만들어 로드할지, (2) RunResult에 어떤 식별자를 남길지만 정의한다.
   * Phase 3의 '내 미로' 모드는 MODE_FIELDS 한 줄 + 아래 핸들러 한 항목으로 추가된다.
   */
  const mazeFieldElements = {
    preset: presetSelectWrap,
    size: sizeSelectWrap,
    regenerate: regenerateBtn,
  }

  const mazeModeHandlers = {
    preset: {
      apply: () => loadMaze(getPresetById(presetSelect.value).build()),
      selection: () => {
        const preset = getPresetById(presetSelect.value)
        return { id: preset.id, label: preset.label }
      },
    },
    random: {
      apply: () => loadMaze(generateDfsMaze(getRandomSizeById(sizeSelect.value))),
      selection: () => {
        const size = getRandomSizeById(sizeSelect.value)
        return { id: `random-${size.id}`, label: size.label }
      },
    },
  }

  // 모드/필드 표와 위 배선이 갈라졌으면 여기서 바로 터뜨린다. 그냥 두면 normalizeMazeMode가
  // "아는 모드"로 통과시켜서, 나중에 렌더 루프 안에서 원인을 알 수 없는 TypeError가 난다.
  assertMazeModeCoverage(Object.keys(mazeModeHandlers), Object.keys(mazeFieldElements))

  function getCurrentMazeMode() {
    return normalizeMazeMode(mazeModeSelect.value)
  }

  /** 현재 선택된 미로의 식별자/이름. RunResult에 "어떤 미로에서 나온 결과인지" 남기는 용도. */
  function getCurrentMazeSelection() {
    return mazeModeHandlers[getCurrentMazeMode()].selection()
  }

  /** 현재 모드에 맞는 미로를 만들어 로드한다. */
  function applyCurrentMazeMode() {
    mazeModeHandlers[getCurrentMazeMode()].apply()
  }

  /** 현재 모드에서 쓰지 않는 조작 필드를 숨긴다. */
  function syncMazeModeFields() {
    const mode = getCurrentMazeMode()
    for (const [field, element] of Object.entries(mazeFieldElements)) {
      element?.classList.toggle('hidden', isMazeFieldHidden(mode, field))
    }
  }

  /** 상단 바 / 캔버스 헤더의 미로 표시를 현재 미로에 맞춘다. */
  function updateMazeTags() {
    const { rows, cols } = engine.maze
    const dimensions = formatMazeDimensions({ rows, cols })
    if (mazeTag) mazeTag.textContent = dimensions
    if (envChipLabel) envChipLabel.textContent = `${getCurrentMazeSelection().label} · ${dimensions}`
  }

  function loadMaze(nextMaze) {
    engine.loadMaze(nextMaze)
    updateRunUi()
    updateMazeTags()
    refreshTelemetry()
    refreshRunMetrics()
    canvasFitter.resize()
    window.__maze__ = engine.maze
  }

  mazeModeSelect.addEventListener('change', () => {
    syncMazeModeFields()
    applyCurrentMazeMode()
  })
  // preset/size/regenerate는 각자의 모드에서만 보이므로, 어느 쪽이 바뀌든 "현재 모드로 다시
  // 만든다"로 통일할 수 있다(리팩터링 전 동작과 동일).
  presetSelect.addEventListener('change', applyCurrentMazeMode)
  sizeSelect.addEventListener('change', applyCurrentMazeMode)
  regenerateBtn.addEventListener('click', applyCurrentMazeMode)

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
    if (startRunLabel) startRunLabel.textContent = isRunning ? '실행 중' : '주행 시작'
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

  /*
   * ---- RunResult 기록 ----
   * 주행이 끝나는 "그 순간 한 번"만 기록한다. frame()은 매 프레임 스냅샷을 읽으므로,
   * 마지막으로 기록한 종료 상태를 기억해 같은 실행이 여러 번 저장되는 것을 막는다.
   * (리셋하면 status가 idle로 돌아가면서 이 플래그도 함께 풀린다.)
   */
  let recordedTerminalStatus = null
  /** 방금 끝난 주행의 RunResult. "이 결과를 비교에 추가" 버튼이 담는 대상. */
  let latestRunResult = null

  function syncAddToCompareBtn() {
    if (!addToCompareBtn) return
    const inCompare = latestRunResult
      ? compareStore.list().some((entry) => entry.id === latestRunResult.id)
      : false
    addToCompareBtn.disabled = !latestRunResult || inCompare
    if (addToCompareLabel) {
      addToCompareLabel.textContent = inCompare ? '비교표에 담았습니다' : '이 결과를 비교에 추가'
    }
  }

  function recordRunIfFinished(snapshot) {
    if (!isRecordableStatus(snapshot.status)) {
      if (recordedTerminalStatus !== null) {
        recordedTerminalStatus = null
        latestRunResult = null
        syncAddToCompareBtn()
      }
      return
    }
    if (recordedTerminalStatus === snapshot.status) return

    const example = getExampleById(exampleSelect.value)
    const maze = getCurrentMazeSelection()
    const result = createRunResult({
      snapshot,
      algorithmId: example.id,
      algorithmLabel: example.label,
      mazeId: maze.id,
      mazeLabel: maze.label,
    })
    if (!result) return

    recordedTerminalStatus = snapshot.status
    latestRunResult = result
    historyStore.save(result)
    historyPanel.render()
    syncAddToCompareBtn()
  }

  addToCompareBtn?.addEventListener('click', () => {
    if (!latestRunResult) return
    historyPanel.addToCompare(latestRunResult)
    syncAddToCompareBtn()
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
    // 스냅샷은 한 번만 읽어 "표시"와 "기록"에 같은 값을 쓴다.
    const snapshot = engine.getRunSnapshot()
    updateRunMetrics(snapshot)
    recordRunIfFinished(snapshot)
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
  updateAlgorithmTag()
  syncMazeModeFields() // 초기 select 값과 필드 표시 상태를 강제로 일치시킨다(HTML 기본값에 의존하지 않도록)
  updateMazeTags()
  syncAddToCompareBtn()
  historyPanel.render()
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

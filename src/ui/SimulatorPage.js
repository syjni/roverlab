import { renderMaze, renderCar, renderSensors, renderSensorOrigins, renderTrail } from '../render/renderer.js'
import { computeSensors } from '../car/sensors.js'
import { PRESETS, RANDOM_SIZE_OPTIONS, getPresetById, getRandomSizeById, generateRandomMaze } from '../maze/mazeCatalog.js'
import {
  CAR_RATIO_OPTIONS,
  DEFAULT_CAR_RATIO_ID,
  getCarRatioById,
  MIN_BODY_WIDTH_RATIO,
  MAX_BODY_LENGTH_RATIO,
  resolveMaxWidthScale,
  validateCarSize,
} from '../car/carRatioOptions.js'
import { FLOOR_MATERIALS, DEFAULT_FLOOR_MATERIAL_ID, getFloorMaterialById } from '../car/floorMaterials.js'
import { createKeyboardInput } from '../input/keyboard.js'
import { EXAMPLE_ALGORITHMS, getExampleById } from '../examples/exampleAlgorithms.js'
import { RUN_STATUS } from '../game/RunManager.js'
import { createRunResult, isRecordableStatus } from '../game/RunHistory.js'
import { createLocalRunHistoryStore, RUN_HISTORY_KEY, COMPARE_KEY } from '../history/RunHistoryStore.js'
import { SimulationEngine } from '../engine/SimulationEngine.js'
import { createCanvasFitter } from './canvasFit.js'
import { createCodeHighlighter } from './codeEditor.js'
import { createStageTabs } from './stageTabs.js'
import { createRunHistoryPanel } from './runHistoryPanel.js'
import { getAlgorithmColor, formatMazeDimensions } from './runHistoryUi.js'
import { getResetDriveStatus, syncAutopilotToggle } from './simulatorUiState.js'
import { assertMazeModeCoverage, isMazeFieldHidden, normalizeMazeMode, DEFAULT_MAZE_MODE } from './mazeModes.js'
import {
  createUiSettingsStore,
  resolveRestoredMazeMode,
  clampSliderValue,
  UI_SETTINGS_VERSION,
  normalizeSensorConfig,
} from './uiSettingsStore.js'
import { debounce } from './debounce.js'
import {
  DEFAULT_MAZE_TOOL,
  MAZE_TOOL_LABEL,
  applyMazeEdit,
  assertMazeToolCoverage,
  canvasPointToMazePoint,
  describeMazeEdit,
  describeMazeEditRejection,
  normalizeMazeTool,
  resolveMazeEdit,
} from './mazeEditing.js'
import { findMazeProblems } from '../maze/mazeValidation.js'
import { baseIdFromMazeId, buildMazeId, mazeFingerprint } from '../maze/mazeFingerprint.js'
import { deserializeMaze, serializeMaze } from '../maze/mazeSerializer.js'
import { createCustomMazeStore, CustomMazeStoreError } from '../maze/customMazeStore.js'
import { getSafeLocalStorage } from '../history/safeStorage.js'
import {
  SENSOR_STATE_LABEL,
  formatHeading,
  formatSensorDistance,
  getSensorState,
} from './telemetryUi.js'
import { toRunMetricsView } from './runMetricsUi.js'
import { bindPauseRunButton, syncPauseRunButton, syncRunConditionControls } from './pauseRunUi.js'
import {
  captureMazeCanvas,
  formatImageSaveFailure,
  formatImageSaveSuccess,
  syncImageSaveUi,
} from './imageSaveUi.js'
import { getDashboardCaptureRegion } from './dashboardCapture.js'
import { captureDashboardDom } from './dashboardDomCapture.js'
import { createImageCaptureService, normalizeImageCaptureScope } from './imageCaptureService.js'
import { buildCaptureFilename, downloadPngBlob } from './imageDownload.js'
import { createImageCaptureState } from './imageCaptureState.js'
import { createSensorConfigPanel } from './sensorConfigPanel.js'
import {
  isDefaultSensorConfig,
  resolveSensorOffsets,
  resolveSensorOrigin,
} from '../car/sensorConfig.js'

const RUN_STATUS_LABEL = {
  [RUN_STATUS.IDLE]: '대기 중',
  [RUN_STATUS.RUNNING]: '실행 중',
  [RUN_STATUS.PAUSED]: '일시정지',
  [RUN_STATUS.FINISHED]: '주행 완료!',
  [RUN_STATUS.CRASHED]: '충돌',
  [RUN_STATUS.TIMEOUT]: '시간 초과',
}

/**
 * 센서 HUD 카드 5개(4-2: drive(sensor)가 넘기는 5방향 전부를 화면에서 확인할 수 있어야 한다).
 * key는 computeSensors()가 돌려주는 sensors 객체의 키와 같다. idPart는 index.html의
 * `#sensor-<idPart>`/`-state`/`-metric` id 접두어다(rightForward만 케밥 표기라 다르다).
 *
 * 데이터 주도로 둔 이유(4-2 판단(2)): 이미 updateTelemetry는 "이름 배열을 순회하며 같은 3개
 * 필드를 갱신"하는 구조였다 - front/left/right 3개를 5개로 늘리는 것 자체는 이 배열에 항목만
 * 추가하면 끝난다. 곧 4-12(센서 on/off)가 SENSOR_STATE.DISABLED를 추가하면, 이 배열을 도는
 * 같은 루프 한 곳만 고치면 되고 5군데를 따로 손볼 필요가 없다. sensorMetrics 조회 객체
 * 자체를 만드는 부분(DOM querySelector 3개짜리 블록)까지는 반복문으로 뽑아냈지만, 그 이상의
 * 구조 변경(예: 센서 카드 자체를 JS로 동적 생성)은 이번 작업 범위를 넘는다고 판단해 하지
 * 않았다 - index.html의 정적 마크업은 그대로 두었다.
 */
const SENSOR_HUD_KEYS = [
  { key: 'front', idPart: 'front' },
  { key: 'left', idPart: 'left' },
  { key: 'right', idPart: 'right' },
  { key: 'rightForward', idPart: 'right-forward' },
  { key: 'rear', idPart: 'rear' },
]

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
  const mazeViewport = document.querySelector('.maze-viewport')
  const canvasFitter = createCanvasFitter({
    canvas,
    ctx,
    container: mazeViewport,
    stage: mazeStage?.querySelector('main') ?? null,
  })

  // 중앙 스테이지 탭(시뮬레이션 ↔ 코드). 코드 탭에 있는 동안 .maze-stage는 display:none이라
  // clientWidth/Height가 0이 되고 canvasFit이 계산을 건너뛴다 - 캔버스로 돌아오는 순간
  // 레이아웃이 잡힌 다음 프레임에 크기를 다시 맞춘다.
  // onChange: 탭을 바꾼 것도 설정의 일부라 저장한다(persistUiSettings는 아래에서 정의되지만
  // 함수 선언이라 호이스팅된다 - historyPanel의 onRerun과 같은 이유).
  const stageTabs = createStageTabs({
    onShowCanvas: canvasFitter.scheduleResize,
    onChange: () => persistUiSettings(),
  })

  const sensorMetrics = {}
  for (const { key, idPart } of SENSOR_HUD_KEYS) {
    sensorMetrics[key] = {
      value: document.querySelector(`#sensor-${idPart}`),
      state: document.querySelector(`#sensor-${idPart}-state`),
      container: document.querySelector(`#sensor-${idPart}-metric`),
    }
  }
  const vehicleSpeed = document.querySelector('#vehicle-speed')
  const vehicleHeading = document.querySelector('#vehicle-heading')
  const vehicleControlMode = document.querySelector('#vehicle-control-mode')

  // Run Metrics 표시 요소 (값은 engine.getRunSnapshot()에서만 읽는다)
  const metricElapsed = document.querySelector('#metric-elapsed')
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
  const pauseRunBtn = document.querySelector('#pause-run-btn')
  const pauseRunIcon = document.querySelector('#pause-run-icon')
  const pauseRunLabel = document.querySelector('#pause-run-label')
  const runStatusLabel = document.querySelector('#run-status')
  const runTimerLabel = document.querySelector('#run-timer')
  const runModeSelect = document.querySelector('#run-mode-select')
  const imageSaveDock = document.querySelector('.image-save-dock')
  const imageSaveMenuBtn = document.querySelector('#image-save-menu-btn')
  const imageSavePanel = document.querySelector('#image-save-panel')
  const imageSaveBtn = document.querySelector('#image-save-btn')
  const imageSaveScope = document.querySelector('#image-save-scope')
  const dashboardCaptureRegion = getDashboardCaptureRegion(document)
  const imageCaptureService = createImageCaptureService({
    captureMaze: () => captureMazeCanvas(canvas),
    captureDashboard: () => captureDashboardDom(dashboardCaptureRegion),
  })
  const imageSaveHelp = document.querySelector('#image-save-help')
  let latestMazeCanvasPng = null
  const imageCaptureState = createImageCaptureState({
    onInvalidate: () => { latestMazeCanvasPng = null },
  })

  // 상단 바 / 캔버스 헤더의 "지금 어떤 환경인지" 표시 요소들
  const envChipLabel = document.querySelector('#env-chip-label')
  const mazeTag = document.querySelector('#maze-tag')
  const algoTagLabel = document.querySelector('#algo-tag-label')
  const algoTagDot = document.querySelector('#algo-tag .algo-dot')
  const addToCompareBtn = document.querySelector('#add-to-compare-btn')
  const addToCompareLabel = document.querySelector('#add-to-compare-label')

  // RunHistory: 주행이 끝나면 자동으로 쌓이는 실행 로그 + 사용자가 직접 고른 비교 목록.
  // Phase 4에서 localStorage 구현체로 교체했다 - 인터페이스(save/list/remove/clear)가 같아서
  // 아래 두 줄 말고는 아무것도 바뀌지 않았다. 두 컬렉션은 서로 다른 키를 쓴다(같은 키에 넣으면
  // 서로를 덮어쓴다).
  const EXAMPLE_IDS = EXAMPLE_ALGORITHMS.map((example) => example.id)
  const historyStorage = getSafeLocalStorage()
  const historyStore = createLocalRunHistoryStore({ storage: historyStorage, key: RUN_HISTORY_KEY })
  const compareStore = createLocalRunHistoryStore({ storage: historyStorage, key: COMPARE_KEY })
  const historyPanel = createRunHistoryPanel({
    historyStore,
    compareStore,
    knownAlgorithmIds: EXAMPLE_IDS,
    // 함수 선언은 호이스팅되므로 여기서 바로 넘길 수 있다(실제 호출은 사용자 클릭 시점).
    onRerun: (result) => rerunFromResult(result),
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
  const customMazeSelect = document.querySelector('#custom-maze-select')
  const customMazeSelectWrap = document.querySelector('#custom-maze-select-wrap')
  const customMazeManage = document.querySelector('#custom-maze-manage')
  const renameMazeBtn = document.querySelector('#rename-maze-btn')
  const deleteMazeBtn = document.querySelector('#delete-maze-btn')

  // 미로 도구(편집) 요소
  const mazeToolButtons = [...document.querySelectorAll('#maze-tools [data-maze-tool]')]
  const saveMazeBtn = document.querySelector('#save-maze-btn')
  const mazeEditStatus = document.querySelector('#maze-edit-status')
  const mazeProblemList = document.querySelector('#maze-problems')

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
  function setDriveStatus(message) {
    if (!driveStatus) return
    driveStatus.textContent = message
    if (message.startsWith('교착 감지:')) driveStatus.dataset.status = 'stalled'
    else if (message.startsWith('코드 로드 실패:') || message.startsWith('drive(sensor) 오류:')) {
      driveStatus.dataset.status = 'error'
    }
    else driveStatus.removeAttribute('data-status')
  }
  engine.onStatusMessage = (message) => {
    setDriveStatus(message)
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
  const carWidthSlider = document.querySelector('#car-width-slider')
  const carWidthValue = document.querySelector('#car-width-value')
  const carSizeInfo = document.querySelector('#car-size-info')
  const floorMaterialSelect = document.querySelector('#floor-material-select')
  const motorPowerSlider = document.querySelector('#motor-power-slider')
  const turnPowerSlider = document.querySelector('#turn-power-slider')
  const dragSlider = document.querySelector('#drag-slider')
  const motorPowerValue = document.querySelector('#motor-power-value')
  const turnPowerValue = document.querySelector('#turn-power-value')
  const dragValue = document.querySelector('#drag-value')
  const resetVehicleSettingsBtn = document.querySelector('#reset-vehicle-settings-btn')
  const sensorConfigList = document.querySelector('#sensor-config-list')
  const sensorConfigSummary = document.querySelector('#sensor-config-summary')
  const sensorConfigReset = document.querySelector('#sensor-config-reset')
  const sensorWarningBanner = document.querySelector('#sensor-warning-banner')
  const sensorPlacementEdit = document.querySelector('#sensor-placement-edit')
  const sensorPlacementSave = document.querySelector('#sensor-placement-save')
  const sensorPlacementCancel = document.querySelector('#sensor-placement-cancel')
  const sensorPlacementCommitActions = document.querySelector('#sensor-placement-commit-actions')
  const sensorPlacementStatus = document.querySelector('#sensor-placement-status')

  let currentSensorConfig = normalizeSensorConfig(null)
  let sensorPlacementEditing = false
  let sensorPlacementBeforeEdit = null
  let draggingSensorName = null
  const sensorConfigPanel = createSensorConfigPanel({
    container: sensorConfigList,
    summary: sensorConfigSummary,
    resetButton: sensorConfigReset,
    initialConfig: currentSensorConfig,
    onChange(config) {
      currentSensorConfig = config
      engine.setSensorConfig(config)
      if (sensorWarningBanner) {
        sensorWarningBanner.textContent = ''
        sensorWarningBanner.classList.add('hidden')
      }
      if (!sensorPlacementEditing) persistUiSettings()
    },
    onSelect(name) {
      if (sensorPlacementEditing) {
        setSensorPlacementStatus(`${sensorLabel(name)} 센서의 주황색 점을 드래그하세요.`)
      }
    },
  })
  engine.onSensorWarning = (message) => {
    if (!sensorWarningBanner) return
    sensorWarningBanner.textContent = message
    sensorWarningBanner.classList.remove('hidden')
  }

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
    // F1(4-10): "비율 셀렉트 = 시작점" - 비율을 바꾸면 슬라이더의 유효 상한이 바뀌고(2:1이면
    // 0.45로 줄어드는 식), 슬라이더 값도 그 비율의 기본 차폭으로 따라온다. 반대 방향(슬라이더를
    // 직접 움직여도 셀렉트는 그대로 둔다)은 onCarWidthSliderInput에서 지킨다.
    if (carWidthSlider) {
      carWidthSlider.max = String(resolveMaxWidthScale(option.ratio))
      carWidthSlider.value = String(option.widthScale)
      updateCarSizeDisplays(option.widthScale)
    }
    persistUiSettings()
  })

  /**
   * F1(4-10): #car-size-info에 보여줄 회전 여유 문구. MAX_BODY_LENGTH_RATIO(0.9)에
   * 가까워질수록 캡슐이 셀 벽에 닿을 여지가 커진다. 기본값(3:2, widthScale 0.5)의
   * lengthRatio는 0.75인데, PRD 3-3 예시가 이 값에서 "회전 여유 있음"으로 읽혀야 하므로
   * 상한 5%p 이내(>= 0.85)부터만 "빠듯함"으로 표시한다.
   */
  function describeWidthClearance(lengthRatio) {
    if (lengthRatio >= MAX_BODY_LENGTH_RATIO) return '회전 여유 없음'
    if (lengthRatio >= MAX_BODY_LENGTH_RATIO - 0.05) return '회전 여유 빠듯함'
    return '회전 여유 있음'
  }

  /**
   * F1(4-10): #car-width-value(퍼센트)와 #car-size-info(px 실측 + 셀 대비 길이 + 여유)를 갱신한다.
   * clamped가 true면(비율 변경으로 상한을 넘겨 눌린 경우) info 자리에 "왜 눌렸는지"를 대신 보여준다
   * (PRD 3-7 수용 기준: "비율 2:1로 바꾸면 슬라이더 max가 0.45로 줄고 현재 값이 clamp").
   */
  function updateCarSizeDisplays(widthScale, { clamped = false } = {}) {
    if (carWidthValue) carWidthValue.textContent = formatSliderPercent(widthScale)
    if (!carSizeInfo) return
    const ratioOption = getCarRatioById(carRatioSelect.value)
    if (clamped) {
      const maxPct = Math.round(resolveMaxWidthScale(ratioOption.ratio) * 100)
      carSizeInfo.textContent = `선택한 비율에서는 폭 ${maxPct}%가 최대입니다`
      return
    }
    const validation = validateCarSize(widthScale, ratioOption.ratio)
    const bodyWidthPx = engine.maze.cellSize * widthScale
    const bodyLengthPx = bodyWidthPx * ratioOption.ratio
    carSizeInfo.textContent =
      `폭 ${Math.round(bodyWidthPx)}px × 길이 ${Math.round(bodyLengthPx)}px · ` +
      `셀 대비 길이 ${Math.round(validation.lengthRatio * 100)}% · ${describeWidthClearance(validation.lengthRatio)}`
  }

  // 차체 폭 슬라이더(F1, 4-10): 비율은 그대로 두고 폭만 바꾼다 - "셀렉트는 시작점, 슬라이더는
  // 그 위에서 자유롭게" 원칙(PRD 3-3)이라 setCarRatio가 아니라 setCorridorWidthRatio를 쓴다.
  // 유효 상한(resolveMaxWidthScale)은 비율에 따라 하드 상한(0.7)보다 낮을 수 있어 매번 다시
  // 계산해서 클램프한다 - <input max>는 change 핸들러가 갱신하지만, 프로그램적으로 값이 그
  // 밖에서 들어올 가능성(예: 복원 경로)까지 방어한다.
  function onCarWidthSliderInput() {
    const ratioOption = getCarRatioById(carRatioSelect.value)
    const maxScale = resolveMaxWidthScale(ratioOption.ratio)
    let value = Number(carWidthSlider.value)
    let clamped = false
    if (!Number.isFinite(value)) value = ratioOption.widthScale
    if (value > maxScale) {
      value = maxScale
      clamped = true
    }
    if (value < MIN_BODY_WIDTH_RATIO) {
      value = MIN_BODY_WIDTH_RATIO
      clamped = true
    }
    if (String(value) !== carWidthSlider.value) carWidthSlider.value = String(value)
    engine.setCorridorWidthRatio(value)
    updateCarSizeDisplays(value, { clamped })
    persistUiSettingsDebounced()
  }
  carWidthSlider?.addEventListener('input', onCarWidthSliderInput)
  if (carWidthSlider) {
    // 부팅 시 엔진은 이미 DEFAULT_CAR_RATIO_ID의 widthScale로 차를 만들어뒀다(SimulationEngine
    // 생성자) - 여기서는 화면 문구만 그 값에 맞춘다(모터 슬라이더의 updateMotorTuning() 최초
    // 호출과 같은 역할).
    carWidthSlider.max = String(resolveMaxWidthScale(getCarRatioById(carRatioSelect.value).ratio))
    updateCarSizeDisplays(Number(carWidthSlider.value))
  }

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
    persistUiSettings()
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
  // 슬라이더 input은 드래그 한 번에 수십~수백 번 발생한다 - 엔진 갱신(updateMotorTuning)은
  // 그때그때 반영해야 즉각적인 피드백이 되지만, 저장은 debounce로 눌러 드래그가 끝난 뒤
  // 한 번만 setItem이 불리게 한다.
  function onMotorSliderInput() {
    updateMotorTuning()
    persistUiSettingsDebounced()
  }
  motorPowerSlider.addEventListener('input', onMotorSliderInput)
  turnPowerSlider.addEventListener('input', onMotorSliderInput)
  dragSlider.addEventListener('input', onMotorSliderInput)
  updateMotorTuning()

  /**
   * "모두 기본값으로"(4-11, PRD 8-2) - 차량 설정 카드(비율/폭/바닥 재질/모터 3종) +
   * sensorConfig까지 전부 기본값으로 되돌린다. 미로 선택(mazeMode/presetId/sizeId)은 이
   * 카드에 속하지 않으므로 건드리지 않는다 - 사용자가 애써 골라둔 미로를 차량 설정 리셋
   * 한 번에 잃는 건 놀라운 동작이다.
   */
  function resetVehicleSettingsToDefaults() {
    cancelSensorPlacement({ announce: false })
    const defaultRatioOption = getCarRatioById(DEFAULT_CAR_RATIO_ID)
    carRatioSelect.value = defaultRatioOption.id
    engine.setCarRatio(defaultRatioOption.ratio, defaultRatioOption.widthScale)

    if (carWidthSlider) {
      carWidthSlider.max = String(resolveMaxWidthScale(defaultRatioOption.ratio))
      carWidthSlider.value = String(defaultRatioOption.widthScale)
      engine.setCorridorWidthRatio(defaultRatioOption.widthScale)
      updateCarSizeDisplays(defaultRatioOption.widthScale)
    }

    floorMaterialSelect.value = DEFAULT_FLOOR_MATERIAL_ID
    engine.setFloorMaterial(getFloorMaterialById(DEFAULT_FLOOR_MATERIAL_ID))

    motorPowerSlider.value = '1'
    turnPowerSlider.value = '1'
    dragSlider.value = '1'
    updateMotorTuning()

    currentSensorConfig = normalizeSensorConfig(null)
    sensorConfigPanel.setConfig(currentSensorConfig)
    engine.setSensorConfig(currentSensorConfig)
    if (sensorWarningBanner) {
      sensorWarningBanner.textContent = ''
      sensorWarningBanner.classList.add('hidden')
    }

    persistUiSettings()
  }
  resetVehicleSettingsBtn?.addEventListener('click', resetVehicleSettingsToDefaults)

  /*
   * ---- 미로 생성 방식(모드) 배선 ----
   * mazeModes.js의 "모드 -> 보여줄 필드" 표를 그대로 따른다. 여기서는 모드마다
   * (1) 미로를 어떻게 만들어 로드할지, (2) RunResult에 어떤 식별자를 남길지만 정의한다.
   * Phase 3의 '내 미로' 모드는 MODE_FIELDS 한 줄 + 아래 핸들러 한 항목으로 추가된다.
   */
  // 편집해 저장한 미로 목록. localStorage를 쓸 수 없는 환경(시크릿 모드 등)에서는 store가
  // 인메모리로 동작하고 isPersistent가 false다 - 그 사실은 아래에서 문구로 알린다.
  // 저장소 판단은 위에서 한 번만 하고(historyStorage) 세 저장소가 같은 결과를 공유한다.
  const customMazeStore = createCustomMazeStore({ storage: historyStorage })
  // Phase 5: 미로 모드/차체 설정/활성 탭 복원용 설정 저장소. 판단은 위 historyStorage 한 곳만 쓴다.
  const uiSettingsStore = createUiSettingsStore({ storage: historyStorage })

  const mazeFieldElements = {
    preset: presetSelectWrap,
    size: sizeSelectWrap,
    regenerate: regenerateBtn,
    custom: customMazeSelectWrap,
    customManage: customMazeManage,
  }

  /** 지금 '내 미로' select가 가리키는 저장 항목. 없거나 삭제됐으면 null(다른 미로로 대체하지 않는다). */
  function getSelectedCustomEntry() {
    if (!customMazeSelect?.value) return null
    return customMazeStore.get(customMazeSelect.value)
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
      // F2: generateRandomMaze가 초소형(tiny/mini)에만 braiding을 적용한다 - small/medium/large는
      // 지금까지와 동일하게 순수 DFS 완전 미로 그대로다(mazeCatalog.js 주석 참고).
      apply: () => loadMaze(generateRandomMaze(getRandomSizeById(sizeSelect.value))),
      selection: () => {
        const size = getRandomSizeById(sizeSelect.value)
        return { id: `random-${size.id}`, label: size.label }
      },
    },
    custom: {
      apply: () => {
        const entry = getSelectedCustomEntry()
        if (!entry) {
          setMazeEditStatus('저장된 미로가 없습니다. 미로를 편집한 뒤 "현재 미로 저장"을 눌러 보세요.')
          return
        }
        const maze = customMazeStore.getMaze(entry.id)
        if (!maze) {
          // 저장된 데이터가 손상된 경우. getPresetById처럼 다른 미로로 조용히 대체하지 않는다.
          setMazeEditStatus(`"${entry.name}"을 불러올 수 없어 목록에서 제외했습니다.`)
          customMazeStore.remove(entry.id)
          refreshCustomMazeOptions()
          return
        }
        loadMaze(maze)
        setMazeEditStatus(`"${entry.name}"을 불러왔습니다.`)
      },
      selection: () => {
        const entry = getSelectedCustomEntry()
        return entry ? { id: `saved:${entry.id}`, label: entry.name } : { id: 'saved:none', label: '내 미로' }
      },
    },
  }

  // 모드/필드 표와 위 배선이 갈라졌으면 여기서 바로 터뜨린다. 그냥 두면 normalizeMazeMode가
  // "아는 모드"로 통과시켜서, 나중에 렌더 루프 안에서 원인을 알 수 없는 TypeError가 난다.
  assertMazeModeCoverage(Object.keys(mazeModeHandlers), Object.keys(mazeFieldElements))

  function getCurrentMazeMode() {
    return normalizeMazeMode(mazeModeSelect.value)
  }

  /*
   * ---- 미로 식별자 ----
   * select 값만으로 id를 만들면 (1) 같은 크기의 서로 다른 랜덤 미로가 id를 공유하고
   * (2) 프리셋을 편집해도 id가 그대로다. 그러면 runHistoryUi의 ★(최소값) 산정과
   * isDifferentMaze 판정이 **다른 미로를 같은 미로로 묶어** 비교표가 조용히 틀린 값을 보여준다.
   * 그래서 실제 미로 레이아웃의 지문을 id에 붙인다(mazeFingerprint.js 참고).
   */
  /** 지금 엔진에 올라간 미로가 로드 이후 편집됐는지. */
  let mazeEdited = false
  /**
   * 기록에서 복원한 미로처럼 "지금 select 값으로는 설명되지 않는" 미로의 기준 이름.
   * null이면 현재 모드의 selection()을 쓴다. 이게 없으면 재실행한 결과가 원래 기록과 다른
   * mazeId로 남아, 같은 미로인데 비교표에서 "다른 미로"로 갈린다.
   */
  let mazeOriginOverride = null

  /** 현재 선택된 미로의 식별자/이름. RunResult에 "어떤 미로에서 나온 결과인지" 남기는 용도. */
  function getCurrentMazeSelection() {
    const base = mazeOriginOverride ?? mazeModeHandlers[getCurrentMazeMode()].selection()
    const fingerprint = mazeFingerprint(engine.maze)
    return {
      id: buildMazeId({ baseId: base.id, fingerprint, edited: mazeEdited }),
      label: mazeEdited ? `${base.label} (편집)` : base.label,
      fingerprint,
    }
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

  /**
   * @param {import('../maze/Maze.js').Maze} nextMaze
   * @param {{id: string, label: string}|null} origin
   *   기록에서 복원한 미로처럼 현재 select로 설명되지 않는 미로일 때의 기준 이름.
   *   모양은 mazeModeHandlers[...].selection()과 같아야 한다.
   */
  function loadMaze(nextMaze, origin = null) {
    imageCaptureState.invalidate()
    engine.loadMaze(nextMaze)
    // 새 미로는 "편집되지 않은 상태"에서 다시 시작한다(mazeId도 접두사 없이 돌아간다).
    mazeEdited = false
    mazeOriginOverride = origin
    updateRunUi()
    updateMazeTags()
    refreshTelemetry()
    refreshRunMetrics()
    renderMazeProblems()
    canvasFitter.resize()
    window.__maze__ = engine.maze
  }

  mazeModeSelect.addEventListener('change', () => {
    syncMazeModeFields()
    applyCurrentMazeMode()
    persistUiSettings()
  })
  // preset/size/regenerate는 각자의 모드에서만 보이므로, 어느 쪽이 바뀌든 "현재 모드로 다시
  // 만든다"로 통일할 수 있다(리팩터링 전 동작과 동일).
  presetSelect.addEventListener('change', () => {
    applyCurrentMazeMode()
    persistUiSettings()
  })
  sizeSelect.addEventListener('change', () => {
    applyCurrentMazeMode()
    persistUiSettings()
  })
  // regenerate는 같은 크기의 새 랜덤 레이아웃을 만들 뿐 저장할 선택값(모드/크기)이 바뀌지
  // 않는다 - 랜덤 미로 레이아웃 자체는 애초에 복원 대상이 아니다(seed를 저장하지 않는다).
  regenerateBtn.addEventListener('click', applyCurrentMazeMode)

  /*
   * ================= 미로 편집 (Phase 3) =================
   *
   * 좌표 계산과 "무엇이 바뀌는지" 판단은 전부 mazeEditing.js(순수 모듈)가 한다. 여기서는
   * DOM 이벤트를 숫자로 바꿔 넘기고, 결과를 화면 상태에 반영하는 일만 한다.
   */

  function setMazeEditStatus(message) {
    if (mazeEditStatus) mazeEditStatus.textContent = message
  }

  /** 주행을 막는 미로 문제(도착 불가, 출발점 봉쇄 등)를 목록으로 보여준다. */
  function renderMazeProblems(problems = findMazeProblems(engine.maze)) {
    // 목록 요소가 없어도 호출부(주행 시작 게이트)가 판단할 수 있게 항상 problems를 돌려준다.
    if (!mazeProblemList) return problems
    mazeProblemList.replaceChildren()
    for (const problem of problems) {
      const item = document.createElement('li')
      item.textContent = problem.message
      mazeProblemList.append(item)
    }
    mazeProblemList.classList.toggle('hidden', problems.length === 0)
    return problems
  }

  // index.html의 도구 버튼과 MAZE_TOOLS가 갈라졌으면 마운트 시점에 바로 터뜨린다.
  assertMazeToolCoverage(mazeToolButtons.map((button) => button.dataset.mazeTool))

  let activeTool = DEFAULT_MAZE_TOOL

  function syncToolButtons() {
    for (const button of mazeToolButtons) {
      button.setAttribute('aria-pressed', String(button.dataset.mazeTool === activeTool))
    }
    // 편집 중임을 커서로 알린다(CSS: #maze-canvas[data-editing='true']).
    canvas.dataset.editing = String(activeTool !== 'none')
  }

  function setActiveTool(tool) {
    activeTool = normalizeMazeTool(tool)
    syncToolButtons()
    setMazeEditStatus(
      activeTool === 'none'
        ? '편집이 꺼져 있습니다.'
        : `${MAZE_TOOL_LABEL[activeTool]} - 미로를 클릭하세요.`,
    )
  }

  function sensorLabel(name) {
    return {
      front: '전방',
      left: '좌측',
      right: '우측',
      rightForward: '우전방',
      rear: '후방',
    }[name] ?? name
  }

  function setSensorPlacementStatus(message) {
    if (sensorPlacementStatus) sensorPlacementStatus.textContent = message
  }

  function syncSensorPlacementUi() {
    canvas.dataset.sensorEditing = String(sensorPlacementEditing)
    canvas.dataset.sensorDragging = String(Boolean(draggingSensorName))
    sensorPlacementEdit?.classList.toggle('hidden', sensorPlacementEditing)
    sensorPlacementCommitActions?.classList.toggle('hidden', !sensorPlacementEditing)
    sensorConfigPanel.setPlacementEditing(sensorPlacementEditing)
    if (sensorPlacementEdit) sensorPlacementEdit.setAttribute('aria-pressed', String(sensorPlacementEditing))
    updateRunUi()
  }

  function startSensorPlacement() {
    if (engine.runManager.isActive()) {
      setSensorPlacementStatus('주행 중에는 센서 위치를 조정할 수 없습니다.')
      return
    }
    sensorPlacementBeforeEdit = normalizeSensorConfig(currentSensorConfig)
    sensorPlacementEditing = true
    draggingSensorName = null
    setActiveTool('none')
    stageTabs.select?.('canvas')
    syncSensorPlacementUi()
    const selected = sensorConfigPanel.getSelectedSensor()
    setSensorPlacementStatus(`${sensorLabel(selected)} 센서의 주황색 점을 드래그한 뒤 저장하세요.`)
  }

  function saveSensorPlacement() {
    if (!sensorPlacementEditing) return
    sensorPlacementEditing = false
    sensorPlacementBeforeEdit = null
    draggingSensorName = null
    syncSensorPlacementUi()
    persistUiSettings()
    setSensorPlacementStatus('센서 위치를 저장했습니다.')
  }

  function cancelSensorPlacement({ announce = true } = {}) {
    if (!sensorPlacementEditing) return
    if (sensorPlacementBeforeEdit) {
      currentSensorConfig = normalizeSensorConfig(sensorPlacementBeforeEdit)
      sensorConfigPanel.setConfig(currentSensorConfig)
      engine.setSensorConfig(currentSensorConfig)
    }
    sensorPlacementEditing = false
    sensorPlacementBeforeEdit = null
    draggingSensorName = null
    syncSensorPlacementUi()
    if (announce) setSensorPlacementStatus('센서 위치 변경을 취소했습니다.')
  }

  sensorPlacementEdit?.addEventListener('click', startSensorPlacement)
  sensorPlacementSave?.addEventListener('click', saveSensorPlacement)
  sensorPlacementCancel?.addEventListener('click', () => cancelSensorPlacement())

  for (const button of mazeToolButtons) {
    button.addEventListener('click', () => setActiveTool(button.dataset.mazeTool))
  }

  /**
   * 편집이 실제로 반영된 뒤의 후처리.
   *
   * 편집은 "새 실행 경계"다. toggleWall/setStart는 엔진이 들고 있는 그 Maze 인스턴스를 바로
   * 고치므로, 리셋하지 않으면 (1) 출발점을 옮겨도 차는 옛 위치에 남고 (2) 이전 주행의 결과
   * 요약과 지표가 지금 미로와 맞지 않는 값으로 화면에 남는다.
   */
  function onMazeEdited(edit) {
    imageCaptureState.invalidate()
    // 편집 자체가 지문을 바꾸므로 세대 번호는 따로 세지 않는다(mazeFingerprint.js 참고).
    mazeEdited = true

    engine.resetRun()
    if (runModeSelect) runModeSelect.value = engine.runMode // resetRun이 판정 모드를 이지로 되돌린다
    syncAutopilotToggle(autopilotToggle, engine)
    updateRunUi()
    updateMazeTags()
    refreshTelemetry()
    refreshRunMetrics()

    const problems = renderMazeProblems()
    const suffix = problems.length > 0 ? ' 지금은 주행할 수 없는 미로입니다.' : ''
    setMazeEditStatus(`${describeMazeEdit(edit)}${suffix}`)
  }

  /*
   * 클릭 좌표 → 미로 좌표 변환에서 반드시 rect(CSS 픽셀)를 쓴다. canvas.width는 물리 픽셀이라
   * 레티나에서 2배 어긋난다. 이벤트를 캔버스에만 붙이는 것도 중요하다 - .maze-stage는 정사각형
   * 스테이지라서 직사각형 미로에서는 캔버스가 그 안에 중앙 정렬되어 offset이 어긋난다.
   */
  function canvasEventPoint(event) {
    const rect = canvas.getBoundingClientRect()
    return canvasPointToMazePoint({
      offsetX: event.clientX - rect.left,
      offsetY: event.clientY - rect.top,
      rectWidth: rect.width,
      rectHeight: rect.height,
      mazePixelWidth: engine.maze.pixelWidth,
      mazePixelHeight: engine.maze.pixelHeight,
    })
  }

  canvas.addEventListener('pointerdown', (event) => {
    if (sensorPlacementEditing) {
      const point = canvasEventPoint(event)
      if (!point) return
      const selected = sensorConfigPanel.getSelectedSensor()
      const entry = currentSensorConfig[selected]
      const origin = resolveSensorOrigin(engine.car, entry.offsetX, entry.offsetY)
      const hitRadius = Math.max(8, engine.car.width * 0.28)
      if (Math.hypot(point.x - origin.x, point.y - origin.y) > hitRadius) {
        setSensorPlacementStatus(`${sensorLabel(selected)} 센서의 주황색 점을 잡아 드래그하세요.`)
        return
      }
      draggingSensorName = selected
      canvas.setPointerCapture?.(event.pointerId)
      syncSensorPlacementUi()
      event.preventDefault()
      return
    }
    if (activeTool === 'none') return
    // 도구 버튼은 실행 중에 disabled지만, 그 사이 클릭이 들어오는 경로를 여기서도 막는다.
    // 차가 있는 칸에 벽을 세우면 매 프레임 충돌로 영구 정지하고 하드 모드는 즉시 실패한다.
    if (engine.runManager.isActive()) {
      setMazeEditStatus('주행 중에는 미로를 편집할 수 없습니다. 리셋한 뒤 편집하세요.')
      return
    }

    const point = canvasEventPoint(event)
    if (!point) return // 코드 탭 등으로 rect가 0인 경우

    const edit = resolveMazeEdit({ maze: engine.maze, tool: activeTool, x: point.x, y: point.y })
    if (!edit) return // 미로 밖 클릭

    if (edit.type === 'rejected') {
      setMazeEditStatus(describeMazeEditRejection(edit.reason))
      return
    }
    if (!applyMazeEdit(engine.maze, edit)) {
      setMazeEditStatus('이미 그 상태입니다 - 바뀐 것이 없습니다.')
      return
    }

    onMazeEdited(edit)
  })

  canvas.addEventListener('pointermove', (event) => {
    if (!sensorPlacementEditing || !draggingSensorName) return
    const point = canvasEventPoint(event)
    if (!point) return
    const offsets = resolveSensorOffsets(engine.car, point.x, point.y)
    currentSensorConfig = normalizeSensorConfig({
      ...currentSensorConfig,
      [draggingSensorName]: {
        ...currentSensorConfig[draggingSensorName],
        ...offsets,
      },
    })
    engine.setSensorConfig(currentSensorConfig)
    sensorConfigPanel.setConfig(currentSensorConfig)
    setSensorPlacementStatus(
      `${sensorLabel(draggingSensorName)}: 앞뒤 ${formatSignedOffset(offsets.offsetX)} · 좌우 ${formatSignedOffset(offsets.offsetY)}`,
    )
    event.preventDefault()
  })

  function stopSensorDrag(event) {
    if (!draggingSensorName) return
    draggingSensorName = null
    if (canvas.hasPointerCapture?.(event.pointerId)) canvas.releasePointerCapture(event.pointerId)
    syncSensorPlacementUi()
    setSensorPlacementStatus('위치를 확인한 뒤 ‘센서 위치 저장’을 누르세요.')
  }

  canvas.addEventListener('pointerup', stopSensorDrag)
  canvas.addEventListener('pointercancel', stopSensorDrag)

  function formatSignedOffset(value) {
    if (value === 0) return '0.00'
    return `${value > 0 ? '+' : ''}${value.toFixed(2)}`
  }

  /*
   * ---- 저장된 미로 목록 ----
   */
  function refreshCustomMazeOptions(selectedId) {
    if (!customMazeSelect) return
    const entries = customMazeStore.list()
    const previous = selectedId ?? customMazeSelect.value

    customMazeSelect.replaceChildren()
    for (const entry of entries) {
      const option = document.createElement('option')
      option.value = entry.id
      option.textContent = entry.name
      customMazeSelect.appendChild(option)
    }

    const isEmpty = entries.length === 0
    customMazeSelect.disabled = isEmpty
    if (isEmpty) {
      const option = document.createElement('option')
      option.value = ''
      option.textContent = '저장된 미로가 없습니다'
      customMazeSelect.appendChild(option)
    } else if (entries.some((entry) => entry.id === previous)) {
      customMazeSelect.value = previous
    }

    if (renameMazeBtn) renameMazeBtn.disabled = isEmpty
    if (deleteMazeBtn) deleteMazeBtn.disabled = isEmpty
  }

  customMazeSelect?.addEventListener('change', () => {
    applyCurrentMazeMode()
    persistUiSettings()
  })

  saveMazeBtn?.addEventListener('click', () => {
    const base = getCurrentMazeSelection()
    const suggested = window.prompt('저장할 이름을 입력하세요.', base.label)
    if (suggested === null) return // 취소

    try {
      const entry = customMazeStore.save({ name: suggested, maze: engine.maze })
      // 저장된 미로는 이제 "이름이 있는 미로"다. 엔진에 올라간 미로와 내용이 완전히 같으므로
      // mazeId를 saved:<id>로 확정하고 편집 플래그를 내린다(비교표에서 정확한 식별자가 된다).
      mazeEdited = false
      mazeModeSelect.value = 'custom'
      syncMazeModeFields()
      refreshCustomMazeOptions(entry.id)
      updateMazeTags()
      persistUiSettings()
      const notes = []
      if (!customMazeStore.isPersistent) notes.push('이 브라우저에서는 이번 세션만 유지됩니다')
      // 주행 불가 미로도 저장은 허용한다(작업 중인 미로를 잃지 않게). 대신 그 사실을 알린다.
      if (findMazeProblems(engine.maze).length > 0) notes.push('아직 주행할 수 없는 상태입니다')
      const note = notes.length > 0 ? ` (${notes.join(' · ')})` : ''
      setMazeEditStatus(`"${entry.name}" 이름으로 저장했습니다.${note}`)
    } catch (error) {
      if (error instanceof CustomMazeStoreError) {
        setMazeEditStatus(error.message)
        return
      }
      // 직렬화 검증 실패(외곽 경계가 열린 미로 등) - 원인을 그대로 보여준다.
      setMazeEditStatus(`저장할 수 없습니다: ${error.message}`)
    }
  })

  renameMazeBtn?.addEventListener('click', () => {
    const entry = getSelectedCustomEntry()
    if (!entry) return
    const nextName = window.prompt('새 이름을 입력하세요.', entry.name)
    if (nextName === null) return

    try {
      const renamed = customMazeStore.rename(entry.id, nextName)
      if (!renamed) {
        setMazeEditStatus('이미 삭제된 미로입니다.')
        refreshCustomMazeOptions()
        return
      }
      refreshCustomMazeOptions(renamed.id)
      updateMazeTags()
      setMazeEditStatus(`이름을 "${renamed.name}"으로 바꿨습니다.`)
    } catch (error) {
      setMazeEditStatus(error.message)
    }
  })

  deleteMazeBtn?.addEventListener('click', () => {
    const entry = getSelectedCustomEntry()
    if (!entry) return
    if (!window.confirm(`"${entry.name}"을 삭제할까요? 되돌릴 수 없습니다.`)) return

    try {
      const wasLoaded = getCurrentMazeMode() === 'custom'
      customMazeStore.remove(entry.id)
      // 지금 화면의 미로는 그대로 둔다(삭제 때문에 미로가 갑자기 바뀌면 더 놀랍다). 다만 그
      // 미로는 이제 어떤 저장 항목에도 대응하지 않으므로 "저장되지 않은 미로"로 표시한다.
      // 그러지 않으면 select가 가리키는 **다른** 저장 미로의 id로 RunResult가 기록된다.
      if (wasLoaded) mazeEdited = true
      refreshCustomMazeOptions()
      updateMazeTags()
      // 지금 로드돼 있던 미로가 삭제됐을 수 있다 - customMazeId가 더 이상 없는 항목을
      // 가리키지 않도록 즉시 갱신한다(다음 부팅 때 resolveRestoredMazeMode가 어차피 걸러내지만,
      // 여기서 바로 정리해두는 편이 안전하다).
      persistUiSettings()
      setMazeEditStatus(
        wasLoaded
          ? `"${entry.name}"을 삭제했습니다. 화면의 미로는 저장되지 않은 상태입니다.`
          : `"${entry.name}"을 삭제했습니다.`,
      )
    } catch (error) {
      setMazeEditStatus(error.message)
    }
  })

  /*
   * ================= UI 설정 영속화 (Phase 5) =================
   *
   * 저장 범위: 미로 모드(+프리셋/크기/내 미로 선택), 차체 비율, 바닥 재질, 모터 튜닝 슬라이더
   * 3종, 활성 스테이지 탭. 저장하지 않는 것: 랜덤 미로의 실제 레이아웃(seed를 저장하지 않는
   * 구조라 원리적으로 복원 불가능하다 - mazeFingerprint.js 참고) - 크기 선택만 복원한다.
   *
   * 저장/복원 모두 uiSettingsStore.js의 순수 저장소 위에서 이 함수들이 도메인 지식(어떤 값이
   * 지금도 유효한가)을 더한다. 저장은 실패해도 조용히 넘어간다 - 설정 저장은 부가 기능이라
   * 실패가 사용자를 막아서는 안 된다.
   */

  /** 슬라이더의 min/max를 clampSliderValue에 넘길 형태로 읽는다. */
  function sliderRange(slider) {
    return { min: Number(slider.min), max: Number(slider.max) }
  }

  /**
   * currentUiSettings()(새로고침 복원용)와 currentTuning()(F5, 기록에 저장할 하이퍼파라미터)이
   * 공유하는 부분 - 차체 비율/바닥 재질/모터 튜닝. 두 곳에 따로 읽으면 필드 하나가 늘 때마다
   * 두 번 고쳐야 하므로 여기서 한 번만 읽는다.
   */
  function currentCarFloorMotorSettings() {
    return {
      carRatioId: carRatioSelect.value,
      // F1(4-10): 슬라이더가 생겼으니 engine.corridorWidthRatio(실측)이 아니라 슬라이더 값을
      // 그대로 읽는다 - 둘은 onCarWidthSliderInput/change 핸들러가 항상 같게 유지하지만,
      // "사용자가 설정한 값"이라는 의미상 슬라이더 쪽이 이 함수의 취지에 더 맞는다.
      carWidthScale: carWidthSlider ? Number(carWidthSlider.value) : engine.corridorWidthRatio,
      floorMaterialId: floorMaterialSelect.value,
      motorPowerScale: Number(motorPowerSlider.value),
      turnPowerScale: Number(turnPowerSlider.value),
      dragScale: Number(dragSlider.value),
    }
  }

  function currentUiSettings() {
    return {
      version: UI_SETTINGS_VERSION,
      mazeMode: getCurrentMazeMode(),
      presetId: presetSelect.value,
      sizeId: sizeSelect.value,
      customMazeId: customMazeSelect?.value || null,
      ...currentCarFloorMotorSettings(),
      sensorConfig: currentSensorConfig,
      stageTab: stageTabs.getActive(),
    }
  }

  /**
   * F5(4-6): 이번 실행에 실제로 쓰인 하이퍼파라미터 스냅샷 - recordRunIfFinished가
   * createRunResult(tuning)로 그대로 넘긴다(RunHistory.js의 normalizeTuning이 검증/보정한다).
   *
   * carWidthScale: F1(4-10)부터 currentCarFloorMotorSettings()가 슬라이더 값을 직접 채워주므로
   * 여기서 다시 읽지 않는다(engine.corridorWidthRatio와 항상 같은 값이지만, 두 곳에서 따로
   * 읽으면 나중에 하나만 고치고 잊는 사고가 난다 - 이전엔 슬라이더가 없어 여기서 엔진 값을
   * 직접 읽었었다).
   * bodyWidthPx/bodyLengthPx: 여전히 진짜 파생값(px)이라 엔진에서 실측값을 그대로 읽는다.
   * sensorConfig: 기본 배치라면 저장 공간을 아끼기 위해 null, 하나라도 끄면 실제 설정 스냅샷.
   */
  function currentTuning() {
    return {
      ...currentCarFloorMotorSettings(),
      bodyWidthPx: engine.car.width,
      bodyLengthPx: engine.car.length,
      cellSize: engine.maze.cellSize,
      sensorConfig: isDefaultSensorConfig(currentSensorConfig) ? null : currentSensorConfig,
    }
  }

  function persistUiSettings() {
    uiSettingsStore.save(currentUiSettings())
  }

  // 슬라이더 input처럼 짧은 시간에 몰아치는 이벤트 전용 - 드래그가 끝난 뒤 한 번만 저장한다.
  const persistUiSettingsDebounced = debounce(persistUiSettings, 400)

  /**
   * 부팅 시 한 번, 저장된 설정을 읽어 미로 모드/차체 설정/활성 탭을 복원한다.
   * 저장된 값이 없으면(첫 방문 · 손상 · 저장소 사용 불가) 아무것도 건드리지 않는다 -
   * 지금까지의 기본 부팅 동작(첫 프리셋 로드)과 100% 동일하게 유지된다.
   */
  function restoreUiSettings() {
    const saved = uiSettingsStore.load()
    if (!saved) return

    // ---- 미로 모드 + 그 모드의 선택값 ----
    // custom인데 저장된 미로가 이미 삭제된 상태면 기본 모드로 내려앉는다. customMazeStore.get은
    // 의도적으로 null을 돌려주므로(customMazeStore.js 참고), 이 폴백이 없으면 삭제된 미로를
    // 로드하려다 부팅 중 예외가 나 시뮬레이터가 통째로 안 뜬다.
    const hasCustomMaze = Boolean(saved.customMazeId && customMazeStore.get(saved.customMazeId))
    const mode = resolveRestoredMazeMode(saved.mazeMode, {
      hasCustomMaze,
      normalizeMazeMode,
      defaultMode: DEFAULT_MAZE_MODE,
    })

    if (mode === 'preset' && typeof saved.presetId === 'string') {
      presetSelect.value = getPresetById(saved.presetId).id
    }
    if (mode === 'random' && typeof saved.sizeId === 'string') {
      sizeSelect.value = getRandomSizeById(saved.sizeId).id
    }
    if (mode === 'custom' && typeof saved.customMazeId === 'string') {
      customMazeSelect.value = saved.customMazeId
    }
    mazeModeSelect.value = mode
    syncMazeModeFields()
    applyCurrentMazeMode()

    // ---- 센서 설정(4-11/4-12) ----
    currentSensorConfig = normalizeSensorConfig(saved.sensorConfig)
    sensorConfigPanel.setConfig(currentSensorConfig)
    engine.setSensorConfig(currentSensorConfig)

    // ---- 차체 비율 / 바닥 재질 / 모터 튜닝 ----
    if (typeof saved.carRatioId === 'string') {
      carRatioSelect.value = getCarRatioById(saved.carRatioId).id
    }
    if (typeof saved.floorMaterialId === 'string') {
      floorMaterialSelect.value = getFloorMaterialById(saved.floorMaterialId).id
    }
    const motorPower = clampSliderValue(saved.motorPowerScale, sliderRange(motorPowerSlider))
    if (motorPower !== null) motorPowerSlider.value = String(motorPower)
    const turnPower = clampSliderValue(saved.turnPowerScale, sliderRange(turnPowerSlider))
    if (turnPower !== null) turnPowerSlider.value = String(turnPower)
    const drag = clampSliderValue(saved.dragScale, sliderRange(dragSlider))
    if (drag !== null) dragSlider.value = String(drag)

    // DOM에 값만 넣으면 엔진에는 반영되지 않는다 - change/input 리스너를 거쳐야 엔진이 갱신된다
    // (SimulatorPage.js 상단 "차량 설정 패널" 절 참고). 리스너 흉내로 이벤트를 dispatch하는
    // 대신, 이미 있는 갱신 함수를 그대로 호출한다 - 리스너 구현이 바뀌어도 여기가 깨지지 않는다.
    const carRatioOption = getCarRatioById(carRatioSelect.value)
    engine.setCarRatio(carRatioOption.ratio, carRatioOption.widthScale)

    // F1(4-10): 차폭은 비율 복원 "다음"에 처리해야 한다 - 유효 상한(resolveMaxWidthScale)이
    // 비율에 따라 달라지므로, 저장된 폭이 지금 막 복원한 비율에서는 더 이상 유효하지 않을 수
    // 있다(clampSliderValue가 그 상한으로 눌러 담는다). 저장된 값이 없거나 손상됐으면
    // engine이 이미 갖고 있는(=비율의 기본 widthScale) 값을 그대로 화면에 반영한다.
    if (carWidthSlider) {
      const maxScale = resolveMaxWidthScale(carRatioOption.ratio)
      carWidthSlider.max = String(maxScale)
      const restoredWidth = clampSliderValue(saved.carWidthScale, { min: MIN_BODY_WIDTH_RATIO, max: maxScale })
      const widthToApply = restoredWidth !== null ? restoredWidth : Number(carWidthSlider.value)
      carWidthSlider.value = String(widthToApply)
      engine.setCorridorWidthRatio(widthToApply)
      updateCarSizeDisplays(widthToApply)
    }

    engine.setFloorMaterial(getFloorMaterialById(floorMaterialSelect.value))
    updateMotorTuning()

    // ---- 활성 스테이지 탭 ----
    // 알 수 없는 탭 id는 stageTabs.select()가 스스로 무시한다(stageTabs.js 참고) - 두 패널이
    // 함께 사라지는 사고는 나지 않는다. 다만 'code'로 복원되면 캔버스가 hidden인 채로 부팅되어
    // 첫 canvasFit 계산이 0으로 건너뛴다 - 캔버스 탭으로 돌아오면 scheduleResize가 회복시키지만,
    // 부팅 직후 화면은 수동 QA로 눈으로 확인해야 한다(Phase 5 QA 체크리스트 참고).
    if (typeof saved.stageTab === 'string') stageTabs.select(saved.stageTab)
  }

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

  const runConditionControls = [
    mazeModeSelect,
    presetSelect,
    sizeSelect,
    regenerateBtn,
    customMazeSelect,
    renameMazeBtn,
    deleteMazeBtn,
    carRatioSelect,
    carWidthSlider,
    floorMaterialSelect,
    motorPowerSlider,
    turnPowerSlider,
    dragSlider,
    resetVehicleSettingsBtn,
    saveMazeBtn,
    ...(customMazeManage?.querySelectorAll('button') ?? []),
  ].filter(Boolean)

  function updateRunUi() {
    runStatusLabel.textContent = RUN_STATUS_LABEL[engine.runManager.status]
    runStatusLabel.dataset.status = engine.runManager.status
    runTimerLabel.textContent = `${(engine.runManager.elapsedMs / 1000).toFixed(2)}초`
    const status = engine.runManager.status
    imageCaptureState.sync(status)
    const isRunning = status === RUN_STATUS.RUNNING
    const isActive = engine.runManager.isActive()
    startRunBtn.disabled = isActive || sensorPlacementEditing
    syncRunConditionControls(runConditionControls, status)
    sensorConfigPanel.setRunLocked(isActive)
    syncPauseRunButton(pauseRunBtn, pauseRunIcon, status, {
      disabled: sensorPlacementEditing,
      labelElement: pauseRunLabel,
    })
    if (startRunLabel) startRunLabel.textContent = isRunning ? '실행 중' : '주행 시작'
    syncImageSaveUi(imageSaveBtn, status, { helpElement: imageSaveHelp })
    // 주행 판정 중에는 모드를 바꿀 수 없게 막는다 (중간 변경 방지).
    if (runModeSelect) runModeSelect.disabled = isActive
    // 실행 중·일시정지 중 편집 금지: 같은 Maze 인스턴스의 판정 조건을 보존한다.
    for (const button of mazeToolButtons) button.disabled = isActive
    if (saveMazeBtn) saveMazeBtn.disabled = isActive
    if (sensorPlacementEdit) sensorPlacementEdit.disabled = isActive
  }

  function setImageSavePanelOpen(open, { focusScope = false, restoreFocus = false } = {}) {
    if (!imageSaveMenuBtn || !imageSavePanel) return

    imageSavePanel.hidden = !open
    imageSaveMenuBtn.setAttribute('aria-expanded', String(open))
    imageSaveMenuBtn.setAttribute('aria-label', open ? '이미지 저장 옵션 닫기' : '이미지 저장 옵션 열기')
    mazeStage?.classList.toggle('is-save-panel-open', open)
    canvasFitter.scheduleResize()

    if (focusScope && open) {
      requestAnimationFrame(() => imageSaveScope?.focus())
    } else if (restoreFocus && !open) {
      imageSaveMenuBtn.focus()
    }
  }

  imageSaveMenuBtn?.addEventListener('click', () => {
    const open = imageSaveMenuBtn.getAttribute('aria-expanded') !== 'true'
    setImageSavePanelOpen(open, { focusScope: open })
  })

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || imageSavePanel?.hidden) return
    setImageSavePanelOpen(false, { restoreFocus: true })
  })

  document.addEventListener('pointerdown', (event) => {
    if (imageSavePanel?.hidden || imageSaveDock?.contains(event.target)) return
    setImageSavePanelOpen(false)
  })

  imageSaveBtn?.addEventListener('click', async () => {
    if (imageSaveBtn.disabled) return
    const scope = normalizeImageCaptureScope(imageSaveScope?.value)
    const captureToken = imageCaptureState.begin()
    if (!captureToken) return

    syncImageSaveUi(imageSaveBtn, captureToken.status, {
      helpElement: imageSaveHelp,
      processing: true,
    })

    try {
      const capturedPng = await imageCaptureService.capture(scope)
      if (!imageCaptureState.isCurrent(captureToken)) {
        updateRunUi()
        return
      }
      latestMazeCanvasPng = capturedPng
      const filename = buildCaptureFilename({
        scope,
        maze: getCurrentMazeSelection().label,
        algorithm: getExampleById(exampleSelect.value).label,
      })
      downloadPngBlob(latestMazeCanvasPng, filename)
      imageCaptureState.commit(captureToken, capturedPng)
      syncImageSaveUi(imageSaveBtn, captureToken.status, {
        helpElement: imageSaveHelp,
        message: formatImageSaveSuccess(scope, filename),
      })
    } catch (error) {
      if (!imageCaptureState.fail(captureToken)) {
        updateRunUi()
        return
      }
      syncImageSaveUi(imageSaveBtn, captureToken.status, {
        helpElement: imageSaveHelp,
        message: formatImageSaveFailure(scope, error),
      })
    }
  })

  startRunBtn.addEventListener('click', () => {
    if (sensorPlacementEditing) {
      setSensorPlacementStatus('센서 위치를 저장하거나 취소한 뒤 주행을 시작하세요.')
      return
    }
    // 편집으로 도착 불가/출발점 봉쇄가 된 미로는 여기서 막는다. 그대로 시작하면 "왜 안 가는지
    // 알 수 없는" 시간 초과로 끝나고, 그 결과가 RunHistory에 그대로 쌓인다.
    const problems = renderMazeProblems()
    if (problems.length > 0) {
      setMazeEditStatus(`주행할 수 없는 미로입니다 - ${problems[0].message}`)
      return
    }

    imageCaptureState.invalidate()
    engine.startRun(performance.now())
    updateRunUi()
    refreshRunMetrics()
  })

  bindPauseRunButton(pauseRunBtn, engine, {
    onChange: () => {
      updateRunUi()
      refreshTelemetry()
      refreshRunMetrics()
    },
  })

  resetRunBtn.addEventListener('click', () => {
    imageCaptureState.invalidate()
    engine.resetRun()
    if (runModeSelect) runModeSelect.value = engine.runMode
    syncAutopilotToggle(autopilotToggle, engine)
    setDriveStatus(getResetDriveStatus(engine))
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

  /**
   * 기록용 미로 직렬화. 여기서 예외가 새면 렌더 루프가 showFatalError로 멈춘다 - 기록 하나를
   * 못 남기는 것과 시뮬레이터가 죽는 것은 비교할 수 없으므로 null로 넘긴다.
   */
  function serializeMazeSafely(maze) {
    try {
      return serializeMaze(maze)
    } catch {
      return null
    }
  }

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
      // 미로는 select 값이 아니라 **엔진에 올라간 그 미로**를 직렬화한다(편집 결과까지 포함).
      mazeSnapshot: serializeMazeSafely(engine.maze),
      // engine.trail은 살아 있는 배열이다 - createRunResult가 다운샘플링하며 복사한다.
      trail: engine.trail,
      // 예제를 고쳐서 낸 결과도 그대로 재실행할 수 있게 실제 코드를 남긴다.
      code: codeInput.value,
      // F5(4-6): 이번 실행 당시 하이퍼파라미터. 비교표가 "조건이 다른 기록"을 구분하는 근거.
      tuning: currentTuning(),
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

  /**
   * F5(4-8): 기록의 tuning으로 차체 비율/바닥 재질/모터 튜닝 UI + 엔진 상태를 되돌린다.
   * restoreUiSettings()의 "차체 비율 / 바닥 재질 / 모터 튜닝" 절과 같은 순서를 그대로 따른다
   * (DOM에 값만 넣는 걸로는 엔진이 안 바뀐다 - change/input 리스너 대신 갱신 함수를 직접 부른다).
   *
   * tuning이 null이면(v1 승격 기록 = "이 기록에는 설정 정보가 없다") 아무것도 건드리지 않는다 -
   * 알 수 없는 값으로 지금 설정을 덮어쓰는 것보다, 사용자가 지금 만져둔 설정을 그대로 두는
   * 쪽이 덜 놀랍다(그 대신 재실행해도 원래 기록과 같은 결과가 재현된다고 보장하지 않는다 -
   * 애초에 어떤 설정이었는지 모르므로 이건 v1 기록의 근본적인 한계다).
   */
  function restoreTuningFromResult(tuning) {
    if (!tuning || typeof tuning !== 'object') return

    if (typeof tuning.carRatioId === 'string') {
      carRatioSelect.value = getCarRatioById(tuning.carRatioId).id
    }
    if (typeof tuning.floorMaterialId === 'string') {
      floorMaterialSelect.value = getFloorMaterialById(tuning.floorMaterialId).id
    }
    const motorPower = clampSliderValue(tuning.motorPowerScale, sliderRange(motorPowerSlider))
    if (motorPower !== null) motorPowerSlider.value = String(motorPower)
    const turnPower = clampSliderValue(tuning.turnPowerScale, sliderRange(turnPowerSlider))
    if (turnPower !== null) turnPowerSlider.value = String(turnPower)
    const drag = clampSliderValue(tuning.dragScale, sliderRange(dragSlider))
    if (drag !== null) dragSlider.value = String(drag)

    const carRatioOption = getCarRatioById(carRatioSelect.value)
    engine.setCarRatio(carRatioOption.ratio, carRatioOption.widthScale)

    // F1(4-10): restoreUiSettings()와 같은 순서 - 비율을 먼저 되돌린 다음에야 그 비율의
    // 유효 상한을 계산해 저장된 차폭을 clamp할 수 있다.
    if (carWidthSlider) {
      const maxScale = resolveMaxWidthScale(carRatioOption.ratio)
      carWidthSlider.max = String(maxScale)
      const restoredWidth = clampSliderValue(tuning.carWidthScale, { min: MIN_BODY_WIDTH_RATIO, max: maxScale })
      const widthToApply = restoredWidth !== null ? restoredWidth : Number(carWidthSlider.value)
      carWidthSlider.value = String(widthToApply)
      engine.setCorridorWidthRatio(widthToApply)
      updateCarSizeDisplays(widthToApply)
    }

    engine.setFloorMaterial(getFloorMaterialById(floorMaterialSelect.value))
    updateMotorTuning() // 모터 슬라이더 표시 문구 + engine.setMotorTuning + 바닥재질 정보문구까지 갱신

    currentSensorConfig = normalizeSensorConfig(tuning.sensorConfig)
    sensorConfigPanel.setConfig(currentSensorConfig)
    engine.setSensorConfig(currentSensorConfig)

    // 재실행도 "설정을 바꾼 것"이므로 새로고침 후에도 같은 상태가 남는다(다른 설정 변경과 동일하게).
    persistUiSettings()
  }

  /*
   * ---- 기록에서 재실행 ----
   * 저장된 mazeSnapshot으로 그때의 미로를 복원하고, 그 주행에 쓴 코드를 편집기에 되살린다.
   * 미로 식별자는 기록의 mazeId에서 지문을 뗀 기준 이름을 그대로 쓴다 - 그래야 재실행 결과가
   * 원래 기록과 같은 미로로 묶여 비교표에서 나란히 비교된다.
   * F5(4-8): 미로/코드뿐 아니라 tuning(차체·바닥·모터)까지 복원한다 - 예전에는 다른 설정으로
   * 재실행되어 "다시 실행"인데도 결과가 재현되지 않는 게 사실상 버그였다(PRD 7-5 (3)).
   */
  function rerunFromResult(result) {
    if (!result?.mazeSnapshot) {
      setMazeEditStatus('이 기록에는 미로 스냅샷이 없어 복원할 수 없습니다.')
      return
    }

    let restored = null
    try {
      restored = deserializeMaze(result.mazeSnapshot)
    } catch (error) {
      // 손상된 스냅샷으로 "비슷한 미로"를 띄우는 대신 명확히 실패를 알린다.
      setMazeEditStatus(`기록의 미로를 복원할 수 없습니다: ${error.message}`)
      return
    }

    // override는 handlers[mode].selection()과 같은 모양({id, label})이어야 한다 -
    // 모양이 어긋나면 mazeId가 조용히 `unknown#...`이 되어 원래 기록과 다른 미로로 갈린다.
    loadMaze(restored, {
      id: baseIdFromMazeId(result.mazeId),
      label: result.mazeLabel || '기록의 미로',
    })

    // F5(4-8): 차체 비율/바닥 재질/모터 튜닝을 그때 값으로 되돌린다. loadMaze **다음에** 해야
    // 한다 - loadMaze(→ engine.loadMaze → _resetCarToMazeStart)가 지금 corridorWidthRatio로
    // 차를 다시 세팅하므로, 순서가 바뀌면 새 미로가 복원 전 차체 설정으로 잠깐 세팅된다.
    restoreTuningFromResult(result.tuning)

    // 알고리즘 선택과 코드를 그때 상태로 되돌린다. 코드 전문이 남아 있으므로 예제를 고쳐서
    // 낸 결과도 정확히 재현된다(예제 원본으로 덮어쓰지 않는다).
    if (result.algorithmId && [...exampleSelect.options].some((option) => option.value === result.algorithmId)) {
      exampleSelect.value = result.algorithmId
      updateAlgorithmTag()
    }
    if (result.code) {
      codeInput.value = result.code
      codeHighlighter.update()
    }

    // 코드를 Worker에 다시 올려야 자동 주행을 켤 수 있다. 실패 메시지는 engine이 표시한다.
    autopilotToggle.checked = false
    autopilotToggle.disabled = true
    engine
      .loadDriveCode(codeInput.value)
      .then(() => {
        autopilotToggle.disabled = false
      })
      .catch(() => {})

    // F5(4-8): tuning이 없는(v1 승격) 기록은 설정을 복원하지 못했다는 사실을 알린다 -
    // 그렇지 않으면 "다시 실행했는데 결과가 다르네?"를 사용자가 스스로 이상하다고만 느끼고
    // 원인을 알 수 없다.
    const tuningNote = result.tuning ? '' : ' (이 기록엔 설정 정보가 없어 미로/코드만 복원했습니다)'
    setMazeEditStatus(
      `기록(${result.algorithmLabel})의 미로·설정·코드를 불러왔습니다${tuningNote}. "자동주행"을 켜고 "주행 시작"을 누르세요.`,
    )
  }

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
    for (const { key } of SENSOR_HUD_KEYS) {
      const metric = sensorMetrics[key]
      const distance = sensors[key] === null ? null : sensors[key]?.distance
      // rightForward(55° 대각)는 front/left/right/rear와 다른 문턱을 쓴다 - telemetryUi.js의
      // getSensorState 판단(1) 주석 참고.
      const state = getSensorState(distance, engine.maze.cellSize, key)

      setText(metric.value, formatSensorDistance(distance))
      setText(metric.state, SENSOR_STATE_LABEL[state])
      if (metric.container.dataset.state !== state) metric.container.dataset.state = state
    }
    updateVehicleTelemetry()
  }

  function refreshTelemetry() {
    updateTelemetry(computeSensors(engine.maze, engine.car, { sensorConfig: engine.sensorConfig }))
  }

  // Run Metrics: 스냅샷을 한 번 읽어 표시만 갱신한다. 여기서 지표를 다시 계산하지 않고,
  // engine.metrics 내부에 직접 접근하지도 않는다. 기존 요소의 text/class만 바꾼다.
  function updateRunMetrics(snapshot) {
    const view = toRunMetricsView(snapshot)

    setText(metricElapsed, view.elapsed)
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

      const { sensors, wasRunning, justEnded } = engine.tick(now, dt, keyboard.getState())
      updateTelemetry(sensors)
      refreshRunMetrics()

      if (!wasRunning) {
        // Terminal UI sync happens after the final render below.
      } else {
        runTimerLabel.textContent = `${(engine.runManager.elapsedMs / 1000).toFixed(2)}초`
      }

      renderMaze(ctx, engine.maze)
      renderTrail(ctx, engine.trail, engine.car.width)
      renderSensors(ctx, engine.car, sensors)
      renderCar(ctx, engine.car)
      renderSensorOrigins(ctx, engine.car, currentSensorConfig, {
        editing: sensorPlacementEditing,
        selectedSensor: sensorConfigPanel.getSelectedSensor(),
      })
      if (wasRunning || justEnded) updateRunUi()
    } catch (err) {
      // 렌더 루프 안에서 예상 못한 예외가 나면 조용히 멈추는 대신 사용자에게 알리고 루프를 중단한다.
      // (여기서 requestAnimationFrame을 다시 부르지 않으므로 같은 에러가 매 프레임 반복되지 않는다.)
      showFatalError('시뮬레이션 실행 중 오류가 발생해 멈췄습니다. "리셋"을 눌러보거나 페이지를 새로고침해 주세요.', err)
      return
    }

    requestAnimationFrame(frame)
  }

  refreshCustomMazeOptions() // 저장된 미로 목록을 먼저 채운다(모드 표시/식별자 계산이 이걸 참조한다)
  restoreUiSettings() // 저장된 설정이 있으면 미로 모드/차체 설정/활성 탭을 덮어쓴다(없으면 아무것도 안 한다)
  syncToolButtons()
  updateRunUi()
  updateFloorMaterialInfo()
  updateAlgorithmTag()
  syncMazeModeFields() // 초기 select 값과 필드 표시 상태를 강제로 일치시킨다(HTML 기본값에 의존하지 않도록)
  updateMazeTags()
  renderMazeProblems()
  if (customMazeStore.droppedOnLoad > 0) {
    setMazeEditStatus(`저장된 미로 ${customMazeStore.droppedOnLoad}개를 읽을 수 없어 목록에서 제외했습니다.`)
  } else if (!customMazeStore.isPersistent) {
    setMazeEditStatus('이 브라우저에서는 저장 공간을 쓸 수 없어, 저장한 미로가 이번 세션만 유지됩니다.')
  }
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

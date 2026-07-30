import { Car } from '../car/Car.js'
import { checkCarCollision } from '../car/collision.js'
import { computeSensors } from '../car/sensors.js'
import { normalizeSensorConfig } from '../car/sensorConfig.js'
import { getStartFacingAngle } from '../maze/startFacing.js'
import { toManualInput, MANUAL_TURN_SPEED } from '../car/manualControl.js'
import { validateDriveResult } from '../car/driveContract.js'
import { DriveRunner } from '../worker/driveRunner.js'
import { RunManager, RUN_MODE, RUN_STATUS, isCarAtGoal } from '../game/RunManager.js'
import { RunMetrics } from '../game/RunMetrics.js'
import { StallDetector } from '../game/stallDetector.js'
import {
  getCarRatioById,
  DEFAULT_CAR_RATIO_ID,
  DEFAULT_CORRIDOR_WIDTH_RATIO,
} from '../car/carRatioOptions.js'

const NO_INPUT = { forward: false, backward: false, left: false, right: false, steer: 0 }
const TERMINAL_RUN_STATUSES = new Set([RUN_STATUS.FINISHED, RUN_STATUS.CRASHED, RUN_STATUS.TIMEOUT])

// 8일차 개선 #4: 6일차의 CAR_RADIUS_RATIO(0.15, 지름이 통로의 30%)는 지나치게 작았다.
// 요구사항 문서는 실제 차로:차폭 비유(3.0~3.5m 대 2.0~2.5m)에 맞춰 0.65~0.75를 제안했지만,
// 이 시뮬레이터는 통로가 정확히 1칸(cellSize) 폭인 그리드 미로라, 차체 길이(length =
// width*carRatio)가 cellSize를 넘으면 "셀 중앙에 똑바로 서 있기만 해도" 이웃 벽에 캡슐이
// 겹쳐버린다(직접 스윕해서 확인: ratio 0.65~0.75 x 기본 차체비율 3:2=carRatio 1.5는 length가
// cellSize의 105~112%가 되어 출발 직후부터 충돌 판정이 남). 기본 차체비율(carRatio=1.5)
// 기준으로 length <= cellSize를 유지하려면 ratio <= 1/1.5 ≈ 0.667이 필요하고, 실제 회전
// 여유(코너를 도는 동안 필요한 클리어런스)까지 감안해 0.5로 정했다 - 6일차 기준(0.3)보다는
// 확실히 커지되, 기본 예제들이 출발 직후 바로 갇히지는 않는 값이다. 그래도 차체가 커진 만큼
// 좁은 통로 회전 시 충돌 빈도는 이전보다 늘어날 수 있다(README 알려진 제한사항 참고).
//
// 이제 이 값은 "옵션이 따로 지정하지 않았을 때의 기본 차폭"이고, 차체 비율마다 다른 값을 쓸 수
// 있다(carRatioOptions.js의 widthScale 참고 - 길쭉한 2:1은 좁은 차폭이 필요하다).
const CORRIDOR_WIDTH_RATIO = DEFAULT_CORRIDOR_WIDTH_RATIO

// 차량이 지나온 경로(trail). 성공 기준 "차량 경로를 화면에서 확인"을 위해 최근 위치를 저장해 옅은 선으로 그린다.
const MAX_TRAIL_POINTS = 1500

/**
 * RoverLab 리팩터링 Phase 1: main.js에 뭉쳐 있던 "시뮬레이션 루프 + 상태"를 DOM과
 * 완전히 분리된 클래스로 뽑아냈다. DOM/캔버스/이벤트 배선은 전혀 모르고, car/maze/sensors/
 * collision/RunManager/DriveRunner 같은 순수 로직만 조립·오케스트레이션한다.
 *
 * 이렇게 분리하면 (a) Node 테스트에서 requestAnimationFrame 없이 tick()을 직접 호출해
 * 검증할 수 있고, (b) 나중에 비교 뷰에서 이 엔진 인스턴스를 여러 개 동시에 띄우는 것도
 * 자연스러워진다(RoverLab 로드맵의 전제조건).
 *
 * 동작은 리팩터링 전(main.js 안의 코드)과 100% 동일하게 유지하는 것이 이 Phase의 목표이므로,
 * 로직을 개선하거나 새 기능을 넣지 않았다 - 그대로 옮기기만 했다.
 */
export class SimulationEngine {
  /**
   * @param {{maze: import('../maze/Maze.js').Maze, carRatio?: number, widthScale?: number,
   *          driveRunner?: DriveRunner}} options
   *   widthScale: 셀 대비 차폭. 차체 비율 옵션이 지정한 값을 그대로 받는다(생략 시 기본 0.5).
   */
  constructor({
    maze,
    carRatio = getCarRatioById(DEFAULT_CAR_RATIO_ID).ratio,
    widthScale = getCarRatioById(DEFAULT_CAR_RATIO_ID).widthScale ?? CORRIDOR_WIDTH_RATIO,
    sensorConfig,
    driveRunner = new DriveRunner(),
  } = {}) {
    if (!maze) throw new Error('SimulationEngine에는 초기 maze가 필요합니다.')

    this.maze = maze
    // 미로를 교체할 때마다 cellSize에 맞춰 차폭을 다시 계산해야 하므로, 현재 선택된
    // 셀 대비 차폭을 엔진이 들고 있는다(_resetCarToMazeStart가 이 값을 쓴다).
    this.corridorWidthRatio = widthScale
    this.car = new Car({
      x: 0,
      y: 0,
      angle: 0,
      width: maze.cellSize * this.corridorWidthRatio,
      carRatio,
    })
    this.runManager = new RunManager()
    // Phase 2B: 주행 성능 지표 모델. 엔진이 소유하고 tick()에서 관측값을 먹여준다.
    // 외부(UI)는 getRunSnapshot()으로만 읽고, 내부 상태를 직접 수정하지 않는다.
    this.metrics = new RunMetrics()
    this.stallDetector = new StallDetector()
    this._hasWarnedStall = false
    this.runMode = RUN_MODE.EASY // 개선 요구사항 1: 기본값은 이지 모드
    this.trail = []

    // F3/F4(4-13/4-12): 센서 배치·on/off 상태. normalizeSensorConfig(undefined)가 기본값
    // (오프셋 0, 전부 활성 - 지금까지의 SENSOR_DEFS와 동일)을 채워주므로 옵션을 생략해도
    // 기존 동작과 완전히 같다.
    this.sensorConfig = normalizeSensorConfig(sensorConfig)

    this.driveRunner = driveRunner
    // F4(4-12): DriveRunner가 감지한 "null 센서 접근"을 여기서 받는다. dedup 정책(같은
    // 센서는 "이번 주행"에 한 번만 경고)은 이 엔진이 담당한다 - DriveRunner/workerProtocol은
    // 매 run() 호출(매 프레임)마다 상태가 없는 순수 전달자라 "주행의 경계"를 모른다.
    this.driveRunner.onSensorWarning = (names) => this._handleSensorWarning(names)
    this._hasWarnedDisabledSensor = false
    this.autopilotEnabled = false
    this.awaitingDriveResult = false
    this.driveRequestId = 0
    this.autoInput = NO_INPUT
    // 자동 주행 시 drive() 호출은 Worker 응답을 기다리느라 매 프레임 일어나지 않는다.
    // 그래서 "직전 결정 이후 실제로 흐른 시간"을 누적해두었다가 다음 drive() 호출의 sensor.dt로 넘긴다.
    // 이렇게 해야 예제의 90도 회전 계산(turnRemaining -= turnSpeed*dt)이 실제 회전량과 일치한다.
    this.driveDtAccumulator = 0

    // UI(SimulatorPage)가 설정하는 콜백: 자동주행 상태 메시지나 주행 결과 메시지가 바뀔 때 불린다.
    // (message: string) => void
    this.onStatusMessage = null
    // F4(4-12): 꺼진 센서를 참조했을 때의 경고 전용 콜백(message: string) => void. onStatusMessage와
    // 분리한 이유는 아래 _handleSensorWarning 주석 참고.
    this.onSensorWarning = null

    this._resetCarToMazeStart()
  }

  _emitStatus(message) {
    if (message && this.onStatusMessage) this.onStatusMessage(message)
  }

  /**
   * F3/F4(4-13/4-12): 센서 배치·on/off를 통째로 바꾼다. normalizeSensorConfig를 거치므로
   * 잘못된/부분적인 입력이 들어와도 항상 완전한 5센서 객체가 된다(front는 항상 enabled로
   * 강제된다 - PRD 6-3).
   */
  setSensorConfig(config) {
    this.sensorConfig = normalizeSensorConfig(config)
  }

  /**
   * F4(4-12): DriveRunner(워커)가 이번 run() 호출에서 감지한 "null 센서 접근" 이름 목록을
   * 받아, 같은 센서에 대해 "이번 주행"당 한 번만 사용자에게 경고한다.
   *
   * 왜 onStatusMessage를 재사용하지 않고 별도 콜백을 두는가: onStatusMessage는 "자동 주행
   * 중"/"drive(sensor) 오류: ..." 같은 상태 문구를 계속 덮어쓰는 단일 라인이다. 이 경고는
   * drive() 콜백(.then)이 끝나자마자 onStatusMessage가 "자동 주행 중"으로 곧바로 되돌리므로,
   * 같은 채널을 쓰면 사실상 보이기도 전에 지워진다. 그래서 UI가 독립적으로 누적 표시할 수
   * 있게 별도 콜백으로 분리했다(SimulatorPage.js가 배너에 쌓아 보여준다).
   *
   * "이번 주행"의 경계는 setAutopilotEnabled(true)로 잡는다(아래 참고) - drive()가 실제로
   * 반복 호출되기 시작하는 시점과 정확히 일치하고, RunManager의 시작/기록 여부와 무관하게
   * (수동 관찰 목적으로 자동주행만 켜둔 경우에도) 경고가 정상 동작해야 하기 때문이다.
   */
  _handleSensorWarning(names) {
    if (this._hasWarnedDisabledSensor || names.length === 0) return
    this._hasWarnedDisabledSensor = true
    const labels = names.map((name) => `'${name}'`).join(', ')
    const message = `⚠ ${labels} 센서는 꺼져 있습니다 (값: null). 센서 배치 설정에서 켤 수 있습니다.`
    console.warn(message)
    this._emitSensorWarning(message)
  }

  _emitSensorWarning(message) {
    if (message && this.onSensorWarning) this.onSensorWarning(message)
  }

  _resetCarToMazeStart() {
    const { maze, car } = this
    const x = (maze.start.col + 0.5) * maze.cellSize
    const y = (maze.start.row + 0.5) * maze.cellSize
    // 8일차 개선 #1: 시작 각도를 항상 동쪽(0)으로 고정하지 않고, 시작 셀에서 열린 방향을 향하게
    // 한다 - 그래야 front-blocked 대응이 없는 사용자 코드도 출발 즉시 전진할 수 있다.
    car.reset(x, y, getStartFacingAngle(maze))
    // 8일차 개선 #4: 미로(cellSize)가 바뀔 때마다 통로 폭 비율에 맞춰 차폭/차체 길이를 재계산한다.
    car.setWidth(maze.cellSize * this.corridorWidthRatio)
    this.trail = [{ x, y }]
    this.stallDetector?.reset()
    this._hasWarnedStall = false
  }

  /** 미로를 교체한다(프리셋 변경/랜덤 재생성). 차량 위치와 주행 판정을 초기 상태로 되돌린다. */
  loadMaze(maze) {
    this.maze = maze
    this._resetCarToMazeStart()
    this.runManager.reset()
    // 미로 변경/재생성은 새 실행 경계다. 이전 실행 지표를 버리고, 시작점 재배치 거리도 집계하지 않는다.
    this.metrics.reset()
  }

  // --- 차량 설정 패널이 위임하는 물리 파라미터 변경 (8일차 개선 #3, #5, #6) ---
  /**
   * 차체 비율을 바꾼다. widthScale을 함께 주면 셀 대비 차폭까지 갱신한다 - 길쭉한 비율(2:1)은
   * 좁은 차폭이 아니면 정지 상태로도 벽에 닿기 때문이다(carRatioOptions.js 참고).
   * widthScale을 생략하면 지금 쓰던 차폭을 유지하므로, 기존 호출부는 동작이 그대로다.
   *
   * @param {number} ratio length/width
   * @param {number} [widthScale] 셀 대비 차폭
   */
  setCarRatio(ratio, widthScale) {
    if (typeof widthScale === 'number' && Number.isFinite(widthScale) && widthScale > 0) {
      this.corridorWidthRatio = widthScale
    }
    this.car.setCarRatio(ratio)
    // setWidth가 현재 carRatio로 length를 다시 계산하므로 비율을 먼저 반영한 뒤 폭을 준다.
    this.car.setWidth(this.maze.cellSize * this.corridorWidthRatio)
  }

  /**
   * F1(4-10): 차체 비율(carRatio)은 그대로 두고 셀 대비 차폭만 바꾼다 - 차폭 슬라이더가
   * 비율 셀렉트와 독립적으로 값을 조작할 때 쓴다(setCarRatio는 둘을 함께 바꾸는 경로,
   * 이쪽은 폭 하나만). 주행 중에도 즉시 반영된다(기존 setCarRatio와 동일한 동작 - PRD 3-6).
   * @param {number} scale 셀 대비 차폭 비율(0보다 큰 유한수가 아니면 무시한다)
   */
  setCorridorWidthRatio(scale) {
    if (typeof scale !== 'number' || !Number.isFinite(scale) || scale <= 0) return
    this.corridorWidthRatio = scale
    this.car.setWidth(this.maze.cellSize * this.corridorWidthRatio)
  }

  setFloorMaterial(material) {
    this.car.setFloorMaterial(material)
  }
  setMotorTuning(tuning) {
    this.car.setMotorTuning(tuning)
  }

  setRunMode(mode) {
    this.runMode = mode === RUN_MODE.HARD ? RUN_MODE.HARD : RUN_MODE.EASY
  }

  startRun(now) {
    this._resetCarToMazeStart()
    this.runManager.start(now)
    // 지표 시작 기준값은 "시작점으로 리셋된 직후"의 차량 상태로 잡는다.
    // 이래야 리셋/시작에 의한 순간이동이 이동 거리에 포함되지 않는다.
    this.metrics.start({
      position: { x: this.car.x, y: this.car.y },
      angle: this.car.angle,
      cellSize: this.maze.cellSize,
      mazeSize: { rows: this.maze.rows, cols: this.maze.cols },
      runMode: this.runMode,
    })
  }

  pauseRun(now) {
    const paused = this.runManager.pause(now)
    if (paused) this._stopMotionDuringPause()
    return paused
  }

  resumeRun(now) {
    const resumed = this.runManager.resume(now)
    if (resumed) {
      this.driveRequestId += 1
      this.awaitingDriveResult = false
      this.autoInput = NO_INPUT
      this.driveDtAccumulator = 0
    }
    return resumed
  }
  resetRun() {
    this._resetCarToMazeStart()
    this.runManager.reset()
    this.metrics.reset()
    // 개선 요구사항 1: 리셋하면 모드도 이지로 되돌린다.
    this.runMode = RUN_MODE.EASY
  }

  /**
   * UI(Phase 2C)가 사용할 읽기 전용 지표 스냅샷.
   * - 실행 중: 현재까지 누적된 지표 + 실시간 elapsedMs
   * - 종료 후: 고정된 최종 결과(runManager.elapsedMs가 종료 시점에 고정되므로 함께 고정됨)
   * - idle: 0 값과 idle 상태
   * 반환 객체는 매 호출 새로 만들어지며, 호출자가 수정해도 내부 상태에 영향이 없다.
   */
  getRunSnapshot() {
    return this.metrics.getSnapshot({ elapsedMs: this.runManager.elapsedMs })
  }

  stopAutopilot(message) {
    this.autopilotEnabled = false
    this.autoInput = NO_INPUT
    this.driveDtAccumulator = 0
    this._emitStatus(message)
  }

  /**
   * 완주/충돌/시간 초과가 확정된 순간의 차량과 제어 입력을 함께 고정한다.
   * RunManager의 타이머만 멈추고 물리 루프를 계속 돌리면 차가 도착점을 지나가 사용자는
   * 주행이 끝나지 않은 것으로 보게 된다. 결과 메시지는 호출부에서 따로 내보내므로 여기서는
   * 상태 메시지를 덮어쓰지 않는다.
   */
  _stopMotionDuringPause() {
    this.driveRequestId += 1
    this.awaitingDriveResult = false
    this.autoInput = NO_INPUT
    this.driveDtAccumulator = 0
    this.car.stop()
  }
  _stopMotionAfterRun() {
    this.autopilotEnabled = false
    this.autoInput = NO_INPUT
    this.driveDtAccumulator = 0
    this.car.stop()
  }

  setAutopilotEnabled(enabled) {
    this.driveRequestId += 1
    this.awaitingDriveResult = false
    this.autopilotEnabled = enabled
    this.autoInput = NO_INPUT
    this.driveDtAccumulator = 0
    // F4(4-12): 자동주행을 새로 켤 때마다 "이번 주행"이 새로 시작된다고 본다 - drive()가
    // 실제로 반복 호출되기 시작하는 시점이 바로 여기라서, 꺼진 센서 경고의 1회 제한도
    // 여기서 리셋해야 "이전에 껐던 자동주행에서 이미 경고했다"는 이유로 이번엔 조용히
    // 넘어가는 일이 없다.
    if (enabled) this._hasWarnedDisabledSensor = false
    this._emitStatus(enabled ? '자동 주행 중' : '수동 조작 모드')
  }

  /** 사용자 코드를 (재)로드한다. 성공/실패 메시지는 onStatusMessage로 알린다. */
  loadDriveCode(code) {
    this._emitStatus('코드 로딩 중...')
    this.autopilotEnabled = false

    return this.driveRunner
      .loadCode(code)
      .then(() => {
        this._emitStatus('drive(sensor) 로드 완료 - 자동 주행을 켤 수 있어요.')
      })
      .catch((err) => {
        this._emitStatus(`코드 로드 실패: ${err.message}`)
        throw err
      })
  }

  _requestDriveDecision(sensors) {
    if (this.awaitingDriveResult || !this.autopilotEnabled || !this.runManager.isRunning()) return
    this.awaitingDriveResult = true
    const requestId = ++this.driveRequestId

    // 누적된 시간을 이번 결정의 dt로 넘기고 초기화한다 (최소 한 프레임 분량은 보장).
    const driveDt = this.driveDtAccumulator > 0 ? this.driveDtAccumulator : 1 / 60
    this.driveDtAccumulator = 0

    // F4(4-12): 꺼진 센서는 sensors[name] 자체가 null이다(computeSensors 참고) - .distance로
    // 바로 파고들면 그 순간 TypeError가 난다. front는 항상 켜져 있으므로(sensorConfig.js의
    // front 강제 규칙) 그대로 두고, 나머지 4개만 null 여부를 먼저 확인한다.
    this.driveRunner
      .run({
        front: sensors.front.distance,
        left: sensors.left === null ? null : sensors.left.distance,
        right: sensors.right === null ? null : sensors.right.distance,
        rightForward: sensors.rightForward === null ? null : sensors.rightForward.distance,
        rear: sensors.rear === null ? null : sensors.rear.distance,
        dt: driveDt,
        cellSize: this.maze.cellSize,
        turnSpeed: this.car.turnSpeed,
      })
      .then((result) => {
        if (requestId !== this.driveRequestId || !this.autopilotEnabled || !this.runManager.isRunning()) return
        this.autoInput = validateDriveResult(result)
        if (this.autopilotEnabled) this._emitStatus('자동 주행 중')
      })
      .catch((err) => {
        if (requestId !== this.driveRequestId || !this.autopilotEnabled || !this.runManager.isRunning()) return
        this.autoInput = NO_INPUT
        if (this.driveRunner.ready) {
          // 일시적 오류(잘못된 반환값 등): 자동 주행은 유지하되 메시지만 표시
          this._emitStatus(`drive(sensor) 오류: ${err.message}`)
        } else {
          // Worker가 죽음(무한 루프 타임아웃 등): 자동 주행을 끄고 재로드를 안내해
          // 매 프레임 같은 오류가 반복되는 것을 막는다.
          this.stopAutopilot(`${err.message} 자동 주행을 껐어요. "코드 불러오기"로 다시 시작하세요.`)
        }
      })
      .finally(() => {
        if (requestId === this.driveRequestId) this.awaitingDriveResult = false
      })
  }

  /**
   * 한 프레임을 진행한다. DOM/캔버스에 전혀 의존하지 않으므로 Node 테스트에서도
   * requestAnimationFrame 없이 직접 호출할 수 있다.
   *
   * @param {number} now performance.now()류의 누적 ms 타임스탬프 (RunManager 경과시간 계산용)
   * @param {number} dt 초 단위 프레임 간격 (호출자가 clamp해서 넘긴다)
   * @param {{forward?:boolean, backward?:boolean, left?:boolean, right?:boolean}} manualKeyboardState
   *   자동주행이 꺼져 있을 때 쓰는 수동 조작 입력(키보드 상태)
   * @returns {{sensors: object, collided: boolean, wasRunning: boolean, justEnded: boolean}}
   */
  tick(now, dt, manualKeyboardState) {
    const { maze, car } = this
    const sensors = computeSensors(maze, car, { sensorConfig: this.sensorConfig })

    // 종료 화면을 보고 있는 동안에는 키가 눌려 있거나 마지막 자동 입력이 남아 있어도 차량을
    // 다시 움직이지 않는다. 새 주행(startRun) 또는 리셋(resetRun)이 상태를 풀어준다.
    if (TERMINAL_RUN_STATUSES.has(this.runManager.status)) {
      car.stop()
      return { sensors, collided: false, wasRunning: false, justEnded: false }
    }

    if (this.runManager.status === RUN_STATUS.PAUSED) {
      this._stopMotionDuringPause()
      return { sensors, collided: false, wasRunning: false, justEnded: false }
    }

    // 자동주행은 "주행 시작"으로 판정이 진행 중일 때만 실제로 차를 움직인다. 판정 시작 전에
    // autopilot 토글만 켜둔 상태로는 drive(sensor) 요청 자체를 보내지 않는다 - 그렇지 않으면
    // 사용자 코드 내부 상태(예: 남은 회전각 누적)가 실제로 움직이지 않은 채로 앞서 나가버려서,
    // 정작 "주행 시작"을 누른 뒤 첫 판단이 어긋난다.
    const runIsActive = this.runManager.isRunning()
    if (this.autopilotEnabled && runIsActive) {
      this.driveDtAccumulator += dt // 다음 drive() 호출의 sensor.dt로 넘길 실제 경과 시간을 누적
      this._requestDriveDecision(sensors) // Worker 응답은 비동기 - 도착하면 다음 프레임부터 반영됨
    }
    // 이 프레임의 입력을 "무엇으로" 결정하는지를 여기서 확정해 지표에 넘긴다.
    // autopilot이 켜져 있고 판정이 진행 중이면 이 프레임의 입력은 autoInput(자동 결정 결과)이고,
    // 아니면(꺼져 있거나 아직 "주행 시작" 전) 수동 입력이다.
    // _requestDriveDecision의 오류/무한루프 방어(stopAutopilot)는 비동기 콜백에서 일어나므로 이
    // 동기 tick 안에서 autopilotEnabled가 바뀌지 않지만, "처리 후 상태"가 아니라 "입력을 만든
    // 시점의 소스"를 기록해야 안전하므로 여기서 지역 변수로 못 박는다.
    const usingAutopilot = this.autopilotEnabled && runIsActive
    const input = usingAutopilot
      ? this.autoInput
      : toManualInput(manualKeyboardState ?? NO_INPUT, car.turnSpeed, MANUAL_TURN_SPEED)
    const controlModeUsed = usingAutopilot ? 'auto' : 'manual'

    const nextPos = car.integrate(input, dt)
    // 8일차 개선 #3: 원 하나 대신 차체 width/length를 반영한 캡슐 근사로 충돌을 검사한다.
    // car.angle은 integrate()가 이미 이번 프레임 회전을 반영한 값이라, 다음 위치 기준으로
    // 캡슐도 새 각도를 쓴다.
    const collided = checkCarCollision(maze, nextPos.x, nextPos.y, car.angle, car.width, car.length)

    if (collided) {
      // 연습 주행 중에는 벽에 닿으면 그 자리에서 정지만 한다.
      // "주행 시작"으로 판정이 진행 중일 때만 충돌이 실제 결과로 기록된다(아래 참고).
      car.stop()
    } else {
      car.applyPosition(nextPos)
      const last = this.trail[this.trail.length - 1]
      // 미세한 흔들림까지 다 기록하지 않도록 일정 거리 이상 움직였을 때만 점을 추가
      if (!last || Math.hypot(car.x - last.x, car.y - last.y) >= 2) {
        this.trail.push({ x: car.x, y: car.y })
        if (this.trail.length > MAX_TRAIL_POINTS) this.trail.shift()
      }
    }

    // runManager.update() 호출 여부는 "이번 tick 시작 시점"의 isRunning()을 기준으로 한다
    // (main.js의 원래 frame() 분기와 동일 - update() 자체가 상태를 바꿀 수 있으므로 먼저 캡처).
    const wasRunning = this.runManager.isRunning()
    let justEnded = false
    if (wasRunning) {
      const reachedGoal = isCarAtGoal(maze, car)
      justEnded = this.runManager.update({ now, collided, reachedGoal, mode: this.runMode })

      // 이 프레임은 "실행 중"에 실제로 움직인 프레임이므로 지표에 관측시킨다.
      // 주행을 끝내는 마지막 프레임(justEnded)의 이동/회전/충돌도 반드시 포함해야 하므로,
      // finish() "이전"에 observe()를 먼저 부른다.
      this.metrics.observe({
        position: { x: car.x, y: car.y },
        angle: car.angle,
        collided,
        controlMode: controlModeUsed,
        status: 'running',
        dtMs: dt * 1000,
      })

      if (justEnded) {
        // RunManager가 종료 상태로 확정된 tick에서, 위 observe로 마지막 프레임을 담은 뒤 고정한다.
        this.metrics.finish({
          status: this.runManager.status,
          elapsedMs: this.runManager.elapsedMs,
          runMode: this.runMode,
        })
        this._stopMotionAfterRun()
        this._emitStatus(this.runManager.result.message)
      } else if (usingAutopilot) {
        const stall = this.stallDetector.observe({
          x: this.car.x,
          y: this.car.y,
          angle: this.car.angle,
          cellSize: this.maze.cellSize,
          autopilotEnabled: true,
          running: true,
          dtMs: dt * 1000,
        })
        if (stall.stalled && !this._hasWarnedStall) {
          this._hasWarnedStall = true
          this._emitStatus('교착 감지: 차가 같은 자리에서 반복 회전하고 있어요 — 회전 민감도와 센서 배치를 조정해 보세요.')
        }
      }
    }

    return { sensors, collided, wasRunning, justEnded }
  }
}

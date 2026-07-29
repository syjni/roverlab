import test from 'node:test'
import assert from 'node:assert/strict'

import { Car } from '../src/car/Car.js'
import { checkCarCollision } from '../src/car/collision.js'
import { computeSensors } from '../src/car/sensors.js'
import { Maze } from '../src/maze/Maze.js'
import { createPresetMaze } from '../src/maze/presetMazes.js'
import { generateDfsMaze } from '../src/maze/generateMaze.js'
import { getStartFacingAngle } from '../src/maze/startFacing.js'
import { extractDriveFunction } from '../src/worker/driveCode.js'
import { validateDriveResult } from '../src/car/driveContract.js'
import { RunManager, RUN_MODE, isCarAtGoal } from '../src/game/RunManager.js'
import { RunMetrics } from '../src/game/RunMetrics.js'
import { EXAMPLE_ALGORITHMS } from '../src/examples/exampleAlgorithms.js'
import { getCarRatioById, DEFAULT_CAR_RATIO_ID } from '../src/car/carRatioOptions.js'

/**
 * 4-5. 골든 회귀 가드 (docs/07.27_4차_기능개선안.md 10-3절).
 *
 * 목적: 곧 F1~F5(차체 크기·센서 배치·기록 스키마)를 건드린다. 전부 "기본값에서는 현행과
 * 100% 동일"이 전제인데, 지금은 그걸 기계적으로 확인할 방법이 없다. 이 파일은 그 전제를
 * 상수로 고정해두는 안전망이다 — F1~F5 작업 중 이 테스트가 깨지면, 그건 "기본값 동작이
 * 바뀌었다"는 뜻이고 원칙적으로 되돌려야 한다(의도적으로 기본값을 바꾸는 게 아니라면).
 *
 * ⚠ 중요: 이 파일은 SimulationEngine.tick()이 자동주행 시 거치는 DriveRunner(Web Worker)
 * 경로를 전혀 쓰지 않는다. 대신 scripts/drive-measurement.mjs와 같은 방식으로 drive(sensor)
 * 함수를 동기적으로 직접 호출해 Car/RunManager/RunMetrics를 수동으로 조립한다(아래
 * runToCompletion 참고 — SimulationEngine.tick()의 자동주행 분기와 같은 순서로 車량
 * 적분 → 충돌판정 → RunManager.update → RunMetrics.observe/finish를 그대로 호출한다).
 * 브라우저 실제 동작은 Worker를 거치므로 타이밍(비동기 응답 지연)이 다르지만, drive(sensor)
 * 자체의 순수 계산 결과와 물리 스텝은 동일하다. 나중에 이 테스트와 브라우저 동작이 다르게
 * 느껴진다면 먼저 이 차이를 의심할 것.
 *
 * 시드 재사용: practice(프리셋)/medium(10x10 시드 20260728)/large(14x14 시드 42)는
 * scripts/drive-measurement.mjs가 쓰는 조합과 동일하다(재현성 있는 조합을 새로 고르지 않고
 * 그대로 재사용).
 *
 * 골든값을 만드는 법(참고용 — 값이 바뀌어야 한다고 "확신"이 설 때만 다시 만든다):
 *   node --input-type=module -e "위 runToCompletion과 동일한 로직을 붙여서 실행"
 * 이 테스트가 실패한다는 것은 "골든값이 틀렸다"가 아니라 "현재 동작이 골든값 기록 시점과
 * 달라졌다"는 뜻이다 — 의도된 변경이 아니라면 프로덕션 코드를 고쳐 되돌릴 것.
 */

const { ratio: DEFAULT_CAR_LENGTH_RATIO, widthScale: DEFAULT_WIDTH_SCALE } = getCarRatioById(DEFAULT_CAR_RATIO_ID)

// ─────────────────────────────────────────────────────────────────────────
// Worker를 거치지 않는 주행 하네스. SimulationEngine.tick()의 자동주행 분기
// (car.integrate → checkCarCollision → runManager.update → metrics.observe/finish)와
// 같은 순서로 직접 호출한다. 유일한 차이는 drive(sensor) 호출이 DriveRunner(비동기,
// Worker 경유) 대신 extractDriveFunction으로 얻은 함수를 동기 호출한다는 것뿐이다.
// ─────────────────────────────────────────────────────────────────────────
function runToCompletion(maze, exampleId, { dt = 1 / 60, maxSteps = 4000 } = {}) {
  const example = EXAMPLE_ALGORITHMS.find((e) => e.id === exampleId)
  if (!example) throw new Error(`알 수 없는 예제 id: ${exampleId}`)
  const driveFn = extractDriveFunction(example.code)

  const car = new Car({
    x: (maze.start.col + 0.5) * maze.cellSize,
    y: (maze.start.row + 0.5) * maze.cellSize,
    angle: getStartFacingAngle(maze),
    width: maze.cellSize * DEFAULT_WIDTH_SCALE, // 기본 설정: widthScale 0.5
    carRatio: DEFAULT_CAR_LENGTH_RATIO, // 기본 설정: 3:2 (ratio 1.5)
  })

  // 기본 설정: SimulationEngine 생성자의 timeLimitMs 기본값(60000)과 runMode 기본값(EASY).
  const runManager = new RunManager({ timeLimitMs: 60000 })
  const metrics = new RunMetrics()

  let now = 0
  runManager.start(now)
  metrics.start({
    position: { x: car.x, y: car.y },
    angle: car.angle,
    cellSize: maze.cellSize,
    mazeSize: { rows: maze.rows, cols: maze.cols },
    runMode: RUN_MODE.EASY,
  })

  for (let step = 0; step < maxSteps; step++) {
    now += dt * 1000
    const sensors = computeSensors(maze, car)
    const raw = driveFn({
      front: sensors.front.distance,
      left: sensors.left.distance,
      right: sensors.right.distance,
      rightForward: sensors.rightForward.distance,
      rear: sensors.rear.distance,
      dt,
      cellSize: maze.cellSize,
      turnSpeed: car.turnSpeed,
    })
    const input = validateDriveResult(raw)

    const next = car.integrate(input, dt)
    const collided = checkCarCollision(maze, next.x, next.y, car.angle, car.width, car.length)
    if (collided) car.stop()
    else car.applyPosition(next)

    if (!runManager.isRunning()) break
    const reachedGoal = isCarAtGoal(maze, car)
    const justEnded = runManager.update({ now, collided, reachedGoal, mode: RUN_MODE.EASY })

    metrics.observe({
      position: { x: car.x, y: car.y },
      angle: car.angle,
      collided,
      controlMode: 'auto',
      status: 'running',
      dtMs: dt * 1000,
    })

    if (justEnded) {
      metrics.finish({ status: runManager.status, elapsedMs: runManager.elapsedMs, runMode: RUN_MODE.EASY })
      break
    }
  }

  return metrics.getSnapshot({ elapsedMs: runManager.elapsedMs })
}

// ─────────────────────────────────────────────────────────────────────────
// 1) 주행 결과 골든 — 고정 시드 미로 x 예제 알고리즘 전부(현재 EXAMPLE_ALGORITHMS 5종:
//    naive-forward/left-hand/right-hand/right-hand-p/obstacle-avoid — PRD 10-1절은 4종이라고
//    썼지만 이는 obstacle-avoid(R4) 추가 이전 집계이고, EXAMPLE_ALGORITHMS를 직접 순회하므로
//    실제 배열에 있는 예제는 전부 커버된다) x 기본 설정(carRatio 1.5, widthScale 0.5,
//    runMode EASY)으로 60초 제한까지 돌린 뒤의 최종 {elapsedMs, distanceCells, collisions,
//    turns}. 아래 값은 위 runToCompletion으로 직접 계측한 실측값이며(재실행해도 동일하게
//    재현됨을 확인함), "이래야 맞다"는 기대치가 아니라 "지금 이렇게 동작한다"는 스냅샷이다.
//
//    참고로 EASY 모드에서는 충돌이 주행을 끝내지 않으므로(벽에 붙은 채 계속 시도), 좌수법/
//    우수법류는 대부분 완주하지 못하고 60초 타임아웃으로 끝난다 — 이는 버그가 아니라 EASY
//    모드의 정의된 동작이다(RunManager.update 참고).
// ─────────────────────────────────────────────────────────────────────────

const GOLDEN_MAZES = {
  practice: () => createPresetMaze(),
  medium: () => generateDfsMaze({ rows: 10, cols: 10, cellSize: 36, seed: 20260728 }),
  large: () => generateDfsMaze({ rows: 14, cols: 14, cellSize: 28, seed: 42 }),
}

const DRIVE_GOLDEN = {
  // 2026-07-29 도착 판정을 "차체가 목표 셀에 닿음"에서 "차체 면적의 50% 이상이 목표 셀에
  // 진입"으로 조정한 뒤, 실제로 완주하는 4개 조합만 새 종료 시점으로 다시 계측했다.
  // 시간 초과 조합과 센서 골든값은 바뀌지 않았다.
  practice: {
    // 완주(finished), 1310스텝
    'naive-forward': { elapsedMs: 21833.333333333492, distanceCells: 18.866666666666667, collisions: 0, turns: 9 },
    // 60초 타임아웃(timeout), 3600스텝 — 좌수법이 이 미로에서 EASY 모드로는 완주하지 못함
    'left-hand': { elapsedMs: 60016.66666666366, distanceCells: 1.6444444444444442, collisions: 1, turns: 2 },
    // 60초 타임아웃(timeout), 3600스텝
    'right-hand': { elapsedMs: 60016.66666666366, distanceCells: 0.6622222222222216, collisions: 1, turns: 1 },
    // 60초 타임아웃(timeout), 3600스텝
    'right-hand-p': { elapsedMs: 60016.66666666366, distanceCells: 21.69259259259255, collisions: 3, turns: 90 },
    // 완주(finished), 1313스텝
    'obstacle-avoid': { elapsedMs: 21883.333333333496, distanceCells: 18.89555555555556, collisions: 0, turns: 9 },
  },
  medium: {
    // 완주(finished), 1478스텝
    'naive-forward': { elapsedMs: 24633.333333333696, distanceCells: 30.55555555555548, collisions: 0, turns: 21 },
    // 60초 타임아웃(timeout), 3600스텝
    'left-hand': { elapsedMs: 60016.66666666366, distanceCells: 64.52037037037024, collisions: 0, turns: 43 },
    // 60초 타임아웃(timeout), 3600스텝
    'right-hand': { elapsedMs: 60016.66666666366, distanceCells: 4.5814814814814815, collisions: 1, turns: 3 },
    // 60초 타임아웃(timeout), 3600스텝
    'right-hand-p': { elapsedMs: 60016.66666666366, distanceCells: 30.86666666666665, collisions: 1, turns: 77 },
    // 완주(finished), 1478스텝
    'obstacle-avoid': { elapsedMs: 24633.333333333696, distanceCells: 30.55555555555548, collisions: 0, turns: 21 },
  },
  large: {
    // 60초 타임아웃(timeout), 3600스텝
    'naive-forward': { elapsedMs: 60016.66666666366, distanceCells: 89.42857142857117, collisions: 0, turns: 57 },
    // 60초 타임아웃(timeout), 3600스텝
    'left-hand': { elapsedMs: 60016.66666666366, distanceCells: 67.30357142857132, collisions: 0, turns: 58 },
    // 60초 타임아웃(timeout), 3600스텝
    'right-hand': { elapsedMs: 60016.66666666366, distanceCells: 76.44047619047608, collisions: 0, turns: 49 },
    // 60초 타임아웃(timeout), 3600스텝
    'right-hand-p': { elapsedMs: 60016.66666666366, distanceCells: 66.54444444444435, collisions: 4, turns: 59 },
    // 60초 타임아웃(timeout), 3600스텝
    'obstacle-avoid': { elapsedMs: 60016.66666666366, distanceCells: 89.70714285714267, collisions: 0, turns: 56 },
  },
}

for (const [mazeName, buildMaze] of Object.entries(GOLDEN_MAZES)) {
  for (const example of EXAMPLE_ALGORITHMS) {
    const golden = DRIVE_GOLDEN[mazeName]?.[example.id]
    test(`골든(주행): ${mazeName} / ${example.id} — 기본 설정 최종 지표가 고정값과 동일하다`, () => {
      assert.ok(golden, `${mazeName}/${example.id}의 골든값이 없습니다 — DRIVE_GOLDEN에 추가하세요.`)
      const maze = buildMaze()
      const result = runToCompletion(maze, example.id)
      assert.equal(result.elapsedMs, golden.elapsedMs, 'elapsedMs')
      assert.equal(result.distanceCells, golden.distanceCells, 'distanceCells')
      assert.equal(result.collisions, golden.collisions, 'collisions')
      assert.equal(result.turns, golden.turns, 'turns')
    })
  }
}

// ─────────────────────────────────────────────────────────────────────────
// 2) 센서 골든 — 기본 SENSOR_DEFS 5개(front/left/right/rightForward/rear)를 고정된
//    미로·좌표·각도에서 계측한 거리값. F3(센서 장착 위치)이 SENSOR_DEFS/computeSensors
//    내부를 뜯어고치므로, "오프셋 0(기본값)일 때 지금과 완전히 동일한 거리가 나온다"는
//    PRD 5-8절 수용 기준을 여기서 기계적으로 고정한다.
//
//    위치: practice 프리셋 미로(6x6, cellSize 60, 시드 60728)의 시작 셀 중심
//    ((0.5, 0.5) * cellSize = (30, 30)px), 각도는 getStartFacingAngle이 정하는 시작 각도
//    (이 미로의 시작 셀은 동쪽이 열려 있어 0rad = East). 주행 시작 직후, 즉 한 스텝도
//    움직이기 전의 원점(raw) 센서 값이다.
// ─────────────────────────────────────────────────────────────────────────
test('골든(센서): practice 시작 위치·각도에서 5개 센서 거리값이 고정값과 동일하다', () => {
  const maze = createPresetMaze()
  const car = new Car({
    x: (maze.start.col + 0.5) * maze.cellSize,
    y: (maze.start.row + 0.5) * maze.cellSize,
    angle: getStartFacingAngle(maze),
    width: maze.cellSize * DEFAULT_WIDTH_SCALE,
    carRatio: DEFAULT_CAR_LENGTH_RATIO,
  })

  assert.equal(car.angle, 0, '전제 확인: 이 미로의 시작 각도는 0(East)이어야 골든값 조건이 성립')

  const sensors = computeSensors(maze, car)

  assert.equal(sensors.front.distance, 90, 'front')
  assert.equal(sensors.left.distance, 30, 'left')
  assert.equal(sensors.right.distance, 30, 'right')
  assert.equal(sensors.rightForward.distance, 36.62323766284368, 'rightForward')
  assert.equal(sensors.rear.distance, 30, 'rear')
})

/*
 * 4-13 착수 전 선행조건(4-5에서 이월): 위 케이스는 시작점(코너에 가까운 셀) + 각도 0 +
 * 오프셋 0뿐이다. F3이 sensors.js 내부에 "오프셋을 월드 좌표로 변환하는" 회전 공식
 * (ox = car.x + offsetX*length*cos(angle) - offsetY*width*sin(angle), ...)을 새로 넣는데,
 * 각도가 0이면 cos(0)=1/sin(0)=0이라 그 공식에 부호를 잘못 넣어도(예: -offsetY 대신 +offsetY)
 * 결과가 똑같이 나온다 - 즉 위 테스트만으로는 회전 공식의 부호 오류를 절대 잡아낼 수 없다.
 *
 * 그래서 미로 한가운데 셀 + 0이 아닌 각도(90°) 조합을 하나 더 골든으로 고정해둔다. 이 시점엔
 * 아직 오프셋 자체가 없으므로(offsetX/offsetY는 여전히 기본값 0) 이 케이스도 회전 공식의
 * 부호를 직접 검증하지는 못한다 - 그건 sensor-config.test.mjs가 "offsetX=0.5 -> 그 방향 거리가
 * length/2만큼 줄어든다"는 부호에 민감한 단위 테스트로 별도로 확인한다(F3 커밋 참고). 이
 * 골든 케이스가 지키는 것은 그와 다른 층위 - "각도 덧셈 + 레이캐스팅" 자체가 코너의 대칭적인
 * 30/30/30 특수 케이스에서만 우연히 맞고 일반적인 위치·각도에서는 깨지는 회귀를 잡는 것이다.
 *
 * 미로: 3행 4열, cellSize 50. 차량은 (row1, col2) 중앙 (125, 75), 각도 90°(남쪽 기준).
 * 90°에서 relativeAngle이 더해지면 front=남(+y)/left=동(-90°+90°=0°,+x)/right=서(90°+90°=180°,-x)/
 * rear=북(180°+90°=270°,-y)로 축이 정확히 90도 돌아간다 - 코너의 "완전 대칭"과 달리 4방향
 * 거리가 전부 다르게 뚫려 있어(75/25/125/25) 각도 덧셈이 조금만 틀려도 값이 어긋난다.
 * (실측: 위 4개 값은 손으로 뚫은 벽 배치에서 기하로 검산했고, rightForward는 computeSensors로
 * 직접 측정한 값이다.)
 */
test('골든(센서): mid-maze 위치 + 90° 비영 각도에서 5개 센서 거리값이 고정값과 동일하다 (F3 착수 전 선행조건, 4-5 이월)', () => {
  const maze = new Maze({ rows: 3, cols: 4, cellSize: 50 })
  maze.removeWallBetween(1, 2, 'S')
  maze.removeWallBetween(1, 2, 'W')
  maze.removeWallBetween(1, 1, 'W')

  const car = new Car({ x: (2 + 0.5) * 50, y: (1 + 0.5) * 50, angle: Math.PI / 2 })
  const sensors = computeSensors(maze, car)

  assert.equal(sensors.front.distance, 75, 'front(남쪽, 1칸 개방 후 외곽 경계)')
  assert.equal(sensors.left.distance, 25, 'left(동쪽, 즉시 막힘)')
  assert.equal(sensors.right.distance, 125, 'right(서쪽, 2칸 개방 후 외곽 경계)')
  assert.equal(sensors.rightForward.distance, 43.58616989052743, 'rightForward')
  assert.equal(sensors.rear.distance, 25, 'rear(북쪽, 즉시 막힘)')
})

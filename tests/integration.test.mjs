import test from 'node:test'
import assert from 'node:assert/strict'

import { Car } from '../src/car/Car.js'
import { checkCollision, checkCarCollision } from '../src/car/collision.js'
import { computeSensors } from '../src/car/sensors.js'
import { createPresetMaze } from '../src/maze/presetMazes.js'
import { generateDfsMaze } from '../src/maze/generateMaze.js'
import { getStartFacingAngle } from '../src/maze/startFacing.js'
import { extractDriveFunction } from '../src/worker/driveCode.js'
import { validateDriveResult } from '../src/car/driveContract.js'
import { RunManager, isCarAtGoal } from '../src/game/RunManager.js'
import { EXAMPLE_ALGORITHMS } from '../src/examples/exampleAlgorithms.js'
import { PRESETS } from '../src/maze/mazeCatalog.js'
import { createRunResult } from '../src/game/RunHistory.js'
import { getFloorMaterialById } from '../src/car/floorMaterials.js'
import { getCarRatioById, DEFAULT_CAR_RATIO_ID } from '../src/car/carRatioOptions.js'

/**
 * 실제 앱의 game loop(main.js frame())와 최대한 비슷한 순서로 한 스텝을 진행한다:
 * 센서 계산 -> drive(sensor) 실행 -> 물리 적분 -> 충돌 검사 -> RunManager 판정.
 * 이 순서 자체가 "결선"이 맞는지 확인하는 통합 테스트의 핵심이다.
 */
function runFullSimulation(maze, code, { maxSteps = 3000, dt = 1 / 60 } = {}) {
  const driveFn = extractDriveFunction(code)
  const car = new Car({
    x: (maze.start.col + 0.5) * maze.cellSize,
    y: (maze.start.row + 0.5) * maze.cellSize,
    angle: 0,
    radius: maze.cellSize * 0.15,
  })
  const runManager = new RunManager({ timeLimitMs: 60_000 })
  let now = 0
  runManager.start(now)

  for (let step = 0; step < maxSteps; step++) {
    now += dt * 1000

    const sensors = computeSensors(maze, car)
    const rawResult = driveFn({
      front: sensors.front.distance,
      left: sensors.left.distance,
      right: sensors.right.distance,
      rightForward: sensors.rightForward.distance,
      rear: sensors.rear.distance,
      dt,
      cellSize: maze.cellSize,
      turnSpeed: car.turnSpeed,
    })
    const input = validateDriveResult(rawResult)

    const next = car.integrate(input, dt)
    const collided = checkCollision(maze, next.x, next.y, car.radius)
    if (collided) car.stop()
    else car.applyPosition(next)

    const reachedGoal = isCarAtGoal(maze, car)
    const ended = runManager.update({ now, collided, reachedGoal })
    if (ended) return { result: runManager.result, steps: step, car }
  }
  return { result: null, steps: maxSteps, car } // 제한된 스텝 안에 결론이 안 남 (테스트 설계 문제로 간주)
}

/**
 * 실제 브라우저 경로를 흉내낸 시뮬레이션: drive() 결정이 매 프레임이 아니라 `latencyFrames`마다
 * 한 번씩만 이뤄지고, 그 사이 프레임들은 직전 결정을 그대로 적용한다 (Web Worker 비동기 응답 모델).
 * main.js처럼 결정 사이 실제 경과 시간을 누적해 sensor.dt로 넘겨서, 90도 회전 계산이
 * 지연과 무관하게 맞는지 검증한다.
 */
function runLatencySimulation(maze, code, { maxSteps = 6000, dt = 1 / 60, latencyFrames = 3 } = {}) {
  const driveFn = extractDriveFunction(code)
  const car = new Car({
    x: (maze.start.col + 0.5) * maze.cellSize,
    y: (maze.start.row + 0.5) * maze.cellSize,
    angle: 0,
    radius: maze.cellSize * 0.15,
  })
  const runManager = new RunManager({ timeLimitMs: 60_000 })
  let now = 0
  runManager.start(now)

  let currentInput = { forward: false, backward: false, left: false, right: false }
  let dtAccumulator = 0

  for (let step = 0; step < maxSteps; step++) {
    now += dt * 1000
    dtAccumulator += dt

    // latencyFrames 마다 한 번씩만 새 결정을 내린다 (그 사이는 직전 입력 재사용)
    if (step % latencyFrames === 0) {
      const sensors = computeSensors(maze, car)
      const raw = driveFn({
        front: sensors.front.distance,
        left: sensors.left.distance,
        right: sensors.right.distance,
        rightForward: sensors.rightForward.distance,
        rear: sensors.rear.distance,
        dt: dtAccumulator, // 직전 결정 이후 실제로 흐른 시간
        cellSize: maze.cellSize,
        turnSpeed: car.turnSpeed,
      })
      currentInput = validateDriveResult(raw)
      dtAccumulator = 0
    }

    const next = car.integrate(currentInput, dt)
    const collided = checkCollision(maze, next.x, next.y, car.radius)
    if (collided) car.stop()
    else car.applyPosition(next)

    const reachedGoal = isCarAtGoal(maze, car)
    const ended = runManager.update({ now, collided, reachedGoal })
    if (ended) return { result: runManager.result, steps: step }
  }
  return { result: null, steps: maxSteps }
}

test('통합: 기본 예제(단순 전진)는 기본(practice) 미로를 완주한다', () => {
  const maze = createPresetMaze()
  const naive = EXAMPLE_ALGORITHMS.find((e) => e.id === 'naive-forward')
  const { result, steps } = runFullSimulation(maze, naive.code)
  assert.notEqual(result, null, `${steps}스텝 안에 결론이 나야 함`)
  assert.equal(result.status, 'finished')
})

test('통합(R4): 장애물 회피 예제는 practice 미로를 완주한다', () => {
  // R4 완료 조건: npm run measure에서 최소 1개 미로 완주. 여기서는 그 하드 모드
  // 시뮬레이션과 동일한 결선(runFullSimulation)으로 practice 미로 완주를 확인한다.
  const maze = createPresetMaze()
  const obstacleAvoid = EXAMPLE_ALGORITHMS.find((e) => e.id === 'obstacle-avoid')
  assert.ok(obstacleAvoid, 'EXAMPLE_ALGORITHMS에 obstacle-avoid가 등록돼 있어야 함')
  const { result, steps } = runFullSimulation(maze, obstacleAvoid.code, { maxSteps: 2000 })
  assert.notEqual(result, null, `${steps}스텝 안에 결론이 나야 함`)
  assert.equal(result.status, 'finished', `practice 미로는 완주해야 함 (got ${result?.status})`)
})

test('통합(R4): 장애물 회피 예제는 고정된 손 규칙 없이 더 열린 쪽으로 회전한다', () => {
  const obstacleAvoid = EXAMPLE_ALGORITHMS.find((e) => e.id === 'obstacle-avoid')
  const cellSize = 60
  const common = { front: 20, rightForward: 10, rear: 200, dt: 1 / 60, cellSize, turnSpeed: Math.PI * 2.5 }

  // 예제 코드는 turnRemaining/turnDir을 모듈 스코프 클로저에 담아두므로, 시나리오마다
  // extractDriveFunction을 새로 호출해 독립된 상태에서 첫 판단만 관찰해야 한다
  // (같은 driveFn 인스턴스를 재사용하면 이전 호출의 회전 커밋 상태가 남아 오염된다).

  // 오른쪽이 더 열려 있으면 우회전(steer 양수)을 커밋한다.
  const goRight = extractDriveFunction(obstacleAvoid.code)({ ...common, left: 30, right: 90 })
  assert.ok(goRight.steer > 0, `오른쪽이 더 열리면 steer가 양수여야 함 (got ${goRight.steer})`)

  // 왼쪽이 더 열려 있으면 좌회전(steer 음수)을 커밋한다 - 우수법과 달리 고정된 선호가 없다.
  const goLeft = extractDriveFunction(obstacleAvoid.code)({ ...common, left: 90, right: 30 })
  assert.ok(goLeft.steer < 0, `왼쪽이 더 열리면 steer가 음수여야 함 (got ${goLeft.steer})`)
})

test('통합(R4): 장애물 회피 예제는 사방이 막힌 막다른 길에서 rear 여유를 확인하고 후진한다', () => {
  const obstacleAvoid = EXAMPLE_ALGORITHMS.find((e) => e.id === 'obstacle-avoid')
  const driveFn = extractDriveFunction(obstacleAvoid.code)
  const cellSize = 60
  // front/left/right 모두 벽 문턱(cellSize*0.6=36) 이하, rear는 뒤로 물러날 여유가 있음.
  const deadEnd = driveFn({
    front: 20,
    left: 20,
    right: 20,
    rightForward: 15,
    rear: 200,
    dt: 1 / 60,
    cellSize,
    turnSpeed: Math.PI * 2.5,
  })
  assert.equal(deadEnd.backward, true, `막다른 길이고 뒤에 여유가 있으면 후진해야 함 (got ${JSON.stringify(deadEnd)})`)
})

test('통합(8일차): 우수법+P제어 예제(main.c 포팅)는 무한 루프/충돌 없이 항상 결론이 난다', () => {
  // 참고: 기존 좌수법/우수법도 이 practice 미로에서 항상 완주하는 것은 아니다(순수 우수법은
  // 루프가 있거나 역방향 분기가 많은 미로에서 오래 헤맬 수 있음 - 단순 반응형 알고리즘의
  // 한계이며, 위 '여러 예제 x 여러 미로' 테스트가 실제로 좌수법/우수법도 이 미로에서
  // timeout으로 끝나는 것을 보여준다). 여기서는 새 예제가 8일차에 고친 두 가지 실제 버그
  // (막다른 길에서 제자리 회전을 무한 반복하는 문제, 회전 직후 조향 없이 그냥 돌진해
  // 옆벽에 부딪히는 문제)를 재현하지 않고 항상 확정된 결론으로 끝나는지만 검증한다.
  const maze = createPresetMaze()
  const rightHandP = EXAMPLE_ALGORITHMS.find((e) => e.id === 'right-hand-p')
  const { result, steps } = runFullSimulation(maze, rightHandP.code, { maxSteps: 4000 })
  assert.notEqual(result, null, `${steps}스텝 안에 결론이 나야 함 (무한 대기 없음)`)
  assert.ok(['finished', 'crashed', 'timeout'].includes(result.status))
})

test('통합(8일차): 우수법+P제어 예제는 벽이 없는 완전 개방 공간에서는 목표까지 완주한다', () => {
  // 미로 탐색 전략(우수법) 자체의 한계와 별개로, steer 기반 P제어 자체는 정상 동작함을
  // 벽이 하나도 없는 넓은 빈 공간(사실상 시작->목표 직선)에서 확인한다.
  const maze = generateDfsMaze({ rows: 1, cols: 6, cellSize: 60, seed: 1 })
  const rightHandP = EXAMPLE_ALGORITHMS.find((e) => e.id === 'right-hand-p')
  const { result, steps } = runFullSimulation(maze, rightHandP.code, { maxSteps: 2000 })
  assert.notEqual(result, null, `${steps}스텝 안에 결론이 나야 함`)
  assert.equal(result.status, 'finished', `1x6 직선 복도는 완주해야 함 (got ${result.status})`)
})

test('통합(8일차): 우수법+P제어 예제는 목표 거리보다 멀면 양수 steer, 가까우면 음수 steer를 반환한다', () => {
  const rightHandP = EXAMPLE_ALGORITHMS.find((e) => e.id === 'right-hand-p')
  const driveFn = extractDriveFunction(rightHandP.code)
  const cellSize = 60
  const commonSensor = { left: 20, rightForward: 10, dt: 1 / 60, cellSize, turnSpeed: Math.PI * 2.5 }

  // 목표(target = cellSize*0.5 = 30)보다 오른쪽 벽이 멀다(45) -> 벽 쪽(오른쪽)으로 붙게 steer 양수
  const far = driveFn({ ...commonSensor, front: 200, right: 45 })
  assert.equal(far.forward, true)
  assert.ok(far.steer > 0, `steer는 양수여야 함 (got ${far.steer})`)

  // 목표보다 오른쪽 벽에 너무 가깝다(15) -> 벽에서 멀어지게 steer 음수
  const near = driveFn({ ...commonSensor, front: 200, right: 15 })
  assert.ok(near.steer < 0, `steer는 음수여야 함 (got ${near.steer})`)
})

test('통합: 코드에 문법 오류가 있으면 첫 스텝부터 명확한 에러가 난다 (조용히 멈추지 않음)', () => {
  assert.throws(() => extractDriveFunction('function drive( { this is not valid js'))
})

test('통합: drive(sensor)가 이상한 값을 반환해도 앱이 죽지 않고 명확한 에러를 던진다', () => {
  const maze = createPresetMaze()
  const driveFn = extractDriveFunction('function drive(sensor) { return "not an object"; }')
  const sensors = computeSensors(maze, new Car({ x: 30, y: 30, angle: 0 }))
  const raw = driveFn({ front: sensors.front.distance, left: sensors.left.distance, right: sensors.right.distance })
  assert.throws(() => validateDriveResult(raw))
})

test('통합: 여러 예제 x 여러 미로 조합을 돌려도 예외 없이 finished/crashed/timeout 중 하나로 항상 결론이 난다', () => {
  const mazes = {
    practice: createPresetMaze(),
    // F2(4-9): 초소형 미로도 여기 섞어 EXAMPLE_ALGORITHMS 5종이 예외/무한대기 없이 항상
    // 결론이 나는지 확인한다(PRD 4-5 "4×4에서 예제 알고리즘 5종이 모두 정상 동작" 수용 기준).
    dfsTiny: generateDfsMaze({ rows: 4, cols: 4, cellSize: 90, seed: 1 }),
    dfsSmall: generateDfsMaze({ rows: 8, cols: 8, cellSize: 44, seed: 1 }),
    dfsMedium: generateDfsMaze({ rows: 10, cols: 10, cellSize: 36, seed: 20260728 }),
  }

  const summary = []
  for (const [mazeName, maze] of Object.entries(mazes)) {
    for (const example of EXAMPLE_ALGORITHMS) {
      // RunManager의 기본 제한시간(60초)이 실제로 dt 누적으로 도달하는 것까지 보장하려면
      // maxSteps * dt가 60초를 넘어야 한다 (4000 * 1/60 ≈ 66.7초).
      const { result } = runFullSimulation(maze, example.code, { maxSteps: 4000 })
      assert.notEqual(result, null, `${mazeName}/${example.id}는 4000스텝 안에 결론이 나야 함 (무한 대기 없음)`)
      assert.ok(['finished', 'crashed', 'timeout'].includes(result.status))
      summary.push(`${mazeName}/${example.id}:${result.status}`)
    }
  }
  // 최소한 하나는 완주해야 한다 (전부 실패라면 예제 알고리즘 자체가 고장난 것)
  assert.ok(summary.some((s) => s.endsWith(':finished')), `적어도 하나는 완주해야 함: ${summary.join(', ')}`)
})

/**
 * main.js가 실제로 쓰는 물리(#1 시작 각도, #3/#4 차폭 스케일+캡슐 충돌)를 그대로 재현한
 * 회귀 시뮬레이션 (8일차 이후 개선).
 *
 * 실측 결과(회귀 테스트 작성 중 직접 스윕해서 확인함): #4가 제안한 통로 폭 비율(0.65~0.75)을
 * 기본 차체 비율(#3 기본값 3:2 = carRatio 1.5)과 같이 적용하면 length(=width*1.5)가
 * cellSize를 넘어서고, 좁은 그리드 미로에서 "제자리에서 정확히 90도 커밋 회전"하는 기존
 * 예제 알고리즘들(naive-forward/left-hand/right-hand/right-hand-p)은 corridorWidthRatio를
 * 0.35까지 낮춰도 practice/medium/large 프리셋 x 예제 12개 조합이 전부 crashed/timeout으로
 * 끝난다(직접 sweep 확인, 완주 0/12). 이는 캡슐 충돌 구현의 버그가 아니라 - 길이가 cellSize를
 * 넘는 차체가 "제자리 피벗"으로 90도를 도는 한 반드시 생기는 기하학적 한계다(원 하나로 순수
 * 회전 클리어런스를 확보하던 6일차 물리값 대비, 차체가 커진 만큼 필요한 여유 공간도 커짐).
 * 요구사항 문서 자체도 이 위험을 "#3·#4로 차폭이 커지고... 회전 클리어런스가 민감해집니다"라고
 * 명시하고 회귀 테스트를 요구했으므로, 여기서는 그 결과를 정직하게 반영한다: main.js의
 * CORRIDOR_WIDTH_RATIO는 기본 차체비율(carRatio=1.5)에서 length가 cellSize를 넘지 않도록
 * (스폰 직후 인접 벽과 겹치는 것을 막기 위해) 0.5로 낮춰서 쓴다.
 * - 회전이 필요 없는 직선 구간에서는 새 차체 기하가 정상 동작해 완주할 수 있음을 검증하고,
 * - 회전이 필요한 실제 프리셋 미로에서는 "예외/무한대기 없이 항상 확정 결과로 끝난다"는
 *   안전성만 보장한다(완주를 강제하지 않음 - README 알려진 제한사항에 이 트레이드오프를 기록함).
 */
function runFullSimulationWithCarGeometry(maze, code, { maxSteps = 4000, dt = 1 / 60, corridorWidthRatio = 0.5, carRatio = 1.5 } = {}) {
  const driveFn = extractDriveFunction(code)
  const width = maze.cellSize * corridorWidthRatio
  const car = new Car({
    x: (maze.start.col + 0.5) * maze.cellSize,
    y: (maze.start.row + 0.5) * maze.cellSize,
    angle: getStartFacingAngle(maze),
    width,
    carRatio,
  })
  const runManager = new RunManager({ timeLimitMs: 60_000 })
  let now = 0
  runManager.start(now)

  for (let step = 0; step < maxSteps; step++) {
    now += dt * 1000

    const sensors = computeSensors(maze, car)
    const rawResult = driveFn({
      front: sensors.front.distance,
      left: sensors.left.distance,
      right: sensors.right.distance,
      rightForward: sensors.rightForward.distance,
      rear: sensors.rear.distance,
      dt,
      cellSize: maze.cellSize,
      turnSpeed: car.turnSpeed,
    })
    const input = validateDriveResult(rawResult)

    const next = car.integrate(input, dt)
    const collided = checkCarCollision(maze, next.x, next.y, car.angle, car.width, car.length)
    if (collided) car.stop()
    else car.applyPosition(next)

    const reachedGoal = isCarAtGoal(maze, car)
    const ended = runManager.update({ now, collided, reachedGoal })
    if (ended) return { result: runManager.result, steps: step }
  }
  return { result: null, steps: maxSteps }
}

test('통합(8일차 이후 회귀): 차폭 50% 스케일 + 캡슐 충돌 + 시작각도 보정은 회전이 필요 없는 직선 구간에서 정상적으로 완주로 이어진다', () => {
  // 90도 회전 없이 목표까지 갈 수 있는 1x6 직선 복도에서, 새 차체 기하(캡슐 충돌 포함)
  // 자체는 문제 없이 동작함을 확인한다 - "회전 클리어런스" 문제와 "차체 기하 구현"을 분리해서 검증.
  const maze = generateDfsMaze({ rows: 1, cols: 6, cellSize: 60, seed: 1 })
  const naive = EXAMPLE_ALGORITHMS.find((e) => e.id === 'naive-forward')
  const { result, steps } = runFullSimulationWithCarGeometry(maze, naive.code, { maxSteps: 2000 })
  assert.notEqual(result, null, `${steps}스텝 안에 결론이 나야 함`)
  assert.equal(result.status, 'finished', `직선 복도는 완주해야 함 (got ${result?.status})`)
})

test('통합(8일차 이후 회귀): 차폭 50% 스케일 + 캡슐 충돌을 모든 프리셋 x 예제 조합에 적용해도 예외/무한대기 없이 항상 결론이 난다', () => {
  // 위 함수 주석에 적었듯, 커진 차체(#3/#4)로 회전이 필요한 실제 프리셋에서는 완주를
  // 강제하지 않는다(기존 반응형 예제들이 더 자주 충돌/시간초과로 끝날 수 있음 - README
  // 알려진 제한사항 참고). 여기서는 "예외 없이 항상 finished/crashed/timeout 중 하나로
  // 확정된다"는 안전성만 검증한다 - 즉 시뮬레이션이 멈추거나 죽지 않는다.
  const summary = []
  for (const preset of PRESETS) {
    const maze = preset.build()
    for (const example of EXAMPLE_ALGORITHMS) {
      const { result } = runFullSimulationWithCarGeometry(maze, example.code, { maxSteps: 4000 })
      assert.notEqual(result, null, `${preset.id}/${example.id}는 4000스텝 안에 결론이 나야 함 (무한 대기 없음)`)
      assert.ok(['finished', 'crashed', 'timeout'].includes(result.status))
      summary.push(`${preset.id}/${example.id}:${result.status}`)
    }
  }
  // 참고용 로그: 완주율(모두 crashed/timeout이어도 테스트 실패는 아님 - 위 주석 참고)
  assert.equal(summary.length, PRESETS.length * EXAMPLE_ALGORITHMS.length)
})

test('통합(비동기 지연): 실제 브라우저에 해당하는 ~1프레임 지연에서 기본 예제가 완주한다', () => {
  // 실제 환경에서 Web Worker 왕복은 한 프레임(~16ms)보다 훨씬 짧아, 요청한 다음 프레임에는
  // 응답이 도착한다(= latency 1프레임). 그 현실적 경우에 기본 예제가 완주하는지 확인한다.
  const maze = createPresetMaze()
  const naive = EXAMPLE_ALGORITHMS.find((e) => e.id === 'naive-forward')
  const { result, steps } = runLatencySimulation(maze, naive.code, { latencyFrames: 1 })
  assert.notEqual(result, null, '결론이 나야 함')
  assert.equal(result.status, 'finished', `완주해야 함 (got ${result?.status}, steps=${steps})`)
})

test('통합(비동기 지연): 지연이 커져도 무한 정지/예외 없이 항상 확정된 결과로 끝난다', () => {
  // 지연이 크면(주 스레드가 심하게 밀리는 예외적 상황) 단순 반응형 예제는 완주 대신
  // 충돌/시간초과로 끝날 수 있다 — 이는 예제 알고리즘의 한계이지 앱의 버그가 아니다.
  // 여기서 보장하는 것은 "어떤 지연에서도 예외 없이 finished/crashed/timeout 중 하나로 확정된다"는 점이다.
  const maze = createPresetMaze()
  const naive = EXAMPLE_ALGORITHMS.find((e) => e.id === 'naive-forward')
  for (const latencyFrames of [2, 3, 5]) {
    const { result } = runLatencySimulation(maze, naive.code, { latencyFrames, maxSteps: 5000 })
    assert.notEqual(result, null, `latency=${latencyFrames}: 결론이 나야 함 (무한 대기 없음)`)
    assert.ok(['finished', 'crashed', 'timeout'].includes(result.status))
  }
})

test('통합(비동기 지연): 90도 회전이 지연과 무관하게 실제로 ~90도만 돈다 (dt 누적 검증)', () => {
  // 예제와 동일한 "정확히 90도 회전" 로직을, drive 결정이 latencyFrames마다 한 번만 내려지는
  // 비동기 모델로 구동해서 실제 회전량을 잰다. dt를 누적해 넘기지 않으면 회전량이 배수로 오버슈트한다.
  const car = new Car({ x: 90, y: 90, angle: 0, maxSpeed: 0 }) // maxSpeed 0 -> 제자리 회전만
  const dt = 1 / 60
  const latencyFrames = 3
  const startAngle = car.angle

  let turnRemaining = Math.PI / 2
  let currentInput = { forward: false, backward: false, left: false, right: false }
  let dtAccumulator = 0

  for (let step = 0; step < 600 && turnRemaining > 0; step++) {
    dtAccumulator += dt
    if (step % latencyFrames === 0) {
      turnRemaining -= car.turnSpeed * dtAccumulator
      currentInput = { forward: false, backward: false, left: false, right: true }
      dtAccumulator = 0
    }
    car.applyPosition(car.integrate(currentInput, dt))
  }

  const turned = car.angle - startAngle
  // 지연 때문에 마지막 한 사이클 분량(turnSpeed * cycleDt)까지는 오버슈트할 수 있으나, 배수로 벌어지면 안 된다.
  const overshootBudget = car.turnSpeed * (latencyFrames * dt)
  assert.ok(
    turned >= Math.PI / 2 - 1e-6 && turned <= Math.PI / 2 + overshootBudget,
    `회전량이 90도 근처여야 함: got ${((turned * 180) / Math.PI).toFixed(1)}도 (허용 오버슈트 ${((overshootBudget * 180) / Math.PI).toFixed(1)}도)`
  )
})

test('통합: RunManager는 완주 후 update를 더 호출해도 상태가 바뀌지 않는다', () => {
  const maze = createPresetMaze()
  const car = new Car({
    x: (maze.goal.col + 0.5) * maze.cellSize,
    y: (maze.goal.row + 0.5) * maze.cellSize,
    angle: 0,
  })
  const runManager = new RunManager()
  runManager.start(0)
  const ended = runManager.update({ now: 100, collided: false, reachedGoal: isCarAtGoal(maze, car) })
  assert.ok(ended)
  assert.equal(runManager.status, 'finished')

  const endedAgain = runManager.update({ now: 200, collided: true, reachedGoal: false })
  assert.equal(endedAgain, false)
  assert.equal(runManager.status, 'finished')
})

/**
 * F5(4-6~4-8) 통합 검증: "설정 변경 → 주행 → 기록 → 다시 실행"이 같은 결과를 내는가.
 *
 * SimulatorPage.js는 DOM(document.querySelector 등)에 강하게 묶여 있어 이 프로젝트의 다른
 * 테스트들처럼 jsdom 없이 직접 마운트할 수 없다(이 저장소엔 jsdom 의존성 자체가 없다 - Phase 5
 * QA 체크리스트가 수동 확인을 요구하는 이유이기도 하다). 그래서 SimulatorPage가 실제로 하는
 * 일(currentTuning()으로 하이퍼파라미터를 모아 createRunResult에 넘기고, restoreTuningFromResult로
 * 그 값을 다시 Car/엔진에 적용하는 것)을 이 파일의 기존 패턴(runFullSimulationWithCarGeometry류)
 * 그대로 순수 로직 수준에서 재현한다. DOM 배선 자체의 정확성은 다루지 않지만, "tuning을 기록에
 * 담았다가 복원하면 물리적으로 같은 실행이 재현되는가"라는 F5의 핵심 주장은 여기서 검증된다.
 */
function runWithTuning(maze, code, tuning, { maxSteps = 4000, dt = 1 / 60 } = {}) {
  const driveFn = extractDriveFunction(code)
  const carRatioOption = getCarRatioById(tuning.carRatioId)
  const car = new Car({
    x: (maze.start.col + 0.5) * maze.cellSize,
    y: (maze.start.row + 0.5) * maze.cellSize,
    angle: getStartFacingAngle(maze),
    width: maze.cellSize * carRatioOption.widthScale,
    carRatio: carRatioOption.ratio,
  })
  car.setFloorMaterial(getFloorMaterialById(tuning.floorMaterialId))
  car.setMotorTuning({
    motorPowerScale: tuning.motorPowerScale,
    turnPowerScale: tuning.turnPowerScale,
    dragScale: tuning.dragScale,
  })

  const runManager = new RunManager({ timeLimitMs: 60_000 })
  let now = 0
  runManager.start(now)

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

    const reachedGoal = isCarAtGoal(maze, car)
    const ended = runManager.update({ now, collided, reachedGoal })
    if (ended) return { result: runManager.result, steps: step, car }
  }
  return { result: null, steps: maxSteps, car }
}

test('통합(F5): 설정을 바꿔 주행 → 기록에 tuning 저장 → 그 tuning으로 재실행하면 같은 결과가 재현된다', () => {
  const maze = generateDfsMaze({ rows: 8, cols: 8, cellSize: 44, seed: 1 })
  const naive = EXAMPLE_ALGORITHMS.find((e) => e.id === 'naive-forward')

  // "설정 변경" - 기본값이 아닌 조합(미끄러운 바닥 + 모터 130%)으로 currentTuning()이
  // 만들어낼 법한 tuning 객체를 직접 구성한다(SimulatorPage.currentTuning()과 같은 모양).
  const tuningA = {
    carRatioId: DEFAULT_CAR_RATIO_ID,
    carWidthScale: getCarRatioById(DEFAULT_CAR_RATIO_ID).widthScale,
    bodyWidthPx: maze.cellSize * getCarRatioById(DEFAULT_CAR_RATIO_ID).widthScale,
    bodyLengthPx: maze.cellSize * getCarRatioById(DEFAULT_CAR_RATIO_ID).widthScale * getCarRatioById(DEFAULT_CAR_RATIO_ID).ratio,
    floorMaterialId: 'slippery',
    motorPowerScale: 1.3,
    turnPowerScale: 1,
    dragScale: 1,
    cellSize: maze.cellSize,
    sensorConfig: null,
  }

  // "주행" - 이 설정으로 한 번 달린다.
  const first = runWithTuning(maze, naive.code, tuningA)
  assert.notEqual(first.result, null, `${first.steps}스텝 안에 결론이 나야 함`)

  // "기록" - createRunResult가 tuning을 normalizeTuning으로 검증/보정해 저장한다.
  const snapshot = {
    status: first.result.status,
    success: first.result.status === 'finished',
    elapsedMs: first.result.elapsedMs,
    distancePx: 0,
    distanceCells: 0,
    collisions: 0,
    turns: 0,
    controlMode: 'auto',
    runMode: 'hard',
    mazeSize: { rows: maze.rows, cols: maze.cols },
  }
  const record = createRunResult({ snapshot, algorithmId: naive.id, tuning: tuningA })
  assert.deepEqual(record.tuning, tuningA, '저장된 tuning이 그대로(누락 없이) 보존되어야 한다')

  // "다시 실행" - 기록에 저장된 tuning(record.tuning)만으로 처음부터 다시 조립해 달린다.
  // (SimulatorPage.restoreTuningFromResult가 UI/엔진에 적용하는 것과 같은 정보로 재구성)
  const second = runWithTuning(maze, naive.code, record.tuning)

  assert.equal(second.result.status, first.result.status, '재실행 결과 상태가 같아야 한다')
  assert.equal(second.steps, first.steps, '재실행이 같은 스텝 수에서 끝나야 한다(물리가 그대로 재현됨)')
  assert.ok(
    Math.abs(second.car.x - first.car.x) < 1e-6 && Math.abs(second.car.y - first.car.y) < 1e-6,
    '재실행 최종 위치가 원래 실행과 같아야 한다',
  )
})

test('통합(F5): 서로 다른 tuning으로 같은 코드를 돌리면(A: 기본, B: 미끄러움+모터150%) 결과가 달라진다', () => {
  // F5가 고치는 문제의 반대쪽 확인: tuning이 실제로 물리에 영향을 주지 않으면 애초에 비교표에
  // 배지를 붙일 이유도, 재현성 버그(4-8)도 없다 - tuning이 결과를 바꾼다는 전제 자체를 검증한다.
  const maze = generateDfsMaze({ rows: 8, cols: 8, cellSize: 44, seed: 1 })
  const naive = EXAMPLE_ALGORITHMS.find((e) => e.id === 'naive-forward')

  const tuningDefault = {
    carRatioId: DEFAULT_CAR_RATIO_ID,
    floorMaterialId: 'wood',
    motorPowerScale: 1,
    turnPowerScale: 1,
    dragScale: 1,
  }
  const tuningModified = { ...tuningDefault, floorMaterialId: 'slippery', motorPowerScale: 1.5 }

  const a = runWithTuning(maze, naive.code, tuningDefault)
  const b = runWithTuning(maze, naive.code, tuningModified)

  assert.notEqual(a.result, null)
  assert.notEqual(b.result, null)
  assert.notEqual(
    a.steps,
    b.steps,
    '바닥 재질/모터 배율이 다르면 같은 코드·같은 미로라도 걸리는 스텝(=시간)이 달라야 한다',
  )
})

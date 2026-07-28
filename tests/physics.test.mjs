import test from 'node:test'
import assert from 'node:assert/strict'

import { Car } from '../src/car/Car.js'
import { checkCollision, checkCarCollision } from '../src/car/collision.js'
import { computeSensors } from '../src/car/sensors.js'
import { Maze } from '../src/maze/Maze.js'
import { createPresetMaze } from '../src/maze/presetMazes.js'
import { toManualInput } from '../src/car/manualControl.js'
import { FLOOR_MATERIALS, getFloorMaterialById } from '../src/car/floorMaterials.js'
import { CAR_RATIO_OPTIONS, getCarRatioById, MIN_BODY_WIDTH_RATIO, resolveMaxWidthScale } from '../src/car/carRatioOptions.js'
import { generateDfsMaze, braidMaze, createSeededRandom } from '../src/maze/generateMaze.js'
import { getRandomSizeById, RANDOM_SIZE_OPTIONS, generateRandomMaze } from '../src/maze/mazeCatalog.js'
import { getStartFacingAngle } from '../src/maze/startFacing.js'

test('Car: 전진 입력 시 가속하다 maxSpeed에서 clamp 된다', () => {
  const car = new Car({ x: 0, y: 0, maxSpeed: 220, acceleration: 400 })
  const input = { forward: true, backward: false, left: false, right: false }
  for (let i = 0; i < 200; i++) {
    car.applyPosition(car.integrate(input, 1 / 60))
  }
  assert.equal(car.speed, 220)
  assert.ok(car.x > 0)
})

test('Car: 입력이 없으면 마찰로 속도가 0에 수렴한다', () => {
  const car = new Car({ x: 0, y: 0 })
  car.speed = 100
  const noInput = { forward: false, backward: false, left: false, right: false }
  for (let i = 0; i < 60; i++) {
    car.applyPosition(car.integrate(noInput, 1 / 60))
  }
  assert.equal(car.speed, 0)
})

test('Car: left/right 입력은 각도를 반대 방향으로 바꾼다', () => {
  const left = new Car({ x: 0, y: 0 })
  left.integrate({ forward: false, backward: false, left: true, right: false }, 0.1)
  const right = new Car({ x: 0, y: 0 })
  right.integrate({ forward: false, backward: false, left: false, right: true }, 0.1)
  assert.ok(left.angle < 0)
  assert.ok(right.angle > 0)
})

test('Car(8일차): steer가 0이 아니면 그 값에 비례해 회전하고, boolean left/right는 무시된다', () => {
  const car = new Car({ x: 0, y: 0, turnSpeed: 2 })
  // steer 0.5, turnSpeed 2, dt 0.1 -> angle += 2*0.5*0.1 = 0.1. left:true는 무시되어야 한다.
  car.integrate({ forward: false, backward: false, left: true, right: false, steer: 0.5 }, 0.1)
  assert.ok(Math.abs(car.angle - 0.1) < 1e-9)
})

test('Car(8일차): steer가 0(또는 없음)이면 기존 boolean 회전으로 폴백한다', () => {
  const withZeroSteer = new Car({ x: 0, y: 0, turnSpeed: 2 })
  withZeroSteer.integrate({ forward: false, backward: false, left: false, right: true, steer: 0 }, 0.1)
  const withoutSteer = new Car({ x: 0, y: 0, turnSpeed: 2 })
  withoutSteer.integrate({ forward: false, backward: false, left: false, right: true }, 0.1)
  assert.equal(withZeroSteer.angle, withoutSteer.angle)
  assert.ok(withZeroSteer.angle > 0)
})

test('Car(8일차 개선 #2): leftWheel=-1, rightWheel=1은 속도 0인 순수 피벗 회전을 만든다', () => {
  const car = new Car({ x: 0, y: 0, maxSpeed: 60, turnSpeed: Math.PI * 2.5 })
  const before = car.angle
  car.integrate({ leftWheel: -1, rightWheel: 1 }, 0.1)
  assert.equal(car.speed, 0, 'vL=-vR이면 선속도는 0이어야 함')
  assert.ok(car.angle > before, '오른쪽 바퀴가 더 빠르므로 시계방향(양의 각도)으로 돌아야 함')
})

test('Car(8일차 개선 #2): 완전 반대 방향 피벗의 각속도는 turnSpeed와 일치한다 (자동주행 90도 계산과 정합)', () => {
  const car = new Car({ x: 0, y: 0, maxSpeed: 60, turnSpeed: Math.PI * 2.5 })
  const dt = 0.05
  car.integrate({ leftWheel: -1, rightWheel: 1 }, dt)
  assert.ok(Math.abs(car.angle - car.turnSpeed * dt) < 1e-9)
})

test('Car(8일차 개선 #2): leftWheel === rightWheel이면 회전 없이 그 속도로 직진한다', () => {
  const car = new Car({ x: 0, y: 0, maxSpeed: 60 })
  const before = car.angle
  car.integrate({ leftWheel: 1, rightWheel: 1 }, 0.1)
  assert.equal(car.angle, before)
  assert.equal(car.speed, 60)
})

test('Car(8일차 개선 #2): leftWheel/rightWheel이 없으면 기존 forward/steer 경로로 폴백한다', () => {
  const car = new Car({ x: 0, y: 0, maxSpeed: 60, acceleration: 400 })
  car.integrate({ forward: true }, 1 / 60)
  assert.ok(car.speed > 0)
})

test('toManualInput(8일차 개선 #7): turnSpeed와 무관하게 실제 회전각속도는 항상 manualTurnSpeed다', () => {
  const manualTurnSpeed = Math.PI * 1.2
  for (const turnSpeed of [Math.PI * 2.5, Math.PI * 4, Math.PI]) {
    const input = toManualInput({ right: true }, turnSpeed, manualTurnSpeed)
    // Car.integrate가 실제로 적용하는 각속도는 turnSpeed * input.steer
    assert.ok(Math.abs(turnSpeed * input.steer - manualTurnSpeed) < 1e-9, `turnSpeed=${turnSpeed}`)
  }
})

test('toManualInput(8일차 개선 #7): 왼쪽 입력은 음수 steer, 아무 입력도 없으면 steer 0이다', () => {
  const turnSpeed = Math.PI * 2.5
  assert.ok(toManualInput({ left: true }, turnSpeed).steer < 0)
  assert.equal(toManualInput({}, turnSpeed).steer, 0)
})

test('toManualInput(8일차 개선 #7): Car.integrate에 적용해도 실제 90도 회전은 manualTurnSpeed 기준으로 걸린다', () => {
  const manualTurnSpeed = Math.PI * 1.2
  const car = new Car({ x: 0, y: 0, turnSpeed: Math.PI * 2.5, maxSpeed: 0 })
  const dt = 1 / 60
  let turned = 0
  let steps = 0
  while (turned < Math.PI / 2 && steps < 10000) {
    const input = toManualInput({ right: true }, car.turnSpeed, manualTurnSpeed)
    car.applyPosition(car.integrate(input, dt))
    turned = car.angle
    steps++
  }
  const expectedSteps = Math.PI / 2 / (manualTurnSpeed * dt)
  assert.ok(Math.abs(steps - expectedSteps) <= 1, `steps=${steps}, expected~${expectedSteps}`)
})

test('collision: 완전히 막힌 3x3 미로의 중앙 셀 중심은 충돌이 아니다', () => {
  const maze = new Maze({ rows: 3, cols: 3, cellSize: 60 })
  assert.equal(checkCollision(maze, 90, 90, 18), false)
})

test('collision: 미로 바깥은 항상 충돌이다', () => {
  const maze = new Maze({ rows: 3, cols: 3, cellSize: 60 })
  assert.equal(checkCollision(maze, -5, -5, 18), true)
})

test('collision: 벽 선 위의 좌표는 충돌이다', () => {
  const maze = createPresetMaze()
  const cs = maze.cellSize
  // 미로 최상단 경계(N)는 항상 벽으로 남아있다
  assert.equal(checkCollision(maze, 0.5 * cs, 0, cs * 0.3), true)
})

test('Car(8일차 개선 #3): setWidth/setCarRatio로 차체 기하가 다시 계산된다', () => {
  const car = new Car({ x: 0, y: 0, radius: 12 })
  car.setWidth(40)
  assert.equal(car.width, 40)
  assert.equal(car.radius, 20)
  assert.ok(Math.abs(car.length - 40 * car.carRatio) < 1e-9)

  car.setCarRatio(2)
  assert.equal(car.carRatio, 2)
  assert.equal(car.length, 80)
})

test('carRatioOptions(8일차 개선 #3): 기본값 3:2는 ratio 1.5이고, 모르는 id는 기본값으로 폴백한다', () => {
  const def = getCarRatioById('3:2')
  assert.equal(def.ratio, 1.5)
  assert.equal(getCarRatioById('no-such-id').id, '3:2')
  assert.equal(CAR_RATIO_OPTIONS.length, 4)
})

test('Car(8일차 개선 #5): 바닥 재질 배율이 유효 물리값(acceleration/maxSpeed/turnSpeed/friction)에 반영된다', () => {
  const base = { maxSpeed: 60, acceleration: 240, friction: 1000, turnSpeed: Math.PI * 2.5 }
  const car = new Car({ x: 0, y: 0, ...base })
  const slippery = getFloorMaterialById('slippery')
  car.setFloorMaterial(slippery)

  assert.ok(Math.abs(car.acceleration - base.acceleration * slippery.traction) < 1e-9)
  assert.ok(Math.abs(car.maxSpeed - base.maxSpeed * slippery.maxSpeedScale) < 1e-9)
  assert.ok(Math.abs(car.turnSpeed - base.turnSpeed * slippery.turnEfficiency) < 1e-9)
  assert.ok(Math.abs(car.friction - base.friction * slippery.drag) < 1e-9)
})

test('getFloorMaterialById(8일차 개선 #5): 모르는 id는 기본(wood)으로 폴백하고, 프리셋은 3종이다', () => {
  assert.equal(getFloorMaterialById('no-such-id').id, 'wood')
  assert.equal(FLOOR_MATERIALS.length, 3)
})

test('Car(8일차 개선 #6): motorPowerScale/turnPowerScale/dragScale은 바닥 재질 배율 위에 곱으로 적용된다', () => {
  const base = { maxSpeed: 60, acceleration: 240, friction: 1000, turnSpeed: Math.PI * 2.5 }
  const car = new Car({ x: 0, y: 0, ...base })
  const concrete = getFloorMaterialById('concrete')
  car.setFloorMaterial(concrete)
  car.setMotorTuning({ motorPowerScale: 1.2, turnPowerScale: 0.8, dragScale: 1.5 })

  assert.ok(Math.abs(car.acceleration - base.acceleration * concrete.traction * 1.2) < 1e-9)
  assert.ok(Math.abs(car.turnSpeed - base.turnSpeed * concrete.turnEfficiency * 0.8) < 1e-9)
  assert.ok(Math.abs(car.friction - base.friction * concrete.drag * 1.5) < 1e-9)
  // maxSpeed는 모터 슬라이더의 영향을 받지 않는다 (모터 힘은 가속에만 반영)
  assert.ok(Math.abs(car.maxSpeed - base.maxSpeed * concrete.maxSpeedScale) < 1e-9)
})

test('Car(8일차 개선 #6): turnPowerScale이 반영된 turnSpeed로도 완전 반대 피벗 각속도가 정확히 일치한다', () => {
  const car = new Car({ x: 0, y: 0, maxSpeed: 60, turnSpeed: Math.PI * 2.5 })
  car.setMotorTuning({ turnPowerScale: 0.5 })
  const dt = 0.02
  car.integrate({ leftWheel: -1, rightWheel: 1 }, dt)
  assert.ok(Math.abs(car.angle - car.turnSpeed * dt) < 1e-9)
})

test('checkCarCollision(8일차 개선 #3): length <= width면 반지름 width/2인 원 충돌과 동일하다', () => {
  const maze = new Maze({ rows: 3, cols: 3, cellSize: 60 })
  const width = 30
  for (const angle of [0, Math.PI / 4, Math.PI / 2]) {
    assert.equal(
      checkCarCollision(maze, 90, 90, angle, width, width * 0.5),
      checkCollision(maze, 90, 90, width / 2)
    )
  }
})

test('checkCarCollision(8일차 개선 #3): 중심은 벽에서 멀어도 길쭉한 차체의 앞머리가 벽에 닿으면 충돌이다', () => {
  const maze = new Maze({ rows: 3, cols: 3, cellSize: 60 })
  const width = 20
  const length = 100 // 셀보다 훨씬 긴 차체
  // 중심(90,90)에서 동쪽(angle=0)을 보면, 앞머리 중심은 x=90+halfSpan에 위치.
  // halfSpan = length/2 - width/2 = 50-10 = 40 -> 앞머리 중심 x=130, 반지름 10 -> 앞머리 끝 x=140
  // 미로 동쪽 경계는 x=180이라 아직 안 닿음 -> 대신 훨씬 긴 차체로 확실히 닿게 함
  const longLength = 260 // halfSpan = 130-10=120 -> 앞머리 중심 x=210 (경계 180 초과) -> 충돌
  assert.equal(checkCarCollision(maze, 90, 90, 0, width, longLength), true)
  // 같은 중심을 반지름 10인 원 하나로만 보면(중심만) 아직 벽에서 안 멀어 충돌 아님
  assert.equal(checkCollision(maze, 90, 90, width / 2), false)
})

test('checkCarCollision(8일차 개선 #3): 열린 공간에서는 충돌이 아니다', () => {
  const maze = new Maze({ rows: 5, cols: 5, cellSize: 60 })
  maze.removeWallBetween(2, 2, 'E')
  maze.removeWallBetween(2, 2, 'W')
  const x = (2 + 0.5) * 60
  const y = (2 + 0.5) * 60
  assert.equal(checkCarCollision(maze, x, y, 0, 20, 40), false)
})

test('sensors: 완전히 막힌 3x3 미로 중앙에서는 대칭적인 거리가 나온다', () => {
  const maze = new Maze({ rows: 3, cols: 3, cellSize: 60 })
  const car = new Car({ x: 90, y: 90, angle: 0 })
  const sensors = computeSensors(maze, car)
  assert.ok(Math.abs(sensors.front.distance - 30) < 0.5)
  assert.ok(Math.abs(sensors.left.distance - 30) < 0.5)
  assert.ok(Math.abs(sensors.right.distance - 30) < 0.5)
})

test('sensors: 정해진 레이아웃(동쪽 3칸 개방 + 남쪽 1칸 분기)에서 손계산 값과 일치한다', () => {
  // 8일차개선 #8로 presetMazes.js의 practice 미로가 DFS+braiding으로 바뀌어 레이아웃이
  // 더 이상 고정되지 않으므로, 이 테스트는 createPresetMaze()에 의존하지 않고 동일한 최소
  // 레이아웃(동쪽 벽 2개 제거 -> 3칸 개방, 남쪽 벽 1개 제거 -> 1칸 분기)을 직접 만든다.
  const maze = new Maze({ rows: 2, cols: 3, cellSize: 60 })
  maze.removeWallBetween(0, 0, 'E')
  maze.removeWallBetween(0, 1, 'E')
  maze.removeWallBetween(0, 0, 'S')
  const car = new Car({ x: 30, y: 30, angle: 0 })
  const sensors = computeSensors(maze, car)
  assert.ok(Math.abs(sensors.front.distance - 150) < 0.5, '동쪽으로 3칸 뚫려있음 -> 150')
  assert.ok(Math.abs(sensors.left.distance - 30) < 0.5, '북쪽은 외곽 경계 -> 30')
  assert.ok(Math.abs(sensors.right.distance - 90) < 0.5, '남쪽은 dead-end 분기 -> 90')
})

test('sensors: 차량이 회전하면 센서 각도도 함께 회전한다', () => {
  const maze = new Maze({ rows: 3, cols: 3, cellSize: 60 })
  const car = new Car({ x: 90, y: 90, angle: Math.PI / 2 })
  const sensors = computeSensors(maze, car)
  assert.ok(Math.abs(sensors.front.distance - 30) < 0.5)
  assert.ok(Math.abs(sensors.left.endX - 120) < 0.5)
  assert.ok(Math.abs(sensors.left.endY - 90) < 0.5)
})

test('sensors(8일차): rear는 완전히 막힌 셀에서 front와 대칭인 거리가 나온다', () => {
  const maze = new Maze({ rows: 3, cols: 3, cellSize: 60 })
  const car = new Car({ x: 90, y: 90, angle: 0 })
  const sensors = computeSensors(maze, car)
  assert.ok(Math.abs(sensors.rear.distance - 30) < 0.5)
})

test('sensors(8일차): rightForward는 front(0도)와 right(90도) 사이 55도 대각선 거리를 잰다', () => {
  const maze = new Maze({ rows: 3, cols: 3, cellSize: 60 })
  const car = new Car({ x: 90, y: 90, angle: 0 })
  const sensors = computeSensors(maze, car)
  // 한 변 30(반너비)인 정사각형 안, 중심에서 55도 방향 레이는 sin(55deg)*t = 30인 지점에서 벽에 닿는다.
  const expected = 30 / Math.sin((55 * Math.PI) / 180)
  assert.ok(Math.abs(sensors.rightForward.distance - expected) < 0.5)
})

// ---------------------------------------------------------------------------
// F2(4-9) 수용 기준: 4x4(tiny) 미로에서 가장 큰 차체(2:1)도 출발 즉시 충돌하지 않는다.
// PRD 4-5 체크리스트 항목. 전체 {비율}x{미로} 스윕(PRD 10-2)은 F1 범위이므로 여기서는
// 이번에 추가한 tiny 크기에 대한 이 특정 수용 기준만 좁게 검증한다.
// ---------------------------------------------------------------------------
test('F2: 4x4(tiny) 미로에서 2:1 차체는 여러 시드/시작셀에서 출발 즉시 충돌하지 않는다', () => {
  const tiny = getRandomSizeById('tiny')
  const ratio = getCarRatioById('2:1')

  for (let seed = 1; seed <= 15; seed++) {
    const maze = generateDfsMaze({ ...tiny, seed })
    braidMaze(maze, createSeededRandom(seed + 10_000), 0.15) // mazeCatalog.generateRandomMaze와 같은 비율

    const car = new Car({
      x: (maze.start.col + 0.5) * maze.cellSize,
      y: (maze.start.row + 0.5) * maze.cellSize,
      angle: getStartFacingAngle(maze),
      width: maze.cellSize * ratio.widthScale,
      carRatio: ratio.ratio,
    })

    assert.equal(
      checkCarCollision(maze, car.x, car.y, car.angle, car.width, car.length),
      false,
      `seed=${seed}: 정지 상태에서 충돌하면 안 됨 (width=${car.width.toFixed(1)}, length=${car.length.toFixed(1)}, cellSize=${maze.cellSize})`,
    )
  }
})

// ---------------------------------------------------------------------------
// F1(4-10) 수용 기준: {차체 비율 4종} × {유효 폭 구간(0.25~resolveMaxWidthScale, 0.05 step)} ×
// {미로 5종(tiny/mini/small/medium/large - 4-9에서 추가된 tiny/mini 포함)}에서 정지 상태
// 충돌이 없어야 한다(carRatioOptions.js 상단 주석이 참조하는 바로 그 테스트).
// 미로 종류마다 3개 시드를 스윕한다 - 시드 1개만으로는 "우연히 넓게 뚫린 시작 셀"만 걸릴 수
// 있고, 전부(수십~수백 시드)를 돌리기엔 4비율×스텝수×5크기 조합에서 비용이 너무 커진다.
// ---------------------------------------------------------------------------

/** MIN_BODY_WIDTH_RATIO부터 maxScale까지 0.05 간격으로(마지막 값은 maxScale 자체 포함). */
function widthScaleSteps(maxScale) {
  const steps = []
  const EPS = 1e-9
  for (let w = MIN_BODY_WIDTH_RATIO; w <= maxScale + EPS; w += 0.05) {
    steps.push(Math.min(w, maxScale))
  }
  return steps
}

test('모든 차체 비율은 정지 상태에서 충돌하지 않는다', () => {
  for (const sizeOption of RANDOM_SIZE_OPTIONS) {
    for (let seed = 1; seed <= 3; seed++) {
      const maze = generateRandomMaze({ ...sizeOption, seed }, { random: createSeededRandom(seed + 30_000) })
      const angle = getStartFacingAngle(maze)
      const startX = (maze.start.col + 0.5) * maze.cellSize
      const startY = (maze.start.row + 0.5) * maze.cellSize

      for (const ratioOption of CAR_RATIO_OPTIONS) {
        const maxScale = resolveMaxWidthScale(ratioOption.ratio)
        for (const widthScale of widthScaleSteps(maxScale)) {
          const car = new Car({
            x: startX,
            y: startY,
            angle,
            width: maze.cellSize * widthScale,
            carRatio: ratioOption.ratio,
          })
          assert.equal(
            checkCarCollision(maze, car.x, car.y, car.angle, car.width, car.length),
            false,
            `size=${sizeOption.id} seed=${seed} ratio=${ratioOption.id} widthScale=${widthScale.toFixed(2)}: ` +
              `정지 상태에서 충돌하면 안 됨 (width=${car.width.toFixed(1)}, length=${car.length.toFixed(1)}, cellSize=${maze.cellSize})`,
          )
        }
      }
    }
  }
})

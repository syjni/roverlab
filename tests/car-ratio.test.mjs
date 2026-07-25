import test from 'node:test'
import assert from 'node:assert/strict'

import {
  CAR_RATIO_OPTIONS,
  DEFAULT_CAR_RATIO_ID,
  DEFAULT_CORRIDOR_WIDTH_RATIO,
  MAX_BODY_LENGTH_RATIO,
  getCarRatioById,
} from '../src/car/carRatioOptions.js'
import { checkCarCollision } from '../src/car/collision.js'
import { SimulationEngine } from '../src/engine/SimulationEngine.js'
import { PRESETS, RANDOM_SIZE_OPTIONS, generateDfsMaze, getPresetById } from '../src/maze/mazeCatalog.js'

/** "a:b" 라벨에서 숫자 두 개를 뽑는다. */
function parseLabel(label) {
  const [a, b] = label.split(/[^\d]+/).filter(Boolean).map(Number)
  return { a, b }
}

test('차체 비율 라벨은 length:width 순서이고 ratio(a/b)와 정확히 일치한다', () => {
  for (const option of CAR_RATIO_OPTIONS) {
    const { a, b } = parseLabel(option.id)
    assert.ok(Number.isFinite(a) && Number.isFinite(b), `${option.id}: 라벨을 a:b로 읽을 수 없다`)
    assert.ok(Math.abs(option.ratio - a / b) < 1e-9, `${option.id}: ratio가 ${a}/${b}와 다르다`)
  }
})

test('차체 비율은 3:4를 뺀 나머지가 모두 length >= width다 (라벨 뒤집힘 회귀 방지)', () => {
  // 1:2 / 9:16처럼 폭이 길이보다 긴 라벨이 다시 들어오는 것을 막는다.
  // 3:4는 "작고 넓은 차체" 선택지로 의도적으로 남겨둔 항목이다.
  const wider = CAR_RATIO_OPTIONS.filter((option) => option.ratio < 1).map((option) => option.id)
  assert.deepEqual(wider, ['3:4'])
})

test('차체 비율 목록은 4종이고 기본값은 3:2(ratio 1.5)다', () => {
  assert.equal(CAR_RATIO_OPTIONS.length, 4)
  assert.deepEqual(
    CAR_RATIO_OPTIONS.map((option) => option.id),
    ['3:4', '3:2', '16:9', '2:1'],
  )
  assert.equal(DEFAULT_CAR_RATIO_ID, '3:2')
  assert.equal(getCarRatioById(DEFAULT_CAR_RATIO_ID).ratio, 1.5)
  assert.equal(getCarRatioById('no-such-id').id, '3:2')
})

test('모든 차체 비율의 length는 셀 크기의 안전 상한(90%) 이내다', () => {
  const cellSize = 60
  for (const option of CAR_RATIO_OPTIONS) {
    const width = cellSize * option.widthScale
    const length = width * option.ratio
    assert.ok(
      length <= cellSize * MAX_BODY_LENGTH_RATIO + 1e-9,
      `${option.id}: length ${length}가 셀(${cellSize})의 ${MAX_BODY_LENGTH_RATIO * 100}%를 넘는다`,
    )
    // 차폭 자체는 통로(1칸)를 넘지 않아야 한다.
    assert.ok(width < cellSize, `${option.id}: 차폭 ${width}가 통로보다 넓다`)
  }
})

test('2:1만 좁은 차폭을 쓰고, 나머지는 기본 차폭 그대로다 (물리 거동 변화 없음)', () => {
  for (const option of CAR_RATIO_OPTIONS) {
    if (option.id === '2:1') {
      assert.ok(option.widthScale < DEFAULT_CORRIDOR_WIDTH_RATIO)
    } else {
      assert.equal(option.widthScale, DEFAULT_CORRIDOR_WIDTH_RATIO)
    }
  }
})

test('어떤 차체 비율이든 셀 중앙에 정지해 있으면 충돌하지 않는다 (전 미로 각도 스윕)', () => {
  const mazes = [
    ...PRESETS.map((preset) => preset.build()),
    ...RANDOM_SIZE_OPTIONS.map((size) => generateDfsMaze(size)),
  ]
  const angles = [0, Math.PI / 6, Math.PI / 4, Math.PI / 2, Math.PI, -Math.PI / 2, -Math.PI / 4]

  for (const option of CAR_RATIO_OPTIONS) {
    for (const maze of mazes) {
      const width = maze.cellSize * option.widthScale
      const length = width * option.ratio

      for (let row = 0; row < maze.rows; row += 1) {
        for (let col = 0; col < maze.cols; col += 1) {
          const x = (col + 0.5) * maze.cellSize
          const y = (row + 0.5) * maze.cellSize
          for (const angle of angles) {
            assert.equal(
              checkCarCollision(maze, x, y, angle, width, length),
              false,
              `${option.id}: ${maze.rows}x${maze.cols} 미로의 (${row},${col}) 셀 중앙, ${angle.toFixed(2)}rad에서 정지 충돌`,
            )
          }
        }
      }
    }
  }
})

test('engine.setCarRatio: 비율과 차폭을 함께 주면 둘 다 반영된다', () => {
  const maze = getPresetById('practice').build()
  const engine = new SimulationEngine({ maze })
  const long = getCarRatioById('2:1')

  engine.setCarRatio(long.ratio, long.widthScale)

  assert.equal(engine.car.carRatio, 2)
  assert.ok(Math.abs(engine.car.width - maze.cellSize * long.widthScale) < 1e-9)
  assert.ok(Math.abs(engine.car.length - maze.cellSize * MAX_BODY_LENGTH_RATIO) < 1e-9)
})

test('engine.setCarRatio: widthScale을 생략하면 지금 차폭을 유지한다 (기존 호출부 호환)', () => {
  const maze = getPresetById('practice').build()
  const engine = new SimulationEngine({ maze })
  const widthBefore = engine.car.width

  engine.setCarRatio(16 / 9)

  assert.equal(engine.car.width, widthBefore)
  assert.ok(Math.abs(engine.car.length - widthBefore * (16 / 9)) < 1e-9)
})

test('미로를 교체해도 선택한 차체 비율의 차폭이 유지된다', () => {
  const engine = new SimulationEngine({ maze: getPresetById('practice').build() })
  const long = getCarRatioById('2:1')
  engine.setCarRatio(long.ratio, long.widthScale)

  const bigger = getPresetById('preset-large').build()
  engine.loadMaze(bigger)

  // 새 미로의 cellSize에 맞춰 다시 계산되되, 비율/차폭 선택은 그대로여야 한다.
  assert.equal(engine.corridorWidthRatio, long.widthScale)
  assert.ok(Math.abs(engine.car.width - bigger.cellSize * long.widthScale) < 1e-9)
  assert.ok(Math.abs(engine.car.length - bigger.cellSize * MAX_BODY_LENGTH_RATIO) < 1e-9)
  assert.equal(checkCarCollision(engine.maze, engine.car.x, engine.car.y, engine.car.angle, engine.car.width, engine.car.length), false)
})

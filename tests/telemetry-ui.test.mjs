import test from 'node:test'
import assert from 'node:assert/strict'

import {
  SENSOR_STATE,
  formatHeading,
  formatSensorDistance,
  getSensorState,
} from '../src/ui/telemetryUi.js'

test('getSensorState: bundled drive examples의 cellSize 비례 임계값을 표시 전용으로 사용한다', () => {
  assert.equal(getSensorState(36, 60), SENSOR_STATE.BLOCKED)
  assert.equal(getSensorState(37, 60), SENSOR_STATE.NEAR)
  assert.equal(getSensorState(78, 60), SENSOR_STATE.CLEAR)
})

test('getSensorState: 유효하지 않은 측정값은 UNKNOWN이다', () => {
  assert.equal(getSensorState(Infinity, 60), SENSOR_STATE.UNKNOWN)
  assert.equal(getSensorState(30, 0), SENSOR_STATE.UNKNOWN)
})

// F4(4-12): 꺼진 센서(computeSensors가 null을 돌려준 경우)는 UNKNOWN이 아니라 별도 상태다 -
// "값을 못 읽음"과 "센서가 아예 없음"은 사용자에게 다른 의미이므로 HUD 표시도 갈라야 한다.
test('getSensorState(4-12): null(꺼진 센서)은 DISABLED다 - UNKNOWN과 다르다', () => {
  assert.equal(getSensorState(null, 60), SENSOR_STATE.DISABLED)
  assert.equal(getSensorState(null, 60, 'rear'), SENSOR_STATE.DISABLED)
  assert.notEqual(SENSOR_STATE.DISABLED, SENSOR_STATE.UNKNOWN)
})

test('getSensorState: sensorName을 생략하면 front/left/right/rear와 같은 축 정렬 기본 문턱(0.6/1.3)을 쓴다', () => {
  assert.equal(getSensorState(36, 60, 'front'), SENSOR_STATE.BLOCKED)
  assert.equal(getSensorState(36, 60, 'left'), SENSOR_STATE.BLOCKED)
  assert.equal(getSensorState(36, 60, 'right'), SENSOR_STATE.BLOCKED)
  assert.equal(getSensorState(36, 60, 'rear'), SENSOR_STATE.BLOCKED)
  assert.equal(getSensorState(77, 60, 'rear'), SENSOR_STATE.NEAR)
  assert.equal(getSensorState(79, 60, 'rear'), SENSOR_STATE.CLEAR)
})

/*
 * 4-2 판단(1): rightForward(55° 대각선)는 front/left/right/rear와 다른 문턱을 쓴다.
 * 근거: 폭 cellSize인 직선 통로 한가운데에서 rightForward의 "정상적인" 대각 거리는
 * (cellSize/2)/sin(55°) ≈ 0.61×cellSize로, 공용 BLOCKED 문턱(0.6)과 거의 같아서 그 문턱을
 * 그대로 쓰면 아무 문제 없는 직진 중에도 계속 BLOCKED/NEAR 경계에서 깜빡인다. 그래서 실제로
 * rightForward를 참조하는 예제(obstacle-avoid, right-hand-p)가 "우측 개구부 조기 감지"로
 * 쓰는 문턱(cellSize*1.1)에 CLEAR 경계를 맞췄다 - HUD가 CLEAR로 바뀌는 시점과 사용자 코드의
 * `rightForward > cellSize*1.1` 조건이 참이 되는 시점이 일치해야 하기 때문이다.
 */
test('getSensorState(4-2 판단1): rightForward는 CLEAR 경계가 cellSize*1.1이다(다른 센서의 1.3과 다름)', () => {
  const cellSize = 60
  // 직선 통로에서 나올 법한 "정상" 대각 거리(≈0.61×cellSize=36.6)는 NEAR여야 한다 -
  // front/left/right/rear 기준(1.3=78)이었다면 CLEAR로 잘못 표시됐을 값.
  const straightCorridorDiagonal = (cellSize / 2) / Math.sin((55 * Math.PI) / 180)
  assert.equal(getSensorState(straightCorridorDiagonal, cellSize, 'rightForward'), SENSOR_STATE.NEAR)

  // 실제 예제(obstacle-avoid/right-hand-p)가 "우측 개구부 감지"로 쓰는 경계값과 정확히 일치해야 한다.
  assert.equal(getSensorState(cellSize * 1.1 - 1, cellSize, 'rightForward'), SENSOR_STATE.NEAR)
  assert.equal(getSensorState(cellSize * 1.1, cellSize, 'rightForward'), SENSOR_STATE.CLEAR)

  // 같은 거리값이라도 front처럼 축 정렬 센서 이름을 주면 여전히 1.3 기준(=78)을 쓴다.
  assert.equal(getSensorState(cellSize * 1.1, cellSize, 'front'), SENSOR_STATE.NEAR)
})

test('getSensorState: rightForward도 BLOCKED 경계(0.6)는 다른 센서와 같다', () => {
  assert.equal(getSensorState(36, 60, 'rightForward'), SENSOR_STATE.BLOCKED)
  assert.equal(getSensorState(37, 60, 'rightForward'), SENSOR_STATE.NEAR)
})

test('formatSensorDistance: 실제 px 측정값만 반올림하고 비정상 값은 대시로 표시한다', () => {
  assert.equal(formatSensorDistance(30.6), '31')
  assert.equal(formatSensorDistance(Number.NaN), '-')
})

test('formatHeading: 차량 각도를 0~359도 범위로 표시한다', () => {
  assert.equal(formatHeading(0), '0°')
  assert.equal(formatHeading(Math.PI / 2), '90°')
  assert.equal(formatHeading(-Math.PI / 2), '270°')
})

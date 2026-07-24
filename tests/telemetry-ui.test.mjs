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

test('formatSensorDistance: 실제 px 측정값만 반올림하고 비정상 값은 대시로 표시한다', () => {
  assert.equal(formatSensorDistance(30.6), '31')
  assert.equal(formatSensorDistance(Number.NaN), '-')
})

test('formatHeading: 차량 각도를 0~359도 범위로 표시한다', () => {
  assert.equal(formatHeading(0), '0°')
  assert.equal(formatHeading(Math.PI / 2), '90°')
  assert.equal(formatHeading(-Math.PI / 2), '270°')
})

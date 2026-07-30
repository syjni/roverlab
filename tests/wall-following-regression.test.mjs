import test from 'node:test'
import assert from 'node:assert/strict'

import { run } from '../scripts/drive-measurement.mjs'
import { createPresetMaze } from '../src/maze/presetMazes.js'
import { generateDfsMaze } from '../src/maze/generateMaze.js'

const RATIO = 0.35
const CAR_RATIO = 1.5

const CASES = {
  practice: () => createPresetMaze(),
  medium: () => generateDfsMaze({ rows: 10, cols: 10, cellSize: 36, seed: 20260728 }),
}

const FIXTURES = {
  practice: {
    'left-hand': {
      status: 'crashed', steps: 147, cell: { row: 1, col: 1 }, progressPct: 14.285714285714285,
      turnsCompleted: 2, phase: 'forward', wall: { axle: 'front', row: 0, col: 1, wallDir: 'E' },
    },
    'right-hand': {
      status: 'crashed', steps: 71, cell: { row: 0, col: 1 }, progressPct: 7.142857142857142,
      turnsCompleted: 1, phase: 'forward', wall: { axle: 'front', row: 0, col: 0, wallDir: 'S' },
    },
    'right-hand-p': {
      status: 'crashed', steps: 749, cell: { row: 0, col: 1 }, progressPct: 7.142857142857142,
      turnsCompleted: 19, phase: 'turning', wall: { axle: 'front', row: 0, col: 0, wallDir: 'S' },
    },
  },
  medium: {
    'left-hand': {
      status: 'timeout', steps: 3600, cell: { row: 2, col: 0 }, progressPct: 6.25,
      turnsCompleted: 43, phase: 'forward', wall: null,
    },
    'right-hand': {
      status: 'crashed', steps: 229, cell: { row: 1, col: 2 }, progressPct: 15.625,
      turnsCompleted: 3, phase: 'forward', wall: { axle: 'front', row: 2, col: 2, wallDir: 'E' },
    },
    'right-hand-p': {
      status: 'crashed', steps: 1080, cell: { row: 1, col: 2 }, progressPct: 15.625,
      turnsCompleted: 38, phase: 'turning', wall: { axle: 'front', row: 1, col: 1, wallDir: 'E' },
    },
  },
}

function comparable(result) {
  return {
    status: result.status,
    steps: result.steps,
    cell: result.cell,
    progressPct: result.progressPct,
    turnsCompleted: result.turnsCompleted,
    phase: result.phase,
    wall: result.wallHit && {
      axle: result.wallHit.axle,
      row: result.wallHit.row,
      col: result.wallHit.col,
      wallDir: result.wallHit.wallDir,
    },
  }
}

for (const [mazeName, buildMaze] of Object.entries(CASES)) {
  for (const [algorithm, expected] of Object.entries(FIXTURES[mazeName])) {
    test(`재현 기준: ${mazeName}/${algorithm}`, () => {
      const actual = comparable(run(buildMaze(), RATIO, CAR_RATIO, algorithm))
      assert.deepEqual(actual, expected)
    })
  }
}

for (const [mazeName, buildMaze] of Object.entries(CASES)) {
  for (const algorithm of ['naive-forward', 'obstacle-avoid']) {
    test(`정상 완주 오탐 방지: ${mazeName}/${algorithm}`, () => {
      const result = run(buildMaze(), RATIO, CAR_RATIO, algorithm)
      assert.equal(result.status, 'finished')
      assert.equal(result.cell.row, buildMaze().goal.row)
      assert.equal(result.cell.col, buildMaze().goal.col)
      assert.equal(result.progressPct, 100)
      assert.equal(result.wallHit, null)
    })
  }
}


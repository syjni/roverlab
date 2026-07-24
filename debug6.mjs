import { Car } from './src/car/Car.js'
import { checkCarCollision } from './src/car/collision.js'
import { computeSensors } from './src/car/sensors.js'
import { createPresetMaze } from './src/maze/presetMazes.js'
import { getStartFacingAngle } from './src/maze/startFacing.js'
import { extractDriveFunction } from './src/worker/driveCode.js'
import { validateDriveResult } from './src/car/driveContract.js'
import { RunManager, isCarAtGoal } from './src/game/RunManager.js'
import { EXAMPLE_ALGORITHMS } from './src/examples/exampleAlgorithms.js'

function run(maze, ratio, carRatio, exampleId) {
  const ex = EXAMPLE_ALGORITHMS.find(e => e.id === exampleId)
  const driveFn = extractDriveFunction(ex.code)
  const width = maze.cellSize * ratio
  const car = new Car({ x: (maze.start.col+0.5)*maze.cellSize, y: (maze.start.row+0.5)*maze.cellSize, angle: getStartFacingAngle(maze), width, carRatio })
  const runManager = new RunManager({ timeLimitMs: 60000 })
  let now = 0
  runManager.start(now)
  const dt = 1/60
  for (let step = 0; step < 4000; step++) {
    now += dt*1000
    const sensors = computeSensors(maze, car)
    const raw = driveFn({front: sensors.front.distance, left: sensors.left.distance, right: sensors.right.distance, rightForward: sensors.rightForward.distance, rear: sensors.rear.distance, dt, cellSize: maze.cellSize, turnSpeed: car.turnSpeed})
    const input = validateDriveResult(raw)
    const next = car.integrate(input, dt)
    const collided = checkCarCollision(maze, next.x, next.y, car.angle, car.width, car.length)
    if (collided) car.stop(); else car.applyPosition(next)
    const reachedGoal = isCarAtGoal(maze, car)
    const ended = runManager.update({ now, collided, reachedGoal })
    if (ended) return { status: runManager.result.status, steps: step }
  }
  return { status: 'timeout-loop', steps: 4000 }
}

const maze = createPresetMaze()
for (const ratio of [0.15, 0.2, 0.25, 0.3]) {
  const r = run(maze, ratio, 1.5, 'naive-forward')
  console.log(`carRatio=1.5 ratio=${ratio}: ${r.status} (${r.steps})`)
}

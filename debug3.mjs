import { Car } from './src/car/Car.js'
import { checkCarCollision } from './src/car/collision.js'
import { computeSensors } from './src/car/sensors.js'
import { generateDfsMaze } from './src/maze/generateMaze.js'
import { getStartFacingAngle } from './src/maze/startFacing.js'
import { extractDriveFunction } from './src/worker/driveCode.js'
import { validateDriveResult } from './src/car/driveContract.js'
import { RunManager, isCarAtGoal } from './src/game/RunManager.js'
import { EXAMPLE_ALGORITHMS } from './src/examples/exampleAlgorithms.js'

const maze = generateDfsMaze({ rows: 1, cols: 6, cellSize: 60, seed: 1 })
const naive = EXAMPLE_ALGORITHMS.find(e => e.id === 'naive-forward')
const driveFn = extractDriveFunction(naive.code)
const width = maze.cellSize * 0.65
const car = new Car({
  x: (maze.start.col + 0.5) * maze.cellSize,
  y: (maze.start.row + 0.5) * maze.cellSize,
  angle: getStartFacingAngle(maze),
  width,
  carRatio: 1.5,
})
const runManager = new RunManager({ timeLimitMs: 60000 })
let now = 0
runManager.start(now)
const dt = 1/60
for (let step = 0; step < 2000; step++) {
  now += dt*1000
  const sensors = computeSensors(maze, car)
  const raw = driveFn({front: sensors.front.distance, left: sensors.left.distance, right: sensors.right.distance, rightForward: sensors.rightForward.distance, rear: sensors.rear.distance, dt, cellSize: maze.cellSize, turnSpeed: car.turnSpeed})
  const input = validateDriveResult(raw)
  const next = car.integrate(input, dt)
  const collided = checkCarCollision(maze, next.x, next.y, car.angle, car.width, car.length)
  if (collided) car.stop(); else car.applyPosition(next)
  const reachedGoal = isCarAtGoal(maze, car)
  const ended = runManager.update({ now, collided, reachedGoal })
  if (ended) { console.log('result', runManager.result.status, 'steps', step); process.exit(0) }
}
console.log('no conclusion in 2000 steps')

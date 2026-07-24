import { Car } from './src/car/Car.js'
import { checkCarCollision } from './src/car/collision.js'
import { computeSensors } from './src/car/sensors.js'
import { createPresetMaze } from './src/maze/presetMazes.js'
import { getStartFacingAngle } from './src/maze/startFacing.js'
import { extractDriveFunction } from './src/worker/driveCode.js'
import { validateDriveResult } from './src/car/driveContract.js'
import { EXAMPLE_ALGORITHMS } from './src/examples/exampleAlgorithms.js'

const ratio = Number(process.argv[2] || 0.65)
const carRatio = Number(process.argv[3] || 1.0)
const maze = createPresetMaze()
const naive = EXAMPLE_ALGORITHMS.find(e => e.id === 'naive-forward')
const driveFn = extractDriveFunction(naive.code)
const width = maze.cellSize * ratio
const car = new Car({
  x: (maze.start.col + 0.5) * maze.cellSize,
  y: (maze.start.row + 0.5) * maze.cellSize,
  angle: getStartFacingAngle(maze),
  width,
  carRatio,
})
const dt = 1/60
for (let step = 0; step < 4000; step++) {
  const sensors = computeSensors(maze, car)
  const raw = driveFn({front: sensors.front.distance, left: sensors.left.distance, right: sensors.right.distance, rightForward: sensors.rightForward.distance, rear: sensors.rear.distance, dt, cellSize: maze.cellSize, turnSpeed: car.turnSpeed})
  const input = validateDriveResult(raw)
  const next = car.integrate(input, dt)
  const collided = checkCarCollision(maze, next.x, next.y, car.angle, car.width, car.length)
  if (collided) {
    console.log(`ratio=${ratio} carRatio=${carRatio}: COLLIDED step ${step} pos=(${next.x.toFixed(1)},${next.y.toFixed(1)}) angle=${(car.angle*180/Math.PI).toFixed(1)}`)
    process.exit(0)
  } else {
    car.applyPosition(next)
  }
}
console.log(`ratio=${ratio} carRatio=${carRatio}: no collision in 4000 steps, final=(${car.x.toFixed(1)},${car.y.toFixed(1)})`)

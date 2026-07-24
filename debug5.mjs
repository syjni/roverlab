import { Car } from './src/car/Car.js'
import { checkCarCollision } from './src/car/collision.js'
import { computeSensors } from './src/car/sensors.js'
import { createPresetMaze } from './src/maze/presetMazes.js'
import { generateDfsMaze } from './src/maze/generateMaze.js'
import { getStartFacingAngle } from './src/maze/startFacing.js'
import { extractDriveFunction } from './src/worker/driveCode.js'
import { validateDriveResult } from './src/car/driveContract.js'
import { RunManager, isCarAtGoal } from './src/game/RunManager.js'
import { EXAMPLE_ALGORITHMS } from './src/examples/exampleAlgorithms.js'

function run(maze, ratio, carRatio, exampleId) {
  const ex = EXAMPLE_ALGORITHMS.find(e => e.id === exampleId)
  const driveFn = extractDriveFunction(ex.code)
  const width = maze.cellSize * ratio
  const car = new Car({
    x: (maze.start.col + 0.5) * maze.cellSize,
    y: (maze.start.row + 0.5) * maze.cellSize,
    angle: getStartFacingAngle(maze),
    width, carRatio,
  })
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

for (const ratio of [0.40, 0.42, 0.44, 0.45, 0.46, 0.48]) {
  const maze = createPresetMaze()
  const r = run(maze, ratio, 0.75, 'naive-forward')
  console.log(`practice ratio=${ratio}: ${r.status} (${r.steps})`)
}

console.log('--- across mazes at ratio=0.4, carRatio=0.75 ---')
const mazes = { practice: createPresetMaze(), medium: generateDfsMaze({rows:10,cols:10,cellSize:36,seed:20260728}), large: generateDfsMaze({rows:14,cols:14,cellSize:28,seed:42}) }
for (const [name, maze] of Object.entries(mazes)) {
  for (const ex of EXAMPLE_ALGORITHMS) {
    const r = run(maze, 0.4, 0.75, ex.id)
    console.log(`${name}/${ex.id}: ${r.status} (${r.steps})`)
  }
}

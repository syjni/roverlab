// R9-1 측정 하네스 (R2에서 지운 debug8.mjs 복구 + 진단 정보 추가).
//
// 왜 일회성 스크립트가 아닌가: R9(자동주행 완주율 개선)는 "고쳐본다 -> 12조합 다시 돌려서
// 나아졌는지 확인한다"를 여러 번 반복해야 하고, Phase 6(학습 에이전트)에서도 사용자가 짠
// drive(sensor) 코드의 성능(완주율/충돌 위치/진행률)을 같은 방식으로 계측해야 한다.
// debug*.mjs로 두면 .gitignore(debug*.mjs 패턴)에 걸려 커밋이 안 되므로 scripts/ 아래
// 정식 이름으로 둔다.
//
// 사용법: npm run measure
//
// 재현성: 미로 3종(practice=프리셋/시드 60728, medium=10x10/시드 20260728, large=14x14/시드 42)에
// 시드가 박혀 있어 몇 번을 돌려도 같은 결과가 나온다. ratio([0.35, 0.4, 0.45, 0.5]) x 미로 3종 x
// 예제 알고리즘 5종 = 60회 스윕이 기본 동작이다.

import { Car } from '../src/car/Car.js'
import { checkCarCollision } from '../src/car/collision.js'
import { computeSensors } from '../src/car/sensors.js'
import { createPresetMaze } from '../src/maze/presetMazes.js'
import { generateDfsMaze } from '../src/maze/generateMaze.js'
import { getStartFacingAngle } from '../src/maze/startFacing.js'
import { extractDriveFunction } from '../src/worker/driveCode.js'
import { validateDriveResult } from '../src/car/driveContract.js'
import { RunManager, isCarAtGoal } from '../src/game/RunManager.js'
import { EXAMPLE_ALGORITHMS } from '../src/examples/exampleAlgorithms.js'
import { pathToFileURL } from 'node:url'

// ─────────────────────────────────────────────────────────────────────────
// 진단 1) 목표까지 셀 단위 최단거리 필드 (BFS, 벽을 존중한다).
// "진행률"을 직선거리가 아니라 실제로 갈 수 있는 통로 기준으로 재기 위해 필요하다.
// ─────────────────────────────────────────────────────────────────────────
const DIRS = [
  ['N', -1, 0],
  ['S', 1, 0],
  ['E', 0, 1],
  ['W', 0, -1],
]

function computeGoalDistanceField(maze) {
  const dist = Array.from({ length: maze.rows }, () => new Array(maze.cols).fill(Infinity))
  const { row: gr, col: gc } = maze.goal
  dist[gr][gc] = 0
  const queue = [[gr, gc]]
  let head = 0
  while (head < queue.length) {
    const [row, col] = queue[head++]
    const d = dist[row][col]
    for (const [dir, dRow, dCol] of DIRS) {
      const nRow = row + dRow
      const nCol = col + dCol
      if (!maze.inBounds(nRow, nCol)) continue
      if (maze.hasWall(row, col, dir)) continue // 벽이 있으면 못 지나간다
      if (dist[nRow][nCol] > d + 1) {
        dist[nRow][nCol] = d + 1
        queue.push([nRow, nCol])
      }
    }
  }
  return dist
}

// ─────────────────────────────────────────────────────────────────────────
// 진단 2) 충돌 부위 판별 (checkCarCollision을 건드리지 않기 위해, 같은 캡슐 근사 로직을
// 진단 전용으로 복제한다 - 반환값만 boolean이 아니라 "어느 축, 어느 셀, 어느 방향 벽"인지 담는다).
// ─────────────────────────────────────────────────────────────────────────
function closestWallHit(maze, x, y, radius) {
  const { cellSize } = maze
  const centerCol = Math.floor(x / cellSize)
  const centerRow = Math.floor(y / cellSize)

  for (let row = centerRow - 1; row <= centerRow + 1; row++) {
    for (let col = centerCol - 1; col <= centerCol + 1; col++) {
      if (!maze.inBounds(row, col)) continue
      const cell = maze.getCell(row, col)
      const cx = col * cellSize
      const cy = row * cellSize
      const edges = [
        ['N', cx, cy, cx + cellSize, cy],
        ['W', cx, cy, cx, cy + cellSize],
        ['E', cx + cellSize, cy, cx + cellSize, cy + cellSize],
        ['S', cx, cy + cellSize, cx + cellSize, cy + cellSize],
      ]
      for (const [dir, x1, y1, x2, y2] of edges) {
        if (!cell[dir]) continue
        const dx = x2 - x1
        const dy = y2 - y1
        const lengthSq = dx * dx + dy * dy
        let t = lengthSq === 0 ? 0 : ((x - x1) * dx + (y - y1) * dy) / lengthSq
        t = Math.max(0, Math.min(1, t))
        const closestX = x1 + t * dx
        const closestY = y1 + t * dy
        const d = Math.hypot(x - closestX, y - closestY)
        if (d <= radius) {
          return { row, col, wallDir: dir, distance: d }
        }
      }
    }
  }
  // 미로 바깥 경계 이탈 (collision.js의 안전장치 케이스)
  if (x - radius < 0 || y - radius < 0 || x + radius > maze.cols * cellSize || y + radius > maze.rows * cellSize) {
    return { row: null, col: null, wallDir: 'OUT_OF_BOUNDS', distance: null }
  }
  return null
}

/** checkCarCollision과 같은 캡슐(전/후 축) 순서로 검사하되, 어디에 닿았는지까지 알려준다. */
function diagnoseCarCollision(maze, x, y, angle, width, length) {
  const capsuleRadius = width / 2
  const halfSpan = Math.max(length / 2 - capsuleRadius, 0)
  const dx = Math.cos(angle) * halfSpan
  const dy = Math.sin(angle) * halfSpan

  const front = closestWallHit(maze, x + dx, y + dy, capsuleRadius)
  if (front) return { axle: 'front', ...front }
  const rear = closestWallHit(maze, x - dx, y - dy, capsuleRadius)
  if (rear) return { axle: 'rear', ...rear }
  return { axle: null, row: null, col: null, wallDir: null, distance: null }
}

// ─────────────────────────────────────────────────────────────────────────
// 측정 본체
// ─────────────────────────────────────────────────────────────────────────
const RAD2DEG = 180 / Math.PI

/**
 * @param {*} maze
 * @param {number} ratio 차폭/셀크기 비율
 * @param {number} carRatio 차체 길이/차폭 비율
 * @param {string} exampleId EXAMPLE_ALGORITHMS의 id
 * @param {number} maxSteps 스텝 안전망(기본 4000 - RunManager의 60초 제한이 dt=1/60에서
 *   약 3600스텝에 걸리므로 사실상 이 안전망보다 시간초과가 먼저 걸린다. 그래도 실패 유형을
 *   구분하려는 목적상 그대로 둔다)
 */
function run(maze, ratio, carRatio, exampleId, maxSteps = 4000) {
  const ex = EXAMPLE_ALGORITHMS.find((e) => e.id === exampleId)
  const driveFn = extractDriveFunction(ex.code)
  const width = maze.cellSize * ratio
  const car = new Car({
    x: (maze.start.col + 0.5) * maze.cellSize,
    y: (maze.start.row + 0.5) * maze.cellSize,
    angle: getStartFacingAngle(maze),
    width,
    carRatio,
  })
  const runManager = new RunManager({ timeLimitMs: 60000 })
  const goalDist = computeGoalDistanceField(maze)
  const startDistCells = goalDist[maze.start.row][maze.start.col]

  let now = 0
  runManager.start(now)
  const dt = 1 / 60

  let turnsCompleted = 0
  let wasTurning = false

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

    // 진단: 예제 5종 모두 "회전 커밋 중"에는 forward를 켜지 않고 회전만 한다
    // (R9-2 이전엔 {left:true}/{right:true}, R9-2 이후엔 {steer:±r}로 표현이 바뀌었다 -
    // exampleAlgorithms.js 참고). "forward가 꺼진 채 회전 신호(불리언 또는 steer)만 있음"을
    // 커밋 회전으로 보면, driveFn 내부 상태(turnRemaining)를 들여다보지 않고도 두 표현
    // 방식 모두에서 "몇 번째 회전인지"를 셀 수 있다. right-hand-p의 P제어 조향(steer +
    // forward:true 동시)은 회전 커밋이 아니므로 !input.forward 조건으로 제외한다.
    const isTurning = !input.forward && (input.left || input.right || input.steer !== 0)
    if (isTurning && !wasTurning) turnsCompleted += 1
    wasTurning = isTurning

    const next = car.integrate(input, dt)
    const collided = checkCarCollision(maze, next.x, next.y, car.angle, car.width, car.length)

    let wallHit = null
    if (collided) {
      wallHit = diagnoseCarCollision(maze, next.x, next.y, car.angle, car.width, car.length)
    }

    if (collided) car.stop()
    else car.applyPosition(next)

    const reachedGoal = isCarAtGoal(maze, car)
    const ended = runManager.update({ now, collided, reachedGoal })

    if (ended) {
      const cellRow = Math.max(0, Math.min(maze.rows - 1, Math.floor(car.y / maze.cellSize)))
      const cellCol = Math.max(0, Math.min(maze.cols - 1, Math.floor(car.x / maze.cellSize)))
      const currentDistCells = goalDist[cellRow]?.[cellCol]
      const progressPct =
        startDistCells > 0 && Number.isFinite(currentDistCells)
          ? Math.max(0, Math.min(100, ((startDistCells - currentDistCells) / startDistCells) * 100))
          : null

      const angleDeg = ((car.angle * RAD2DEG) % 360 + 360) % 360
      return {
        status: runManager.result.status,
        steps: step,
        cell: { row: cellRow, col: cellCol },
        angleDeg,
        axisDeviationDeg: axisDeviation(angleDeg), // R9-2: 실패 직전 각도가 0/90/180/270도 축에서 얼마나 벗어났는지
        turnsCompleted,
        phase: wasTurning ? 'turning' : 'forward',
        wallHit: collided ? wallHit : null,
        startDistCells,
        currentDistCells: Number.isFinite(currentDistCells) ? currentDistCells : null,
        progressPct,
      }
    }
  }

  const cellRow = Math.max(0, Math.min(maze.rows - 1, Math.floor(car.y / maze.cellSize)))
  const cellCol = Math.max(0, Math.min(maze.cols - 1, Math.floor(car.x / maze.cellSize)))
  const currentDistCells = goalDist[cellRow]?.[cellCol]
  const progressPct =
    startDistCells > 0 && Number.isFinite(currentDistCells)
      ? Math.max(0, Math.min(100, ((startDistCells - currentDistCells) / startDistCells) * 100))
      : null

  const angleDeg = ((car.angle * RAD2DEG) % 360 + 360) % 360
  return {
    status: 'timeout-loop', // RunManager의 60초 제한과 별개인 "스텝 안전망 초과" (사실상 안 나옴, 참고용)
    steps: maxSteps,
    cell: { row: cellRow, col: cellCol },
    angleDeg,
    axisDeviationDeg: axisDeviation(angleDeg),
    turnsCompleted,
    phase: wasTurning ? 'turning' : 'forward',
    wallHit: null,
    startDistCells,
    currentDistCells: Number.isFinite(currentDistCells) ? currentDistCells : null,
    progressPct,
  }
}

/** 0/90/180/270도 축에서 이 각도가 얼마나 벗어나 있는지 (R9-2: 회전 각도 오차 검증용). */
function axisDeviation(angleDeg) {
  const mod = ((angleDeg % 90) + 90) % 90
  return Math.min(mod, 90 - mod)
}

export { run, computeGoalDistanceField, diagnoseCarCollision, axisDeviation }

// ─────────────────────────────────────────────────────────────────────────
// CLI 진입점: 이 파일을 직접 실행하면 15조합 x ratio 스윕 회를 돌려 사람이 읽을 표 +
// 기계가 읽을 JSON을 함께 stdout에 낸다. ratio 목록은 CLI 인자로 덮어쓸 수 있다
// (예: node scripts/drive-measurement.mjs 0.2,0.25,0.35,0.4,0.45,0.5) - R9-2에서
// 클리어런스가 남은 요인인지 보려고 낮은 ratio까지 확장해 돌리는 용도.
// ─────────────────────────────────────────────────────────────────────────
/**
 * npm이 넘기는 Windows 절대 경로(C:\...)를 `new URL(path, 'file:')`로 비교하면
 * 역슬래시가 URL 경로로 정규화되지 않아 CLI 본체가 조용히 건너뛰어진다.
 * pathToFileURL을 사용해 플랫폼에 맞는 file URL로 바꾼 뒤 비교한다.
 */
export function isDirectExecution(entryPath, moduleUrl = import.meta.url) {
  return Boolean(entryPath) && moduleUrl === pathToFileURL(entryPath).href
}

const isMain = isDirectExecution(process.argv[1])
if (isMain) {
  const ratios = process.argv[2] ? process.argv[2].split(',').map(Number) : [0.35, 0.4, 0.45, 0.5]
  const mazes = {
    practice: createPresetMaze(),
    medium: generateDfsMaze({ rows: 10, cols: 10, cellSize: 36, seed: 20260728 }),
    large: generateDfsMaze({ rows: 14, cols: 14, cellSize: 28, seed: 42 }),
  }

  const results = []
  for (const ratio of ratios) {
    console.log(`\n=== ratio=${ratio}, carRatio=1.5 ===`)
    for (const [mazeName, maze] of Object.entries(mazes)) {
      for (const ex of EXAMPLE_ALGORITHMS) {
        const r = run(maze, ratio, 1.5, ex.id)
        results.push({ ratio, maze: mazeName, example: ex.id, ...r })
        const wallInfo = r.wallHit
          ? `${r.wallHit.axle}축@(${r.wallHit.row},${r.wallHit.col})${r.wallHit.wallDir}벽`
          : '-'
        const progress = r.progressPct === null ? 'n/a' : `${r.progressPct.toFixed(0)}%`
        console.log(
          `  ${mazeName}/${ex.id}: ${r.status} (${r.steps}스텝, 진행률 ${progress}, ` +
            `${r.turnsCompleted}회전째/${r.phase}, 위치(${r.cell.row},${r.cell.col}) ${r.angleDeg.toFixed(0)}도, ${wallInfo})`
        )
      }
    }
  }

  console.log('\n=== JSON ===')
  console.log(JSON.stringify(results))
}

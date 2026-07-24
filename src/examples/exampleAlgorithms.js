/**
 * drive(sensor) 예제 알고리즘 모음 (6일차, 7일차에 개선. 8일차: 4번째 예제 + steer 추가).
 *
 * sensor = { front, left, right, rightForward, rear, dt, cellSize, turnSpeed }
 *   - front/left/right: 각 방향 벽까지의 거리(px)
 *   - rightForward(8일차): 전방-우측 사이 대각선(약 55도) 거리(px). 우측 개구부를
 *     정확한 우측 레이보다 먼저 감지하는 용도 (main.c LiDAR의 ANGLE_RIGHT_FWD 대응).
 *   - rear(8일차): 정후방 거리(px). 후진 안전 확인용 (main.c 후방 초음파 대응).
 *   - dt: 지난 결정 이후 실제로 흐른 시간(초). 자동 주행은 Web Worker 응답이 비동기라
 *         매 프레임 호출되지 않으므로, "직전 명령이 실제로 적용된 시간"을 담아준다.
 *         이 값을 써야 아래 90도 회전 계산이 실제 회전량과 어긋나지 않는다.
 *   - cellSize: 현재 미로의 셀 크기(px) - 미로 크기와 무관하게 문턱값을 비율로 잡기 위해 사용
 *   - turnSpeed: 차량의 각속도(rad/s). 하드코딩하지 않고 이 값을 써야 정확히 90도를 돈다.
 *
 * drive()의 반환값은 { forward, backward, left, right } boolean에 더해 8일차부터
 * steer(-1~1, 선택)를 받는다. steer가 0이 아니면 그 값에 비례해 연속적으로 회전하고,
 * 없거나 0이면 기존 left/right boolean 회전으로 동작한다 (아래 세 예제는 이 필드를
 * 전혀 쓰지 않아도 그대로 동작한다 - 하위 호환).
 *
 * 회전(커밋형) 예제들은 "회전을 시작하면 정확히 90도(또는 180도)를 다 돌 때까지는 다른
 * 판단을 하지 않는다"는 전략을 쓴다. 회전 중간에 어중간한 각도로 전진을 재개하면 좁은
 * 통로 모서리에 부딪히기 쉽기 때문이다 (3~5일차에서 실제로 이 문제로 크래시가 나서
 * 이렇게 다듬었다).
 */

const NAIVE_FORWARD_CODE = `// 단순 전진형 (베이스라인): 앞이 막히면 더 넓은 쪽으로 정확히 90도 회전 후 다시 전진.
// 알고리즘다운 전략은 없지만, drive(sensor) API가 어떻게 동작하는지 확인하기 좋다.
let turnRemaining = 0
let turnDir = null

function drive(sensor) {
  if (turnRemaining > 0) {
    turnRemaining -= sensor.turnSpeed * sensor.dt
    return turnDir === 'left' ? { left: true } : { right: true }
  }

  const WALL = sensor.cellSize * 0.6
  if (sensor.front < WALL) {
    turnDir = sensor.left > sensor.right ? 'left' : 'right'
    turnRemaining = Math.PI / 2
    return turnDir === 'left' ? { left: true } : { right: true }
  }

  return { forward: true }
}
`

const LEFT_HAND_CODE = `// 좌수법(왼손 법칙): 왼쪽에 통로가 보이면 왼쪽으로, 아니면 직진, 그것도 막히면 우회전.
let turnRemaining = 0
let turnDir = null

function drive(sensor) {
  if (turnRemaining > 0) {
    turnRemaining -= sensor.turnSpeed * sensor.dt
    return turnDir === 'left' ? { left: true } : { right: true }
  }

  const WALL = sensor.cellSize * 0.6
  const OPEN = sensor.cellSize * 1.3

  if (sensor.left > OPEN) {
    turnDir = 'left'
    turnRemaining = Math.PI / 2
    return { left: true }
  }
  if (sensor.front < WALL) {
    turnDir = sensor.left > sensor.right ? 'left' : 'right'
    turnRemaining = Math.PI / 2
    return turnDir === 'left' ? { left: true } : { right: true }
  }
  return { forward: true }
}
`

const RIGHT_HAND_CODE = `// 우수법(오른손 법칙): 좌수법을 좌우 반전한 버전.
let turnRemaining = 0
let turnDir = null

function drive(sensor) {
  if (turnRemaining > 0) {
    turnRemaining -= sensor.turnSpeed * sensor.dt
    return turnDir === 'left' ? { left: true } : { right: true }
  }

  const WALL = sensor.cellSize * 0.6
  const OPEN = sensor.cellSize * 1.3

  if (sensor.right > OPEN) {
    turnDir = 'right'
    turnRemaining = Math.PI / 2
    return { right: true }
  }
  if (sensor.front < WALL) {
    turnDir = sensor.left > sensor.right ? 'left' : 'right'
    turnRemaining = Math.PI / 2
    return turnDir === 'left' ? { left: true } : { right: true }
  }
  return { forward: true }
}
`

const RIGHT_HAND_P_CODE = `// 우수법 + P제어 조향 (8일차: 실물 RC카 main.c의 wall_follow_right_p() 포팅판).
// 원본은 LiDAR 우측 벽까지 거리 오차에 비례해 좌/우 바퀴 PWM을 다르게 줘서(P제어) 부드럽게
// 벽을 따라가고, 우측이 열리면 즉시 우회전, 다 막히면 180도로 탈출한다. 우리 drive(sensor)는
// on/off뿐이라 이 비례 조향을 표현할 수 없었는데, steer(-1~1 연속값)를 추가해 포팅했다.
// 우선순위(원본과 동일): 우측 개방 > 전방 개방(P제어 직진) > 좌측 개방 > 막다른 길(180도 회전).
let turnRemaining = 0
let turnDir = null
// 회전 직후 잠깐 "판단은 쉬고 P제어 조향으로만 전진"하는 시간(초).
// main.c의 auto_forward_until_ms/TURN_EXIT_FORWARD_MS 포팅: 회전이 끝나자마자 다시
// 우/좌회전 여부를 판단하면, 좁은 칸/막다른 길 한가운데서는 아직 코너를 벗어나기 전이라
// 같은 판단이 반복돼 제자리에서 계속 회전만 하는 오실레이션이 생긴다(실제로 이 부분 없이
// 테스트했을 때 막다른 길에서 180도 회전을 끝없이 반복하는 문제가 재현됐다). 이 구간에서도
// P제어 조향은 그대로 적용해야 한다 - 안 그러면 회전 직후 어중간한 각도로 그냥 직진하다가
// 옆벽을 들이받는다(이것도 실제로 재현된 문제였다).
let forwardBurstRemaining = 0

function wallSteer(sensor) {
  // 목표 거리(target = 통로 폭의 절반, 즉 "가운데")와의 오차에 비례해 조향한다.
  // 오차가 양수(벽에서 멀다) -> steer 양수(우회전 쪽으로 휘어 벽에 다가감),
  // 오차가 음수(벽에 너무 가깝다) -> steer 음수(좌회전 쪽으로 휘어 멀어짐).
  const target = sensor.cellSize * 0.5
  const error = sensor.right - target
  const kp = 1 / (sensor.cellSize * 0.6)
  let steer = error * kp
  if (steer > 1) steer = 1
  if (steer < -1) steer = -1
  return steer
}

function drive(sensor) {
  const WALL = sensor.cellSize * 0.6 // 이 이하면 "막힘"
  const OPEN = sensor.cellSize * 0.9 // 이 이상이면 "옆이 열림"

  // 회전을 시작했으면 (커밋한 각도만큼) 다 돌 때까지는 다른 판단을 하지 않는다.
  if (turnRemaining > 0) {
    turnRemaining -= sensor.turnSpeed * sensor.dt
    if (turnRemaining <= 0) forwardBurstRemaining = 0.3
    return turnDir === 'left' ? { left: true } : { right: true }
  }

  // 회전 직후: 코너/막다른 길을 확실히 벗어날 때까지는 새 회전 판단을 미루고,
  // P제어 조향으로만 전진한다. 눈앞에 벽이 다시 가까워지면(WALL 이하) 그만두고
  // 바로 아래 정상 판단 로직으로 넘어간다.
  if (forwardBurstRemaining > 0 && sensor.front > WALL) {
    forwardBurstRemaining -= sensor.dt
    return { forward: true, steer: wallSteer(sensor) }
  }
  forwardBurstRemaining = 0

  // rightForward: 원본의 우전방 대각선 레이(우측 개구부 조기 감지용). 정확한 옆 레이보다
  // 먼저 열린 게 보이면, 그것만으로도 우회전을 커밋한다(early opening).
  const rightOpen = sensor.right > OPEN || sensor.rightForward > sensor.cellSize * 1.1

  if (rightOpen) {
    turnDir = 'right'
    turnRemaining = Math.PI / 2
    return { right: true }
  }

  if (sensor.front > WALL) {
    return { forward: true, steer: wallSteer(sensor) }
  }

  if (sensor.left > OPEN) {
    turnDir = 'left'
    turnRemaining = Math.PI / 2
    return { left: true }
  }

  // 전방/우측/좌측이 모두 막힘 -> 원본의 dead-end 180도 회전(pivot_turn_180)에 해당.
  turnDir = 'left'
  turnRemaining = Math.PI
  return { left: true }
}
`

export const EXAMPLE_ALGORITHMS = [
  { id: 'naive-forward', label: '단순 전진 (베이스라인)', code: NAIVE_FORWARD_CODE },
  { id: 'left-hand', label: '좌수법 (왼손 법칙)', code: LEFT_HAND_CODE },
  { id: 'right-hand', label: '우수법 (오른손 법칙)', code: RIGHT_HAND_CODE },
  { id: 'right-hand-p', label: '우수법 + P제어 (main.c 포팅)', code: RIGHT_HAND_P_CODE },
]

export function getExampleById(id) {
  return EXAMPLE_ALGORITHMS.find((example) => example.id === id) ?? EXAMPLE_ALGORITHMS[0]
}

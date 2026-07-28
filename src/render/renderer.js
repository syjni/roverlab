import { resolveSensorOrigin } from '../car/sensorConfig.js'

/*
 * 캔버스 바닥은 밝은 쿨그레이다(예전에는 다크 네이비였다).
 * 아래 값들은 style.css의 --sim-* 토큰(범례가 같은 색을 쓴다)과 반드시 함께 맞춘다.
 *
 * 왜 CSS 변수를 getComputedStyle로 읽지 않고 하드코딩하는가:
 * 이 모듈은 DOM 없이 ctx만 받아 동작해서 테스트에서 가짜 ctx로 검증할 수 있다. 여기서
 * document를 참조하기 시작하면 그 성질이 깨진다. 대신 위 주석의 "함께 맞춘다" 규칙을 지킨다.
 * (테마 전환을 넣게 되면 그때 색을 인자로 주입받는 형태로 바꾸는 게 맞다.)
 *
 * 전경 6종은 다크 바닥 시절의 팔레트를 그대로 유지한다(한 번 어둡게 재조정했다가 되돌렸다).
 * 예외는 sensorDot 하나 — 예전엔 흰색이었는데 밝은 바닥에서는 완전히 사라진다.
 * 흰 점이라는 인상은 지키되 링(sensorDotRing)을 둘러서 위치를 읽을 수 있게 했다.
 */
const COLORS = {
  background: '#eff3f9',
  wall: '#4a7bff',
  start: '#35c193',
  goal: '#ff8464',
  car: '#f5c451',
  carNose: '#8a6d1a',
  sensor: '#4fd8ef',
  sensorDot: '#ffffff',
  sensorDotRing: '#1d8ba6',
  sensorOrigin: '#1d8ba6',
  sensorOriginSelected: '#f28a0f',
  trail: 'rgba(245, 196, 81, 0.45)',
};

/**
 * 배경 -> 시작/도착 -> 벽 순서로 그린다.
 *
 * 캔버스의 실제 픽셀 크기(해상도)는 main.js가 컨테이너 폭 + devicePixelRatio에 맞춰
 * 별도로 관리한다(레이아웃 개편 이후 미로 컬럼이 넓어지면서, 캔버스를 CSS로만 늘리면
 * 흐릿해지는 문제를 피하기 위함). 이 함수는 캔버스 attribute width/height를 건드리지 않고,
 * ctx에 이미 적용된 변환(main.js가 setTransform으로 설정)을 그대로 써서 항상 "미로 픽셀
 * 좌표계"(maze.pixelWidth x maze.pixelHeight) 기준으로 그린다.
 */
export function renderMaze(ctx, maze) {
  ctx.clearRect(0, 0, maze.pixelWidth, maze.pixelHeight);
  drawBackground(ctx, maze);
  drawMarkers(ctx, maze);
  drawWalls(ctx, maze);
}

function drawBackground(ctx, maze) {
  ctx.fillStyle = COLORS.background;
  ctx.fillRect(0, 0, maze.pixelWidth, maze.pixelHeight);
}

function drawMarkers(ctx, maze) {
  const { cellSize } = maze;
  const pad = Math.round(cellSize * 0.15);

  const startX = maze.start.col * cellSize;
  const startY = maze.start.row * cellSize;
  ctx.fillStyle = COLORS.start;
  ctx.fillRect(startX + pad, startY + pad, cellSize - pad * 2, cellSize - pad * 2);

  const goalX = maze.goal.col * cellSize;
  const goalY = maze.goal.row * cellSize;
  ctx.fillStyle = COLORS.goal;
  ctx.fillRect(goalX + pad, goalY + pad, cellSize - pad * 2, cellSize - pad * 2);
}

/**
 * 각 셀의 N/W 벽만 그리고, 외곽 오른쪽/아래쪽 경계는 마지막 열/행에서만 추가로 그려서
 * 인접 셀이 공유하는 벽을 두 번 그리지 않도록 한다.
 */
function drawWalls(ctx, maze) {
  const { cellSize, rows, cols } = maze;
  ctx.strokeStyle = COLORS.wall;
  // 벽 두께는 cellSize에 비례한다(칸이 촘촘해질수록 - 즉 미로가 커질수록 - 벽도 함께
  // 얇아진다). 기본 연습용 미로(cellSize 60) 기준 3px이던 기존 두께와 정확히 같은 비율(5%)이다.
  ctx.lineWidth = Math.max(1, cellSize * 0.05);
  ctx.lineCap = 'square';

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const cell = maze.getCell(row, col);
      const x = col * cellSize;
      const y = row * cellSize;

      if (cell.N) drawLine(ctx, x, y, x + cellSize, y);
      if (cell.W) drawLine(ctx, x, y, x, y + cellSize);
      if (col === cols - 1 && cell.E) drawLine(ctx, x + cellSize, y, x + cellSize, y + cellSize);
      if (row === rows - 1 && cell.S) drawLine(ctx, x, y + cellSize, x + cellSize, y + cellSize);
    }
  }
}

function drawLine(ctx, x1, y1, x2, y2) {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

/**
 * 차량을 방향 표시가 있는 직사각형으로 그린다 (8일차 개선 #3: 기존 삼각형 대신 실제
 * width/length 비율을 반영한 사각형 차체 + 앞쪽 쐐기로 진행 방향을 표시).
 * car.angle 라디안만큼 회전시켜 그리므로, 렌더러는 각도 계산 방식을 몰라도 된다.
 */
export function renderCar(ctx, car) {
  const { x, y, angle, radius } = car;
  const width = car.width ?? radius * 2;
  const length = car.length ?? width * 1.5;
  const halfW = width / 2;
  const halfL = length / 2;

  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);

  // 차체 몸통
  ctx.fillStyle = COLORS.car;
  ctx.fillRect(-halfL, -halfW, length, width);

  // 앞머리 쐐기 - 진행 방향(+x, 회전 후 화면상 실제 방향)을 한눈에 알 수 있게 한다.
  ctx.fillStyle = COLORS.carNose;
  ctx.beginPath();
  ctx.moveTo(halfL, 0);
  ctx.lineTo(halfL - halfW, -halfW);
  ctx.lineTo(halfL - halfW, halfW);
  ctx.closePath();
  ctx.fill();

  ctx.restore();
}

/**
 * 차량이 지나온 경로(trail)를 옅은 선으로 그린다 (7일차).
 * @param {CanvasRenderingContext2D} ctx
 * @param {Array<{x:number, y:number}>} trail
 * @param {number} [carWidth] 차량 폭(px) - 경로선 굵기를 여기 비례해서 정한다(기본값은
 *   연습용 미로 기준 차폭인 30이라 지정하지 않아도 기존과 동일한 굵기가 나온다).
 */
export function renderTrail(ctx, trail, carWidth = 30) {
  if (!trail || trail.length < 2) return;
  ctx.save();
  ctx.strokeStyle = COLORS.trail;
  ctx.lineWidth = Math.max(1, carWidth * 0.0667);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(trail[0].x, trail[0].y);
  for (let i = 1; i < trail.length; i++) {
    ctx.lineTo(trail[i].x, trail[i].y);
  }
  ctx.stroke();
  ctx.restore();
}

/**
 * 센서 레이(차량 -> 감지된 벽 지점)와 끝점을 그린다 (3일차 시각화).
 * F4(4-12): 꺼진 센서는 sensors[name]이 null이다(computeSensors 참고) - 빔도 끝점도 그리지
 * 않는다("계산도 하지 않는다"는 원칙과 일관되게, 화면에도 아무 흔적을 남기지 않는다).
 * @param {CanvasRenderingContext2D} ctx
 * @param {{x:number, y:number}} car
 * @param {Record<string, {distance:number, endX:number, endY:number}|null>} sensors
 */
export function renderSensors(ctx, car, sensors) {
  // 센서 레이/점 크기도 차폭(car.width - 엔진이 이미 cellSize 비례로 정함)에 맞춰 그려서,
  // 미로가 커져 셀이 작아지면 센서 표시도 함께 작아지도록 한다.
  const width = car.width ?? (car.radius ?? 15) * 2;
  const readings = Object.values(sensors).filter((reading) => reading !== null);

  ctx.save();
  ctx.strokeStyle = COLORS.sensor;
  ctx.lineWidth = Math.max(0.5, width * 0.05);
  ctx.setLineDash([4, 4]);

  for (const reading of readings) {
    drawLine(ctx, reading.originX ?? car.x, reading.originY ?? car.y, reading.endX, reading.endY);
  }

  // 흰 점만 찍으면 밝은 쿨그레이 바닥에서 사라진다(대비 1.2:1). 짙은 시안 링을 둘러서
  // 배경 위에서도, 겹쳐 그려지는 벽선 위에서도 끝점 위치가 읽히게 한다.
  ctx.setLineDash([]);
  ctx.fillStyle = COLORS.sensorDot;
  ctx.strokeStyle = COLORS.sensorDotRing;
  const dotRadius = Math.max(1, width * 0.1);
  ctx.lineWidth = Math.max(0.75, dotRadius * 0.45);
  for (const reading of readings) {
    ctx.beginPath();
    ctx.arc(reading.endX, reading.endY, dotRadius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * 차체 위의 센서 장착점을 그린다. 평소에는 활성 센서만 작게 표시하고, 위치 조정 중에는
 * 비활성 센서도 표시하며 선택한 센서를 큰 주황색 손잡이로 강조한다.
 */
export function renderSensorOrigins(ctx, car, sensorConfig, {
  editing = false,
  selectedSensor = 'front',
} = {}) {
  if (!sensorConfig) return
  const entries = Object.entries(sensorConfig)
    .filter(([, entry]) => editing || entry.enabled)
    .sort(([name]) => (name === selectedSensor ? 1 : -1))
  const width = car.width ?? (car.radius ?? 15) * 2

  ctx.save()
  for (const [name, entry] of entries) {
    const { x, y } = resolveSensorOrigin(car, entry.offsetX, entry.offsetY)
    const selected = editing && name === selectedSensor
    const radius = selected ? Math.max(5, width * 0.2) : Math.max(2.5, width * 0.09)
    ctx.beginPath()
    ctx.arc(x, y, radius, 0, Math.PI * 2)
    ctx.fillStyle = selected ? COLORS.sensorOriginSelected : COLORS.sensorDot
    ctx.strokeStyle = selected ? '#9a5200' : COLORS.sensorOrigin
    ctx.lineWidth = selected ? Math.max(2, width * 0.07) : Math.max(1, width * 0.04)
    ctx.fill()
    ctx.stroke()
  }
  ctx.restore()
}

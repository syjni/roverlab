import { resolveSensorOrigin } from '../car/sensorConfig.js'

/*
 * 캔버스는 Soft Pixel Robotics Lab의 흰 그래프페이퍼 보드처럼 그린다.
 * 아래 값들은 style.css의 --sim-* 토큰(범례가 같은 색을 쓴다)과 반드시 함께 맞춘다.
 *
 * 왜 CSS 변수를 getComputedStyle로 읽지 않고 하드코딩하는가:
 * 이 모듈은 DOM 없이 ctx만 받아 동작해서 테스트에서 가짜 ctx로 검증할 수 있다. 여기서
 * document를 참조하기 시작하면 그 성질이 깨진다. 대신 위 주석의 "함께 맞춘다" 규칙을 지킨다.
 * (테마 전환을 넣게 되면 그때 색을 인자로 주입받는 형태로 바꾸는 게 맞다.)
 *
 * 벽은 검정, 로버는 라벤더, 센서는 시안으로 고정하고 시작·도착 상태에만 라임과
 * 마젠타를 제한적으로 써서 대시보드의 의미 기반 팔레트와 맞춘다.
 */
const COLORS = {
  background: '#ffffff',
  grid: 'rgba(10, 10, 10, 0.085)',
  wall: '#0a0a0a',
  start: '#d0ff00',
  startSoft: '#efffc0',
  goal: '#ff3bbf',
  goalSoft: '#ffe2f7',
  car: '#d0a0ff',
  carLight: '#e4c8ff',
  carDark: '#0a0a0a',
  carGlass: '#a0e0ff',
  tire: '#0a0a0a',
  sensor: '#5bcff5',
  sensorDot: '#ffffff',
  sensorDotRing: '#0a0a0a',
  sensorOrigin: '#5bcff5',
  sensorOriginSelected: '#ff3bbf',
  trail: 'rgba(255, 59, 191, 0.38)',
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

  // 벽이 없는 공간에도 실험 노트 같은 셀 구조가 읽히도록 얇은 격자를 깐다.
  ctx.save();
  ctx.strokeStyle = COLORS.grid;
  ctx.lineWidth = Math.max(0.75, maze.cellSize * 0.014);
  for (let col = 1; col < maze.cols; col++) {
    const x = col * maze.cellSize;
    drawLine(ctx, x, 0, x, maze.pixelHeight);
  }
  for (let row = 1; row < maze.rows; row++) {
    const y = row * maze.cellSize;
    drawLine(ctx, 0, y, maze.pixelWidth, y);
  }
  ctx.restore();
}

function drawMarkers(ctx, maze) {
  const { cellSize } = maze;
  const pad = Math.max(2, cellSize * 0.12);
  const tileSize = cellSize - pad * 2;

  const startX = maze.start.col * cellSize;
  const startY = maze.start.row * cellSize;
  drawMarkerTile(ctx, startX + pad, startY + pad, tileSize, COLORS.startSoft, COLORS.start);
  const startDot = Math.max(3, cellSize * 0.18);
  ctx.fillStyle = COLORS.start;
  ctx.fillRect(
    startX + (cellSize - startDot) / 2,
    startY + (cellSize - startDot) / 2,
    startDot,
    startDot,
  );

  const goalX = maze.goal.col * cellSize;
  const goalY = maze.goal.row * cellSize;
  drawMarkerTile(ctx, goalX + pad, goalY + pad, tileSize, COLORS.goalSoft, COLORS.goal);
  const goalCx = goalX + cellSize / 2;
  const goalCy = goalY + cellSize / 2;
  const goalSize = Math.max(5, cellSize * 0.28);
  ctx.fillStyle = COLORS.sensorDot;
  ctx.strokeStyle = COLORS.goal;
  ctx.lineWidth = Math.max(1, cellSize * 0.045);
  ctx.fillRect(goalCx - goalSize / 2, goalCy - goalSize / 2, goalSize, goalSize);
  ctx.strokeRect(goalCx - goalSize / 2, goalCy - goalSize / 2, goalSize, goalSize);
  const goalCore = Math.max(2, cellSize * 0.08);
  ctx.fillStyle = COLORS.goal;
  ctx.fillRect(goalCx - goalCore / 2, goalCy - goalCore / 2, goalCore, goalCore);
}

function drawMarkerTile(ctx, x, y, size, fill, stroke) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, size, size);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = Math.max(1.5, size * 0.055);
  ctx.stroke();
  ctx.restore();
}

/**
 * 각 셀의 N/W 벽만 그리고, 외곽 오른쪽/아래쪽 경계는 마지막 열/행에서만 추가로 그려서
 * 인접 셀이 공유하는 벽을 두 번 그리지 않도록 한다.
 */
function drawWalls(ctx, maze) {
  const { cellSize } = maze;
  const wallWidth = Math.max(2, cellSize * 0.072);

  ctx.save();
  ctx.lineJoin = 'miter';
  ctx.lineCap = 'square';

  ctx.strokeStyle = COLORS.wall;
  ctx.lineWidth = wallWidth;
  traceWalls(ctx, maze);
  ctx.stroke();
  ctx.restore();
}

function traceWalls(ctx, maze) {
  const { cellSize, rows, cols } = maze;
  ctx.beginPath();
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const cell = maze.getCell(row, col);
      const x = col * cellSize;
      const y = row * cellSize;

      if (cell.N) traceLine(ctx, x, y, x + cellSize, y);
      if (cell.W) traceLine(ctx, x, y, x, y + cellSize);
      if (col === cols - 1 && cell.E) traceLine(ctx, x + cellSize, y, x + cellSize, y + cellSize);
      if (row === rows - 1 && cell.S) traceLine(ctx, x, y + cellSize, x + cellSize, y + cellSize);
    }
  }
}

function traceLine(ctx, x1, y1, x2, y2) {
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
}

function drawLine(ctx, x1, y1, x2, y2) {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

/**
 * 차량을 작은 RC 로버 실루엣으로 그린다. 실제 width/length 충돌 크기 안에서
 * 바퀴·차체·유리 캐노피·전조등을 분리해, 크기가 작아도 방향과 차량 형태가 읽히게 한다.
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

  // 한 칸 어긋난 하드 섀도로 로버를 미로 보드 위에서 분리한다.
  ctx.fillStyle = 'rgba(10, 10, 10, 0.2)';
  ctx.fillRect(
    -halfL * 0.77 + Math.max(2, width * 0.08),
    -halfW * 0.72 + Math.max(2, width * 0.08),
    length * 0.86,
    width * 0.72,
  );

  // 네 개의 고무 바퀴
  const wheelLength = Math.max(2, length * 0.2);
  const wheelWidth = Math.max(1.5, width * 0.22);
  for (const wheelX of [-halfL * 0.48, halfL * 0.48]) {
    for (const wheelY of [-halfW * 0.82, halfW * 0.82]) {
      roundedRectPath(
        ctx,
        wheelX - wheelLength / 2,
        wheelY - wheelWidth / 2,
        wheelLength,
        wheelWidth,
        0,
      );
      ctx.fillStyle = COLORS.tire;
      ctx.fill();
    }
  }

  // 차체 몸통
  const bodyX = -halfL * 0.86;
  const bodyY = -halfW * 0.72;
  const bodyLength = length * 0.86;
  const bodyWidth = width * 0.72;
  roundedRectPath(ctx, bodyX, bodyY, bodyLength, bodyWidth, 0);
  ctx.fillStyle = COLORS.car;
  ctx.fill();
  ctx.strokeStyle = COLORS.carDark;
  ctx.lineWidth = Math.max(1.2, width * 0.055);
  ctx.stroke();

  // 정사각 돌출부가 +x 진행 방향을 알려준다.
  const bumperWidth = Math.max(2, length * 0.12);
  const bumperHeight = width * 0.42;
  ctx.fillStyle = COLORS.car;
  ctx.fillRect(halfL * 0.72, -bumperHeight / 2, bumperWidth, bumperHeight);
  ctx.strokeStyle = COLORS.carDark;
  ctx.strokeRect(halfL * 0.72, -bumperHeight / 2, bumperWidth, bumperHeight);

  // 하늘색 캐노피
  const cabinX = -halfL * 0.24;
  const cabinY = -halfW * 0.47;
  const cabinLength = length * 0.34;
  const cabinWidth = width * 0.47;
  roundedRectPath(ctx, cabinX, cabinY, cabinLength, cabinWidth, 0);
  ctx.fillStyle = COLORS.carGlass;
  ctx.fill();
  ctx.strokeStyle = COLORS.carDark;
  ctx.lineWidth = Math.max(0.8, width * 0.035);
  ctx.stroke();

  // 전조등과 후미등도 원 대신 작은 픽셀로 표시한다.
  const lampSize = Math.max(1.5, width * 0.1);
  for (const lampY of [-halfW * 0.32, halfW * 0.32]) {
    ctx.fillStyle = '#d0ff00';
    ctx.fillRect(halfL * 0.7, lampY - lampSize / 2, lampSize, lampSize);
    ctx.fillStyle = '#ff3bbf';
    ctx.fillRect(-halfL * 0.76, lampY - lampSize * 0.4, lampSize * 0.8, lampSize * 0.8);
  }

  // 차체 중앙의 짧은 방향 표시
  ctx.strokeStyle = COLORS.carDark;
  ctx.lineWidth = Math.max(1, width * 0.055);
  ctx.lineCap = 'square';
  ctx.beginPath();
  ctx.moveTo(halfL * 0.16, 0);
  ctx.lineTo(halfL * 0.48, 0);
  ctx.stroke();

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
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.78)';
  ctx.lineWidth = Math.max(2, carWidth * 0.14);
  ctx.lineJoin = 'miter';
  ctx.lineCap = 'square';
  ctx.beginPath();
  ctx.moveTo(trail[0].x, trail[0].y);
  for (let i = 1; i < trail.length; i++) {
    ctx.lineTo(trail[i].x, trail[i].y);
  }
  ctx.stroke();

  ctx.strokeStyle = COLORS.trail;
  ctx.lineWidth = Math.max(1.2, carWidth * 0.075);
  ctx.lineJoin = 'miter';
  ctx.lineCap = 'square';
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
  // 넓은 반투명 선 위에 선명한 점선을 겹쳐, 밝은 미로에서도 빔이 맑게 떠 보이게 한다.
  ctx.strokeStyle = 'rgba(91, 207, 245, 0.16)';
  ctx.lineWidth = Math.max(2, width * 0.14);
  ctx.setLineDash([]);
  ctx.lineCap = 'square';
  for (const reading of readings) {
    drawLine(ctx, reading.originX ?? car.x, reading.originY ?? car.y, reading.endX, reading.endY);
  }

  ctx.strokeStyle = COLORS.sensor;
  ctx.lineWidth = Math.max(0.8, width * 0.045);
  const dash = Math.max(2, width * 0.13);
  ctx.setLineDash([dash, dash * 0.72]);
  for (const reading of readings) {
    drawLine(ctx, reading.originX ?? car.x, reading.originY ?? car.y, reading.endX, reading.endY);
  }

  // 끝점은 작은 정사각 픽셀로 그려 밝은 바닥과 검은 벽 모두에서 읽히게 한다.
  ctx.setLineDash([]);
  ctx.fillStyle = COLORS.sensorDot;
  ctx.strokeStyle = COLORS.sensorDotRing;
  const dotRadius = Math.max(1, width * 0.1);
  ctx.lineWidth = Math.max(0.75, dotRadius * 0.45);
  for (const reading of readings) {
    ctx.save();
    ctx.fillRect(reading.endX - dotRadius, reading.endY - dotRadius, dotRadius * 2, dotRadius * 2);
    ctx.strokeRect(reading.endX - dotRadius, reading.endY - dotRadius, dotRadius * 2, dotRadius * 2);
    ctx.restore();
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

function roundedRectPath(ctx, x, y, width, height, radius) {
  const safeRadius = Math.max(0, Math.min(radius, Math.abs(width) / 2, Math.abs(height) / 2));
  ctx.beginPath();
  ctx.moveTo(x + safeRadius, y);
  ctx.lineTo(x + width - safeRadius, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + safeRadius);
  ctx.lineTo(x + width, y + height - safeRadius);
  ctx.quadraticCurveTo(x + width, y + height, x + width - safeRadius, y + height);
  ctx.lineTo(x + safeRadius, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - safeRadius);
  ctx.lineTo(x, y + safeRadius);
  ctx.quadraticCurveTo(x, y, x + safeRadius, y);
  ctx.closePath();
}

import { resolveSensorOrigin } from '../car/sensorConfig.js'

/*
 * 캔버스는 Meadow 팔레트의 밝은 유리 트레이처럼 그린다.
 * 아래 값들은 style.css의 --sim-* 토큰(범례가 같은 색을 쓴다)과 반드시 함께 맞춘다.
 *
 * 왜 CSS 변수를 getComputedStyle로 읽지 않고 하드코딩하는가:
 * 이 모듈은 DOM 없이 ctx만 받아 동작해서 테스트에서 가짜 ctx로 검증할 수 있다. 여기서
 * document를 참조하기 시작하면 그 성질이 깨진다. 대신 위 주석의 "함께 맞춘다" 규칙을 지킨다.
 * (테마 전환을 넣게 되면 그때 색을 인자로 주입받는 형태로 바꾸는 게 맞다.)
 *
 * 나비 사진에서 가져온 하늘색·오렌지·연분홍·노랑·초록을 데이터 역할별로 제한해 쓴다.
 * 벽은 딥 포레스트, 로버는 오렌지, 센서는 하늘색으로 고정해 기능 구분도 유지한다.
 */
const COLORS = {
  background: '#f8faf6',
  backgroundEnd: '#eef6f2',
  grid: 'rgba(34, 48, 42, 0.045)',
  wall: '#2d463a',
  wallEdge: 'rgba(255, 255, 255, 0.88)',
  start: '#49a91b',
  startSoft: '#e4f4dc',
  goal: '#ff9208',
  goalSoft: '#f4dcd5',
  car: '#ff9208',
  carLight: '#ffd85a',
  carDark: '#8e4f08',
  carGlass: '#8bc9e3',
  tire: '#263b32',
  sensor: '#65b8dc',
  sensorDot: '#ffffff',
  sensorDotRing: '#2383a7',
  sensorOrigin: '#2383a7',
  sensorOriginSelected: '#ff9208',
  trail: 'rgba(255, 146, 8, 0.34)',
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
  const gradient = typeof ctx.createLinearGradient === 'function'
    ? ctx.createLinearGradient(0, 0, maze.pixelWidth, maze.pixelHeight)
    : null;
  if (gradient) {
    gradient.addColorStop(0, '#ffffff');
    gradient.addColorStop(0.48, COLORS.background);
    gradient.addColorStop(1, COLORS.backgroundEnd);
  }
  ctx.fillStyle = gradient ?? COLORS.background;
  ctx.fillRect(0, 0, maze.pixelWidth, maze.pixelHeight);

  // 벽이 없는 공간도 셀 구조가 느껴지도록 매우 옅은 유리 격자를 깐다.
  ctx.save();
  ctx.strokeStyle = COLORS.grid;
  ctx.lineWidth = Math.max(0.5, maze.cellSize * 0.012);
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
  const pad = Math.max(2, cellSize * 0.14);
  const tileSize = cellSize - pad * 2;
  const radius = Math.max(2, cellSize * 0.18);

  const startX = maze.start.col * cellSize;
  const startY = maze.start.row * cellSize;
  drawMarkerTile(ctx, startX + pad, startY + pad, tileSize, radius, COLORS.startSoft, COLORS.start);
  ctx.beginPath();
  ctx.arc(startX + cellSize / 2, startY + cellSize / 2, Math.max(1.5, cellSize * 0.1), 0, Math.PI * 2);
  ctx.fillStyle = COLORS.start;
  ctx.fill();

  const goalX = maze.goal.col * cellSize;
  const goalY = maze.goal.row * cellSize;
  drawMarkerTile(ctx, goalX + pad, goalY + pad, tileSize, radius, COLORS.goalSoft, COLORS.goal);
  const goalCx = goalX + cellSize / 2;
  const goalCy = goalY + cellSize / 2;
  ctx.beginPath();
  ctx.arc(goalCx, goalCy, Math.max(2, cellSize * 0.13), 0, Math.PI * 2);
  ctx.fillStyle = COLORS.sensorDot;
  ctx.fill();
  ctx.strokeStyle = COLORS.goal;
  ctx.lineWidth = Math.max(1, cellSize * 0.045);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(goalCx, goalCy, Math.max(0.9, cellSize * 0.045), 0, Math.PI * 2);
  ctx.fillStyle = COLORS.goal;
  ctx.fill();
}

function drawMarkerTile(ctx, x, y, size, radius, fill, stroke) {
  ctx.save();
  roundedRectPath(ctx, x, y, size, size, radius);
  ctx.fillStyle = fill;
  ctx.shadowColor = 'rgba(34, 48, 42, 0.12)';
  ctx.shadowBlur = Math.max(2, size * 0.16);
  ctx.shadowOffsetY = Math.max(1, size * 0.05);
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = stroke;
  ctx.lineWidth = Math.max(1, size * 0.045);
  ctx.stroke();
  ctx.restore();
}

/**
 * 각 셀의 N/W 벽만 그리고, 외곽 오른쪽/아래쪽 경계는 마지막 열/행에서만 추가로 그려서
 * 인접 셀이 공유하는 벽을 두 번 그리지 않도록 한다.
 */
function drawWalls(ctx, maze) {
  const { cellSize } = maze;
  const wallWidth = Math.max(1.35, cellSize * 0.065);

  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // 밝은 가장자리를 먼저 깔아 벽이 유리 보드 위에 얹힌 레일처럼 보이게 한다.
  ctx.strokeStyle = COLORS.wallEdge;
  ctx.lineWidth = wallWidth + Math.max(1.5, cellSize * 0.04);
  traceWalls(ctx, maze);
  ctx.stroke();

  ctx.strokeStyle = COLORS.wall;
  ctx.lineWidth = wallWidth;
  ctx.shadowColor = 'rgba(34, 48, 42, 0.24)';
  ctx.shadowBlur = Math.max(1.5, cellSize * 0.07);
  ctx.shadowOffsetY = Math.max(0.5, cellSize * 0.025);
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

  // 바닥 그림자
  ctx.save();
  ctx.scale(1, 0.55);
  ctx.beginPath();
  ctx.ellipse(0, halfW * 0.34, halfL * 0.9, halfW * 0.96, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(34, 48, 42, 0.20)';
  ctx.shadowColor = 'rgba(34, 48, 42, 0.24)';
  ctx.shadowBlur = Math.max(2, width * 0.18);
  ctx.fill();
  ctx.restore();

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
        wheelWidth * 0.42,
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
  const bodyGradient = typeof ctx.createLinearGradient === 'function'
    ? ctx.createLinearGradient(0, bodyY, 0, bodyY + bodyWidth)
    : null;
  if (bodyGradient) {
    bodyGradient.addColorStop(0, COLORS.carLight);
    bodyGradient.addColorStop(0.44, COLORS.car);
    bodyGradient.addColorStop(1, '#db7105');
  }
  roundedRectPath(ctx, bodyX, bodyY, bodyLength, bodyWidth, Math.max(2, width * 0.18));
  ctx.fillStyle = bodyGradient ?? COLORS.car;
  ctx.shadowColor = 'rgba(142, 79, 8, 0.28)';
  ctx.shadowBlur = Math.max(1.5, width * 0.12);
  ctx.shadowOffsetY = Math.max(0.5, width * 0.04);
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.78)';
  ctx.lineWidth = Math.max(0.8, width * 0.035);
  ctx.stroke();

  // 앞 범퍼: +x가 진행 방향임을 실루엣 자체로 알려준다.
  ctx.beginPath();
  ctx.moveTo(halfL * 0.98, 0);
  ctx.lineTo(halfL * 0.69, -halfW * 0.58);
  ctx.lineTo(halfL * 0.69, halfW * 0.58);
  ctx.closePath();
  ctx.fillStyle = COLORS.car;
  ctx.fill();

  // 하늘색 캐노피
  const cabinX = -halfL * 0.24;
  const cabinY = -halfW * 0.47;
  const cabinLength = length * 0.34;
  const cabinWidth = width * 0.47;
  roundedRectPath(ctx, cabinX, cabinY, cabinLength, cabinWidth, Math.max(1.5, width * 0.13));
  ctx.fillStyle = COLORS.carGlass;
  ctx.globalAlpha = 0.92;
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.82)';
  ctx.lineWidth = Math.max(0.7, width * 0.03);
  ctx.stroke();

  // 전조등과 후미등
  const lampRadius = Math.max(0.7, width * 0.055);
  for (const lampY of [-halfW * 0.32, halfW * 0.32]) {
    ctx.beginPath();
    ctx.arc(halfL * 0.76, lampY, lampRadius, 0, Math.PI * 2);
    ctx.fillStyle = '#ffe100';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(-halfL * 0.72, lampY, lampRadius * 0.78, 0, Math.PI * 2);
    ctx.fillStyle = '#e76f5a';
    ctx.fill();
  }

  // 차체 중앙의 짧은 방향 표시
  ctx.strokeStyle = COLORS.carDark;
  ctx.lineWidth = Math.max(1, width * 0.055);
  ctx.lineCap = 'round';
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
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.74)';
  ctx.lineWidth = Math.max(2, carWidth * 0.14);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(trail[0].x, trail[0].y);
  for (let i = 1; i < trail.length; i++) {
    ctx.lineTo(trail[i].x, trail[i].y);
  }
  ctx.stroke();

  ctx.strokeStyle = COLORS.trail;
  ctx.lineWidth = Math.max(1.2, carWidth * 0.075);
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
  // 넓은 반투명 선 위에 선명한 점선을 겹쳐, 밝은 미로에서도 빔이 맑게 떠 보이게 한다.
  ctx.strokeStyle = 'rgba(101, 184, 220, 0.16)';
  ctx.lineWidth = Math.max(2, width * 0.14);
  ctx.setLineDash([]);
  ctx.lineCap = 'round';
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

  // 흰 점만 찍으면 밝은 쿨그레이 바닥에서 사라진다(대비 1.2:1). 짙은 시안 링을 둘러서
  // 배경 위에서도, 겹쳐 그려지는 벽선 위에서도 끝점 위치가 읽히게 한다.
  ctx.setLineDash([]);
  ctx.fillStyle = COLORS.sensorDot;
  ctx.strokeStyle = COLORS.sensorDotRing;
  const dotRadius = Math.max(1, width * 0.1);
  ctx.lineWidth = Math.max(0.75, dotRadius * 0.45);
  for (const reading of readings) {
    ctx.save();
    ctx.shadowColor = 'rgba(101, 184, 220, 0.72)';
    ctx.shadowBlur = Math.max(2, dotRadius * 2.4);
    ctx.beginPath();
    ctx.arc(reading.endX, reading.endY, dotRadius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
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

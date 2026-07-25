/*
 * 캔버스는 UI에서 유일하게 "다크 네이비"인 집중 표면이다.
 * 아래 값들은 style.css의 --sim-* 토큰(범례가 같은 색을 쓴다)과 반드시 함께 맞춘다.
 */
const COLORS = {
  background: '#151b34',
  wall: '#4a7bff',
  start: '#35c193',
  goal: '#ff8464',
  car: '#f5c451',
  carNose: '#8a6d1a',
  sensor: '#4fd8ef',
  sensorDot: '#ffffff',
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
 * @param {CanvasRenderingContext2D} ctx
 * @param {{x:number, y:number}} car
 * @param {Record<string, {distance:number, endX:number, endY:number}>} sensors
 */
export function renderSensors(ctx, car, sensors) {
  // 센서 레이/점 크기도 차폭(car.width - 엔진이 이미 cellSize 비례로 정함)에 맞춰 그려서,
  // 미로가 커져 셀이 작아지면 센서 표시도 함께 작아지도록 한다.
  const width = car.width ?? (car.radius ?? 15) * 2;
  ctx.save();
  ctx.strokeStyle = COLORS.sensor;
  ctx.lineWidth = Math.max(0.5, width * 0.05);
  ctx.setLineDash([4, 4]);

  for (const reading of Object.values(sensors)) {
    drawLine(ctx, car.x, car.y, reading.endX, reading.endY);
  }

  ctx.setLineDash([]);
  ctx.fillStyle = COLORS.sensorDot;
  const dotRadius = Math.max(1, width * 0.1);
  for (const reading of Object.values(sensors)) {
    ctx.beginPath();
    ctx.arc(reading.endX, reading.endY, dotRadius, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

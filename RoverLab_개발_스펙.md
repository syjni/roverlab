# RoverLab 개발 스펙

> **Build your rover. Test your logic. Escape the maze.**
> 미로를 탐색하는 로버(Rover) + 알고리즘을 실험하는 연구실(Lab). 장난감 RC카 조종 게임이 아니라, 자율주행 알고리즘과 센서 설정을 바꿔가며 실험하는 **교육용·개발자용 로봇 실험실**을 지향한다.

이 문서는 기존 "미로 주행 시뮬레이터"(vanilla JS + Vite) 코드베이스를 기반으로 RoverLab을 확장 개발하기 위한 상세 스펙이다. 1단계는 브라우저 전용(로그인/서버 없음)으로 진행하고, 이후 백엔드를 붙이기 쉬운 구조로 설계한다.

---

## 0. 현재 코드베이스 분석

리팩터링 계획을 세우기 전에, 지금 있는 코드가 실제로 무엇을 하는지부터 정리한다. 결론부터 말하면: **물리/미로/센서/알고리즘 실행 로직은 이미 파일 단위로 잘 분리되어 있고, 문제는 `main.js` 한 파일에 "시뮬레이션 루프 + 화면 상태 + DOM 이벤트 배선 + 렌더링 호출 + 캔버스 DPI 계산 + 코드 하이라이팅"이 전부 뭉쳐 있다는 점**이다. 즉 도메인 로직 자체의 결합도는 낮고, UI 글루 코드(main.js)의 책임이 과도하게 넓다.

| 파일 | 역할 |
|---|---|
| `src/car/Car.js` | 차량 물리(가속/마찰/회전/differential drive). 바닥 재질·모터 슬라이더 배율을 반영해 유효 물리값을 재계산 |
| `src/car/collision.js` | 원/캡슐 vs 벽 선분 충돌 판정 (`checkCollision`, `checkCarCollision`) |
| `src/car/sensors.js` | 5방향(front/left/right/rightForward/rear) 레이캐스팅 거리 센서 |
| `src/car/driveContract.js` | `drive(sensor)` 반환값 검증·정규화 |
| `src/car/manualControl.js` | 키보드 입력 → Car.integrate 입력 변환 (수동 조작용 회전 감쇠 포함) |
| `src/car/carRatioOptions.js` / `floorMaterials.js` | 차체 비율/바닥 재질 프리셋 데이터 |
| `src/maze/Maze.js` | 미로 그리드 데이터 구조 (`grid[row][col] = {N,E,S,W}`), 벽 제거 API |
| `src/maze/generateMaze.js` | DFS 미로 생성 + braiding(막다른 길 일부 개방) |
| `src/maze/presetMazes.js` / `mazeCatalog.js` | 프리셋/랜덤 크기 카탈로그 |
| `src/maze/startFacing.js` | 시작 셀에서 열린 방향으로 초기 각도 결정 |
| `src/maze/wallSegments.js` | 미로 벽을 선분 목록으로 변환 (충돌/센서 공용) |
| `src/game/RunManager.js` | 완주/충돌/시간초과 상태머신, 이지/하드 모드 분기 |
| `src/worker/driveCode.js` | 사용자 코드 문자열에서 `drive` 함수 추출 (`new Function`) |
| `src/worker/driveWorker.js` / `workerProtocol.js` | Web Worker 안에서 사용자 코드 격리 실행 (무한루프 방어) |
| `src/worker/driveRunner.js` | 메인 스레드에서 Worker 통신(타임아웃/재시작) 관리 |
| `src/examples/exampleAlgorithms.js` | 예제 알고리즘 4종 (단순 전진/좌수법/우수법/우수법+P제어) |
| `src/input/keyboard.js` | 방향키/WASD 입력 상태 추적 |
| `src/render/renderer.js` | 캔버스 그리기 함수(미로/차량/센서/경로) - 순수 함수, DOM 상태 없음 |
| `src/main.js` | **(문제 지점)** DOM 조회, 이벤트 배선, `frame()` 게임 루프, 캔버스 리사이즈, Prism 하이라이트, 전역 상태(maze/car/runManager/trail 등)를 전부 소유 |
| `tests/*.test.mjs` | Node `--test` 기반 단위/통합 테스트 84개 (물리/미로/센서/드라이브 파이프라인/RunManager 모드) |

**정리:** `car/`, `maze/`, `game/`, `worker/`, `render/`는 이미 DOM에 의존하지 않는 순수 로직이라 그대로 재사용한다. 리팩터링의 초점은 `main.js`를 쪼개는 것 하나다.

---

## 1. MVP에서 반드시 구현할 기능 (1단계, 브라우저 전용)

| # | 기능 | 현재 상태 | 1단계에서 할 일 |
|---|---|---|---|
| 1 | 미로 생성/수정 | 프리셋 3종 + 랜덤(DFS) 생성만 있음. **수동 편집 불가** | 캔버스 클릭으로 벽 토글, 시작/도착 셀 지정하는 **미로 에디터** 신규 구현 |
| 2 | 미로에 RC카 배치·주행 시작 | 있음 (이지/하드 모드 포함) | 유지 |
| 3 | 센서 값 시각 확인 | 있음 (센서 레이 렌더링 + 텍스트 HUD 3개) | 숫자 HUD를 5개 센서 전부로 확장 + 값 추이를 보여주는 미니 로그 |
| 4 | 벽따라가기/장애물회피/좌우수법 알고리즘 선택·수정 | 좌수법/우수법/단순전진/우수법+P제어 4종 있음. "장애물 회피"류 예제는 없음 | 반응형 장애물 회피 예제 1종 추가, 코드 에디터로 즉시 수정 가능(이미 가능) |
| 5 | 이동 경로 + 센서 데이터 실시간 표시 | 경로(trail) 렌더링 있음 | 유지 + 센서 HUD 강화(#3과 연동) |
| 6 | 완주시간/충돌횟수/이동거리/회전수 분석 | 완주시간만 있음. **충돌횟수/이동거리/회전수는 없음** | `RunMetrics` 신규 구현 (아래 3장) |
| 7 | 알고리즘 간 결과 비교 | 없음 | 같은 미로에서 순차 실행한 결과를 저장해 표로 비교하는 **비교 뷰** 신규 구현 |

## 2. 나중에 추가할 기능 (2단계 이후 · 백엔드 필요)

- 회원가입/로그인, 실행 결과 서버 영구 저장 및 기기 간 동기화
- 실험 결과 공유 링크(퍼머링크), 커뮤니티 알고리즘 공유/포크
- 여러 알고리즘을 **동시에** 나란히 달리는 레이스 뷰(캔버스 다중 인스턴스)
- 움직이는(동적) 장애물이 있는 미로
- 리더보드, 랭킹, 알고리즘 성능 히스토리 그래프
- 3D/등각 렌더링 업그레이드, 모바일 대응 강화

1단계의 `RunHistoryStore`, `AlgorithmSlot` 등은 이 로드맵을 염두에 두고 **인터페이스와 구현을 분리**해 설계한다(6장 참고).

---

## 3. 화면(페이지)·UI 구성

라우팅 라이브러리를 새로 들이지 않고, Vite의 멀티 페이지(entry point) 기능으로 화면을 나눈다. 페이지 간 이동이 잦지 않은 도구형 제품이라 SPA 라우터는 과설계로 판단.

### 3-1. 시뮬레이터 워크스페이스 (`index.html`, 기존 확장)

지금 레이아웃(상단 툴바 + 코드 30 : 미로 70 + 접이식 설정 패널)을 유지하되:

- 헤더 아래에 **히어로 배너**(RoverLab 로고/워드마크 + 태그라인 "Build your rover. Test your logic. Escape the maze." + 짧은 한 줄 설명)를 추가해 브랜드 톤을 세운다. 다크 계열 배경 + 모노스페이스 포인트로 "로봇 실험실" 느낌을 준다(장난감 게임 톤 배제).
- 미로 설정 패널에 **"편집 모드"** 토글 버튼 추가 → 켜면 캔버스가 편집 커서로 바뀌고 클릭한 셀 경계의 벽을 토글. 시작/도착 셀은 Shift+클릭 등으로 재지정.
- 센서 HUD를 5개 항목(front/left/right/rightForward/rear)으로 확장하고, 최근 N프레임의 값을 스파크라인처럼 작게 표시(선택).
- 주행 결과 패널에 시간 외 **충돌횟수 / 이동거리 / 회전수**를 같이 표시.
- 코드 패널 상단에 **"비교에 추가"** 버튼 → 현재 알고리즘 + 방금 주행 결과를 비교 뷰로 보낸다.

### 3-2. 비교 뷰 (`compare.html`, 신규)

- 좌측: 저장된 실행 결과 목록(알고리즘 이름, 미로, 상태, 시간) 체크박스로 다중 선택
- 우측: 선택 항목을 표로 비교(완주시간/충돌횟수/이동거리/회전수/상태) + 막대 차트(선택, Canvas로 직접 그리거나 텍스트 막대로 대체 가능해 외부 차트 라이브러리 없이도 구현 가능)
- 같은 미로 조건인지 한눈에 보이도록 미로 썸네일(작은 캔버스 렌더링) 표시
- "시뮬레이터로 돌아가기" 링크

### 3-3. (1단계 범위 밖) 랜딩 전용 페이지

지금은 시뮬레이터 워크스페이스 상단 히어로 배너로 브랜드 소개를 대신한다. 실제 마케팅 랜딩(별도 `landing.html`)은 사용자 유입 채널이 생긴 뒤(2단계) 분리한다.

---

## 4. 시뮬레이션 상태 및 데이터 구조

### 4-1. 실행 중 상태 (메모리, 엔진 인스턴스가 소유)

```js
// SimulationEngine이 들고 있는 한 세션의 상태
{
  maze,          // Maze 인스턴스
  car,           // Car 인스턴스
  runManager,    // RunManager 인스턴스 (상태머신: idle/running/finished/crashed/timeout)
  runMode,       // 'easy' | 'hard'
  trail,         // {x:number, y:number}[] - 경로
  metrics,       // RunMetrics 인스턴스 (아래 참고)
}
```

### 4-2. RunMetrics (신규, 2장 #6 대응)

매 프레임 `SimulationEngine.tick()`이 갱신하는 순수 데이터 객체. 렌더링/DOM에 의존하지 않으므로 단위 테스트로 고정 시나리오 값을 검증하기 쉽다.

```js
{
  distanceTraveled: 0,   // px. 충돌하지 않고 실제로 이동한 프레임마다 hypot(dx,dy) 누적
  collisionCount: 0,     // 충돌 "이벤트" 수 - 벽에 닿은 프레임 수가 아니라
                          // collided가 false→true로 바뀌는 상승 엣지만 센다(같은 충돌에 붙어있는 동안 중복 카운트 방지)
  turnCount: 0,          // 등가 90도 회전 횟수 = 누적 |Δangle| / (π/2)
                          // (연속 조향(steer)도 자연히 반영되도록 각도 변화량 누적 방식 사용)
}
```

### 4-3. 직렬화 미로 (localStorage 저장용)

```js
// mazeSerializer.js가 Maze <-> 아래 JSON 변환을 담당
{
  rows, cols, cellSize,
  start: { row, col },
  goal: { row, col },
  grid: [[{ N, E, S, W }, ...], ...],  // visited 플래그는 저장하지 않음(불필요)
}
```

### 4-4. RunResult (비교 뷰가 다루는 저장 단위)

```js
{
  id: string,             // crypto.randomUUID()
  createdAt: number,      // Date.now()
  algorithmId: string,
  algorithmLabel: string,
  mazeId: string,         // 프리셋 id 또는 커스텀 미로 해시
  mazeSnapshot: SerializedMaze,  // 미로 썸네일 렌더링·재실행용
  status: 'finished' | 'crashed' | 'timeout',
  runMode: 'easy' | 'hard',
  elapsedMs: number,
  metrics: { distanceTraveled, collisionCount, turnCount },
  trail: {x:number, y:number}[],  // 필요시 다운샘플링(최대 500포인트)해 저장 용량 절약
}
```

### 4-5. localStorage 키 설계

| 키 | 내용 |
|---|---|
| `roverlab.customMazes.v1` | 사용자가 편집/저장한 미로 목록 (`SerializedMaze[]`) |
| `roverlab.runHistory.v1` | `RunResult[]` (비교 뷰 데이터 소스) |
| `roverlab.settings.v1` | 마지막으로 쓴 차체/재질/모드 등 UI 환경설정 |

키에 `.v1` 버전 접미사를 붙여, 나중에 스키마가 바뀌어도 마이그레이션 분기를 걸기 쉽게 한다.

---

## 5. 기존 코드 리팩터링 방향

### 5-1. 원칙

1. **한 번에 크게 바꾸지 않는다.** 아래 6장의 각 Phase는 독립적으로 커밋·검증 가능한 단위다.
2. **동작을 바꾸는 커밋과 구조를 바꾸는 커밋을 섞지 않는다.** Phase 1(리팩터링)은 기존 84개 테스트가 한 줄도 안 바뀐 채 100% 통과해야 "완료"로 인정한다.
3. `car/`, `maze/`, `game/`, `worker/`, `render/`는 손대지 않는다. 문제는 `main.js`에만 있다.

### 5-2. main.js 분리 계획

현재 `main.js`가 가진 책임을 4갈래로 쪼갠다.

| 새 모듈 | main.js에서 가져올 부분 |
|---|---|
| `engine/SimulationEngine.js` | `frame()` 내부의 물리 통합→충돌→RunManager 갱신 순서, `resetCarToMazeStart`, autopilot 상태(`autoInput`/`driveDtAccumulator`) - **DOM을 전혀 모르는 순수 클래스**로 |
| `engine/RunMetrics.js` | (신규 로직, 4-2 참고) |
| `ui/canvasFit.js` | `resizeCanvasForMaze`/`scheduleCanvasResize`/ResizeObserver 배선 |
| `ui/codeEditor.js` | Prism 하이라이트 오버레이 동기화 로직 |
| `ui/SimulatorPage.js` | DOM 조회, 각종 `addEventListener`, 위 모듈들을 엮는 배선 코드 |
| `main.js` (축소 후) | `new SimulationEngine(...)` 만들고 `SimulatorPage.mount(engine, domRefs)` 호출하는 5~10줄짜리 부트스트랩 |

`SimulationEngine`이 DOM과 완전히 분리되면 얻는 이득이 크다: (a) Node 테스트에서 `requestAnimationFrame` 없이 `tick(dt)`를 직접 호출해 검증 가능, (b) 비교 뷰에서 엔진 인스턴스를 여러 개 동시에 띄우는 게 자연스러워짐(2단계 레이스 뷰의 전제조건), (c) `main.js`가 얇아져 새 페이지(compare.html)를 추가할 때 재사용이 쉬움.

### 5-3. 리팩터링 검증 방법

- 리팩터링 전/후로 `npm test` 결과(84개)가 동일해야 한다.
- 수동 QA 체크리스트(7장 공통 체크리스트)를 리팩터링 직후 한 번 통과시킨다.
- 가능하면 `SimulationEngine`에 대한 새 단위 테스트를 추가해, 기존에는 `main.js` 안에 있어 테스트 불가능했던 로직(자동주행 dt 누적, 이지/하드 분기 등)도 커버리지에 넣는다.

---

## 6. 추천 폴더 구조

```
src/
  car/                    # 변경 없음 (Car, collision, sensors, driveContract, manualControl, carRatioOptions, floorMaterials)
  maze/                   # 기존 파일 유지 + 편집 기능 추가
    Maze.js
    generateMaze.js
    mazeCatalog.js
    presetMazes.js
    startFacing.js
    wallSegments.js
    mazeEditor.js         # 신규: toggleWall(row,col,dir), setStart(), setGoal()
    mazeSerializer.js      # 신규: Maze <-> JSON (localStorage 저장/복원)
  game/
    RunManager.js         # 변경 없음
  engine/                 # 신규: DOM 비의존 시뮬레이션 엔진
    SimulationEngine.js
    RunMetrics.js
  algorithms/             # 신규: 비교 기능을 위한 알고리즘 실행 슬롯
    AlgorithmSlot.js       # DriveRunner + SimulationEngine + 결과 하나를 캡슐화
  history/                # 신규: 실행 결과 저장소 (구현체 교체 가능하도록 인터페이스 분리)
    RunHistoryStore.js     # save()/list()/remove() - 지금은 localStorage, 나중엔 REST로 교체
  worker/                 # 변경 없음
  examples/               # 기존 4종 + 장애물 회피 예제 추가
  render/                 # 변경 없음 (renderer.js)
  input/                  # 변경 없음 (keyboard.js)
  ui/                      # 신규: main.js에서 뽑아낸 화면별 컨트롤러
    SimulatorPage.js
    ComparePage.js
    canvasFit.js
    codeEditor.js
  main.js                 # 시뮬레이터 워크스페이스 부트스트랩 (대폭 축소)
  compare-main.js          # 비교 뷰 부트스트랩 (신규)
  style.css
index.html                 # 시뮬레이터 워크스페이스
compare.html                # 신규: 비교 뷰
tests/
  ...기존 유지...
  engine.test.mjs           # 신규
  run-metrics.test.mjs       # 신규
  maze-editor.test.mjs       # 신규
  run-history-store.test.mjs # 신규
```

---

## 7. 단계별 개발 순서 · 완료 조건 · 테스트 방법

### 공통 테스트 전략

- **단위/통합 테스트**: `node --test tests/*.test.mjs` (기존 패턴 그대로 확장). 순수 로직(엔진/미로/히스토리/메트릭)은 전부 이 계층에서 검증한다.
- **수동 QA 체크리스트** (CSS·캔버스·레이아웃처럼 노드 테스트로 못 잡는 부분): `npm run dev`로 브라우저에서 ①이지 모드 충돌 시 실패 안 함 ②하드 모드 즉시 실패 ③리셋 시 이지로 복귀 ④코드 확장 버튼 오버레이 정상 ⑤미로가 스크롤 없이 한 화면에 들어옴 ⑥코드 하이라이팅 정상 ⑦자동주행 4개 예제 모두 실행 ⑧수동 조작(방향키/WASD) 정상. 이 체크리스트는 Phase 1 이후 매 Phase 완료 시 반복한다(회귀 방지).
- 각 Phase는 이전 Phase의 테스트를 절대 깨뜨리지 않는 것을 완료 조건에 필수로 포함한다.

### Phase 1 — 무손상 리팩터링 (기능 추가 없음)

- **작업**: 5장의 계획대로 `main.js`를 `engine/SimulationEngine.js`, `ui/canvasFit.js`, `ui/codeEditor.js`, `ui/SimulatorPage.js`로 분리.
- **완료 조건**: 기존 84개 테스트 100% 통과 + 공통 수동 QA 체크리스트 전부 통과 + 화면/동작이 리팩터링 전과 픽셀 단위로 동일.
- **테스트**: `npm test` + 수동 QA 체크리스트. 추가로 `SimulationEngine.tick()`을 직접 호출하는 신규 단위 테스트 최소 5개(이지/하드 분기, 자동주행 dt 누적, 충돌 시 정지 등 기존에 `main.js`라 테스트 못 하던 것들).

### Phase 2 — 주행 분석 지표 (충돌횟수/이동거리/회전수)

- **작업**: `RunMetrics` 구현, `SimulationEngine.tick()`에서 매 프레임 갱신, `RunManager` 결과(`result`)에 metrics를 실어 UI에 노출.
- **완료 조건**: 고정된 테스트 시나리오(예: 정확히 3번 벽에 닿고 총 200px 이동, 90도 회전 2번)에서 `RunMetrics` 값이 손계산과 일치. 주행 결과 패널에 세 지표가 표시됨.
- **테스트**: `tests/run-metrics.test.mjs` 신규 + 수동 QA(콘솔에서 `window.__runManager__.result.metrics` 확인).

### Phase 3 — 미로 에디터

- **작업**: `Maze`에 벽 토글 API 추가(`toggleWall(row,col,dir)` - 대칭적으로 양쪽 셀 갱신, 기존 `removeWallBetween`과 동일한 패턴), `mazeSerializer.js`, 캔버스 클릭 → 셀/경계 판정 → 벽 토글 UI, "저장" 버튼(localStorage).
- **완료 조건**: 편집한 미로가 새로고침 후에도 유지되고, 편집 결과가 충돌 판정·센서 계산에 그대로 반영되어 정상 주행 가능(별도 동기화 로직 불필요 - 같은 `Maze` 인스턴스를 그대로 참조하므로 자동 반영됨을 확인).
- **테스트**: `tests/maze-editor.test.mjs`(toggleWall 대칭성, 직렬화 왕복 검증) + 수동 QA(편집→저장→새로고침→불러오기→주행).

### Phase 4 — 알고리즘 비교

- **작업**: `RunHistoryStore`(localStorage 구현체, `save/list/remove` 인터페이스), `AlgorithmSlot`, `compare.html` + `ui/ComparePage.js`, 시뮬레이터의 "비교에 추가" 버튼.
- **완료 조건**: 같은 미로에서 2개 이상 알고리즘을 순차 실행한 결과가 비교 표에 나타나고, 새로고침해도 히스토리가 남아있다.
- **테스트**: `tests/run-history-store.test.mjs`(저장/조회/삭제) + 수동 QA(2개 알고리즘 비교 흐름 전체).

### Phase 5 — 브랜딩 · 랜딩 폴리싱

- **작업**: 히어로 배너, 다크 톤 컬러/타이포 시스템 정리, 워드마크 배치, 반응형 재점검.
- **완료 조건**: 시각 QA(스크린샷 리뷰) 통과, 좁은 화면(900px 이하)에서도 레이아웃 깨짐 없음.
  - 900px 이하에서는 "레이아웃이 안 깨진다"를 "미로가 스크롤 없이 한 화면에 들어온다"(공통
    체크리스트 ⑤)로 구체화한다. `.dashboard`가 1열로 쌓이면 DOM 순서(조작 패널 → 미로 →
    관측 패널)가 그대로 시각 순서가 되어 미로에 닿기 전에 조작 패널 전체를 스크롤해야 했다 -
    `.stage-column`에 `order: -1`을 줘서 미로가 먼저 보이게 고쳤다. DOM 순서 자체는 그대로라
    Tab 포커스/스크린리더 순서는 원래대로(조작 → 미로 → 관측)다.
  - 620px 이하에서 비교표(`.compare-table`)가 가로 스크롤되는 것은 의도된 동작이다(열이
    많아 한 화면에 다 넣으면 값이 너무 좁아진다) - QA에서 "깨졌다"고 오판하지 않는다.
- **테스트**: 수동 QA만 해당(시각적 사항이라 자동 테스트 대상 아님). 다만 위 CSS 규칙 자체가
  실수로 빠지는 것은 `tests/narrow-viewport.test.mjs`가 자동으로 잡는다.

**Phase 5 좁은 화면 수동 QA 체크리스트** (`npm run dev` 후 브라우저 창을 900px, 620px로 좁혀 확인):

1. 뷰포트 900px: 페이지를 새로고침하고 스크롤하지 않은 상태에서 미로 캔버스가 이미 보인다
   (조작 패널보다 먼저 보임 - 조작 패널을 지나쳐 스크롤할 필요가 없다).
2. 뷰포트 900px: 미로 아래로 조작 패널 → 관측 패널이 순서대로 자연스럽게 쌓이고, 내부 카드가
   잘리거나 겹치지 않는다.
3. 뷰포트 620px: 스테이지 헤더(탭 + 알고리즘/미로 태그)가 세로로 쌓이고 탭 버튼이 폭 전체를
   채운다.
4. 뷰포트 620px: 비교표가 가로 스크롤된다 - 이것은 버그가 아니라 의도된 동작이다(위 참고).
5. 키보드로 Tab을 눌러 이동하며 포커스가 시각 순서(미로가 먼저 보임)와 달리 조작 패널 →
   미로 → 관측 패널 순서로 이동하는지 확인한다 - 순서가 달라도 어느 한 쪽에 갇히거나
   건너뛰는 요소가 없어야 한다.

### Phase 6 (2단계, 백엔드) — 계정 · 서버 저장 · 동시 비교

- `RunHistoryStore`의 REST 구현체 추가(인터페이스는 Phase 4와 동일하게 유지 - 호출부 변경 없음), 로그인, 여러 `SimulationEngine` 인스턴스를 동시에 돌리는 레이스 뷰. 별도 문서에서 상세 설계.

---

## 8. 포트폴리오 소개문

> **RoverLab — 미로를 탐색하는 자율주행 실험실**
>
> RoverLab은 사용자가 가상의 미로 안에서 자율주행 RC카의 알고리즘과 센서 설정을 직접 실험할 수 있는 시뮬레이션 플랫폼이다. 단순 조종 게임이 아니라, 벽 따라가기·좌우수법 같은 주행 전략을 코드로 작성·수정하고, 완주 시간·충돌 횟수·이동 거리·회전 횟수 같은 지표로 결과를 분석·비교하도록 설계했다. 사용자는 미로를 직접 만들고, 5방향 거리 센서 값을 실시간으로 확인하며, Web Worker 기반 샌드박스에서 자신의 주행 코드를 안전하게 실행해볼 수 있다. "Build your rover. Test your logic. Escape the maze." — 장난감이 아닌 실험 도구로서의 자율주행 시뮬레이터를 목표로 한다.
>
> *기술 스택: Vanilla JavaScript(ES Modules) + Vite, Canvas 2D 렌더링, Web Worker 기반 사용자 코드 샌드박싱, Node.js 단위/통합 테스트(84+ 케이스). 백엔드 없이 브라우저에서 완결되는 구조로 시작해, 인터페이스 분리를 통해 이후 서버 연동이 쉽도록 설계.*

# PRD — RoverLab 잔여 작업 (1단계 마무리 + 2단계 백엔드)

| 문서 버전 | 작성일 | 기준 커밋 | 테스트 |
|---|---|---|---|
| v1.0 | 2026-07-27 | `c952bcf` + 미커밋 워킹트리 변경 | 366개 / 366개 통과 (28개 파일) |

> 이 문서는 [`RoverLab_개발_스펙.md`](../RoverLab_개발_스펙.md)의 Phase 1~6 계획과 실제 코드베이스를
> 대조해, **아직 안 된 것만** 추려낸 실행 계획서다. 이미 끝난 것은 1장에 근거와 함께 정리하고,
> 2장부터 잔여 작업을 우선순위·완료 조건·테스트 방법과 함께 기술한다.

---

## 목차

1. 현재 구현 현황 (완료 판정 근거)
2. 잔여 작업 요약 표
3. P0 — 지금 당장 (리포 위생 · 커밋)
4. P1 — 1단계 MVP 구멍 메우기
5. P2 — 과제 산출물 마무리 (소개 페이지)
6. P3 — 품질 · 배포
7. 2단계 (백엔드) 로드맵
8. 판단이 필요한 열린 질문
9. 권장 진행 순서

---

## 1. 현재 구현 현황 (완료 판정 근거)

### 1-1. Phase별 상태

| Phase | 내용 | 상태 | 근거 |
|---|---|---|---|
| Phase 1 | `main.js` 무손상 리팩터링 | **완료** | `src/engine/SimulationEngine.js`(333줄), `ui/canvasFit.js`, `ui/codeEditor.js`, `ui/SimulatorPage.js`(1135줄) 분리. `main.js`는 부트스트랩만 |
| Phase 2 | 주행 분석 지표 | **완료** | `src/game/RunMetrics.js`(314줄) + `ui/runMetricsUi.js`. 이동거리(칸/px)·충돌횟수·회전수 UI 노출 확인 (`index.html` 주행 지표 카드) |
| Phase 3 | 미로 에디터 | **완료** | `Maze.toggleWall`, `maze/mazeSerializer.js`, `maze/mazeValidation.js`, `maze/customMazeStore.js`, `ui/mazeEditing.js`. 저장/불러오기/이름변경/삭제 동작 |
| Phase 4 | 알고리즘 비교 | **완료 (설계 변경)** | `history/RunHistoryStore.js`, `game/RunHistory.js`, `ui/runHistoryPanel.js`, `ui/compareChart.js`(Canvas 자체 구현), `maze/mazeFingerprint.js`. **단 `compare.html` 별도 페이지가 아니라 `index.html` 하단 통합 패널로 구현** |
| Phase 5 | 브랜딩 · 랜딩 폴리싱 | **거의 완료** | 히어로/토프바/3열 대시보드, 다크 토큰 시스템(`style.css` 2000줄+), 좁은 화면 `order:-1`, `tests/narrow-viewport.test.mjs` 회귀 가드. 소개 페이지 `docs/intro.html` + vite 멀티 엔트리 |
| Phase 6 | 2단계 백엔드 | **미착수** | 설계상 `RunHistoryStore` 인터페이스 분리는 되어 있음 (교체 지점 확보) |

### 1-2. 스펙 1장 MVP 기능표 대조

| # | 기능 | 상태 | 비고 |
|---|---|---|---|
| 1 | 미로 생성/수정 (에디터) | ✅ | 프리셋 3종 + DFS 랜덤 3크기 + 캔버스 클릭 편집 + 내 미로 저장 |
| 2 | RC카 배치·주행 (이지/하드) | ✅ | |
| 3 | 센서 값 시각 확인 | ⚠️ **부분** | HUD가 `front`/`left`/`right` **3개만**. 스펙이 요구한 5개(+`rightForward`/`rear`) 미반영. 스파크라인도 없음 |
| 4 | 주행 알고리즘 선택·수정 | ⚠️ **부분** | 예제 4종(단순전진/좌수법/우수법/우수법+P제어). 스펙이 요구한 **장애물 회피 예제 미구현** |
| 5 | 이동 경로 + 센서 실시간 표시 | ✅ | trail 렌더링 + 센서 레이 |
| 6 | 완주시간/충돌/거리/회전 분석 | ✅ | `RunMetrics` |
| 7 | 알고리즘 간 결과 비교 | ✅ | 표/차트 토글, ★ 최고기록 스코프, 다시 실행 |

### 1-3. 스펙 외 추가로 끝낸 것

- 8일차 이후 개선 8건: differential drive(`leftWheel`/`rightWheel`), `steer` 연속 조향, `startFacing` 초기 각도 자동 결정, 차체 비율 4종, 바닥 재질 3종, 모터 슬라이더 3종, `rightForward`/`rear` 센서 **계산 로직**, 프리셋 미로 DFS+braiding 재생성
- UI 설정 영속화 (`roverlab.settings.v1`) — 차체/바닥/슬라이더/모드/미로/활성 탭
- 스테이지 탭 키보드 접근성 (manual activation)
- 소개 페이지 `docs/intro.html` + GitHub Pages 서브패스 배포 대응(`base: './'`, 멀티 엔트리)

### 1-4. localStorage 키 (실제)

| 키 | 스펙 | 실제 |
|---|---|---|
| `roverlab.customMazes.v1` | 있음 | 있음 |
| `roverlab.runHistory.v1` | 있음 | 있음 |
| `roverlab.compare.v1` | **없음** | **있음** — 자동 실행 로그와 사용자가 담는 비교 목록을 분리하려고 추가. 스펙 4-5 표에 반영 필요 |
| `roverlab.settings.v1` | 있음 | 있음 |

---

## 2. 잔여 작업 요약 표

| ID | 작업 | 우선도 | 예상 규모 | 유형 |
|---|---|---|---|---|
| R1 | 미커밋 워킹트리 변경 커밋 | **P0** | 30분 | 위생 |
| R2 | `dist_old_*` 3개 폴더 + `debug1~8.mjs` 정리, `.gitignore` 보강 | **P0** | 30분 | 위생 |
| R3 | 센서 HUD를 5개 센서로 확장 | **P1** | 2~3h | 기능 |
| R4 | 장애물 회피 예제 알고리즘 추가 | **P1** | 3~4h | 기능 |
| R5 | 토프바 "비교 준비 중" 표기와 실제 구현 불일치 해소 | **P1** | 1~2h | 정합성 |
| R6 | 센서 값 추이 스파크라인 (스펙상 선택) | P2 | 3~4h | 기능 |
| R7 | 소개 페이지에 "개발 중 겪은 실수" 섹션 추가 | **P1** | 2h (+본인 확인) | 과제 필수 |
| R8 | 소개 페이지 Artifacts 게시 + Share 범위 설정 | **P1** | 30분 | 과제 필수 |
| R9 | 회전 클리어런스 문제 해소 (완주율 0/12) | P2 | 4~6h | 품질 |
| R10 | 실제 정적 호스팅 배포 + URL 확보 | P2 | 1~2h | 배포 |
| R11 | `RoverLab_개발_스펙.md`를 실제 구현에 맞게 갱신 | P2 | 1h | 문서 |
| R12 | Phase 6 — 백엔드/계정/서버 저장 | P3 | 별도 문서 | 2단계 |
| R13 | Phase 6 — 레이스 뷰 (`AlgorithmSlot`) | P3 | 별도 문서 | 2단계 |

---

## 3. P0 — 지금 당장 (리포 위생 · 커밋)

### R1. 미커밋 워킹트리 변경 커밋

**현재 상태.** `git status`에 다음이 커밋되지 않은 채 남아 있다. 전부 의미 있는 작업이므로 유실 위험이 있다.

| 파일 | 변경 내용 |
|---|---|
| `vite.config.js` | `base: './'` (GitHub Pages 서브패스 대응) + `rollupOptions.input` 멀티 엔트리로 `docs/intro.html` 빌드 포함 — 이전엔 배포본의 "소개" 링크가 404 |
| `index.html` | 절대경로 링크(`/`, `/docs/intro.html`)를 상대경로(`./`)로 변경 — `base`만 상대로 바꾸면 링크는 여전히 깨짐 |
| `docs/intro.html` | 대시보드 톤 통일 (152줄 변경) |
| `src/style.css` | `.stage-column { order: -1 }` — 900px 이하 1열에서 미로가 먼저 보이게 |
| `src/ui/stageTabs.js` | 알 수 없는 `tabId` 조기 반환 가드 — 없으면 `aria-selected` 전부 false + 모든 패널 `hidden`(패널 통째로 사라지는 사고) |
| `src/ui/SimulatorPage.js` | 155줄 변경 (설정 복원 배선 등) |
| `RoverLab_개발_스펙.md` | Phase 5 좁은 화면 QA 체크리스트 5항목 추가 |

**완료 조건**
- `npm test` 366개 통과 유지
- `npm run build` 성공 + `dist/index.html`의 "소개" 링크가 `dist/docs/intro.html`로 정상 연결 (서브디렉터리에서 `python -m http.server`로 확인)
- 논리적으로 2~3개 커밋으로 분리: (a) Phase 5 배포 경로 대응, (b) stageTabs 가드 + narrow viewport CSS, (c) 문서 갱신

### R2. 리포 정리

**현재 상태**
- `dist_old_1785127627/`, `dist_old_1785127893/`, `dist_old_1785128057/` — 빌드 산출물 백업 3세트. git 인덱스에는 삭제(`D`)로 스테이징되어 있는데 디스크에는 남아 untracked(`??`)로 다시 잡히는 모순 상태
- `debug1.mjs` ~ `debug8.mjs` — 루트에 8개. 7월 23일 일회성 디버깅 스크립트
- `RoverLab*.zip` 3개 (약 2.1MB) — `.gitignore`에 `*.zip`으로 제외되어 있으나 디스크 점유
- 프로젝트 전체 123MB (대부분 `node_modules` + `dist_old_*`)

**할 일**
1. `dist_old_*` 3개 삭제 + `.gitignore`에 `dist_old_*` 추가
2. `debug*.mjs`는 삭제하거나 `scripts/debug/`로 이동 후 `.gitignore` 처리 — 재사용 가치가 있는 것만 골라 남긴다
3. `git rm -r --cached`로 인덱스와 디스크 상태를 일치시킨다

**완료 조건**: `git status`가 깨끗하고, `du -sh` 결과에서 `node_modules` 제외 크기가 5MB 이하.

---

## 4. P1 — 1단계 MVP 구멍 메우기

### R3. 센서 HUD를 5개 센서로 확장

**문제.** `drive(sensor)`는 이미 5방향(`front`/`left`/`right`/`rightForward`/`rear`)을 계산해 넘긴다(`src/car/sensors.js`). 그런데 화면 HUD(`index.html` 342~361행 `.sensor-metrics`)에는 `front`/`left`/`right` 3개만 있다. 사용자가 자기 코드가 참조하는 `rightForward`/`rear` 값을 눈으로 확인할 방법이 없다 — 스펙 1장 #3, 3-1이 명시적으로 요구한 항목이다.

**구현 방향**
1. `index.html`에 `sensor-right-forward-metric`, `sensor-rear-metric` 두 `<article>` 추가. 방향 표시자는 `↗`, `↓`. 라벨은 "전방-우측"(RightFwd) / "후방"(Rear)
2. `src/ui/SimulatorPage.js`의 센서 DOM 참조/갱신 루프에 두 항목 추가. `getSensorState`/`formatSensorDistance`는 그대로 재사용 — 새 로직 없음
3. `style.css`의 `.sensor-metrics` 그리드가 5개에서 깨지지 않는지 확인. 3열 대시보드의 관측 컬럼 폭이 좁으므로 2열 x 3행(마지막 칸 빈칸) 또는 1열 x 5행 중 선택
4. `rightForward`는 55도 대각선이라 "벽까지 거리"의 의미가 정면 센서와 다르다 — `getSensorState` 임계값(`cellSize * 0.6` / `1.3`)이 대각선에도 타당한지 확인하고, 아니면 센서별 임계값 배율을 도입

**완료 조건**
- 자동 주행 중 5개 센서 값이 모두 실시간 갱신되고, CLEAR/NEAR/BLOCKED 상태색이 물리 상황과 일치
- 620px / 900px 뷰포트에서 HUD 카드가 잘리거나 겹치지 않음
- `tests/telemetry-ui.test.mjs`에 `rightForward`/`rear` 케이스 추가

**테스트**: `tests/telemetry-ui.test.mjs` 확장 + 수동 QA(하드 모드로 벽에 접근하며 5개 값 변화 관찰).

### R4. 장애물 회피 예제 알고리즘 추가

**문제.** 스펙 1장 #4가 "반응형 장애물 회피 예제 1종 추가"를 MVP 범위로 명시했는데, `src/examples/exampleAlgorithms.js`에는 벽 따라가기 계열 4종만 있다(`naive-forward`, `left-hand`, `right-hand`, `right-hand-p`).

**설계 의도.** 기존 4종은 모두 "벽을 기준으로 삼는" 전략이다. 장애물 회피는 **기준 벽 없이 열린 방향을 골라 가는** 전략이라 성격이 다르고, 비교 뷰에서 전략 축이 하나 늘어나므로 교육적 가치가 크다.

**구현 방향**
```js
// 제안: 'obstacle-avoid' — 열린 방향 선택형(greedy) + 5센서 활용
function drive(sensor) {
  const NEAR = sensor.cellSize * 0.7
  // 1. 전방이 충분히 열려 있으면 전진하면서, 좌우 여유 차이에 비례해 steer로 중앙 정렬
  if (sensor.front > NEAR) {
    const bias = (sensor.right - sensor.left) / sensor.cellSize
    return { forward: true, steer: clamp(bias * 0.4, -1, 1) }
  }
  // 2. 막히면 좌/우 중 더 열린 쪽으로 회전 (rightForward로 우측 개구부 조기 감지)
  // 3. 3방향 다 막히면 rear로 후진 안전 확인 후 후진 → 180도 전환
}
```
- `rightForward`와 `rear`를 실제로 쓰는 첫 예제가 되므로 R3(HUD 5개 확장)와 짝을 이룬다
- 기존 4종처럼 "회전 시작하면 90도 완료까지 다른 판단 안 함" 커밋 전략을 쓸지, `steer` 기반 연속 조향으로 갈지 선택 — **후자를 권장**(R9의 회전 클리어런스 문제를 우회한다)
- `EXAMPLE_ALGORITHMS` 배열에 `{ id: 'obstacle-avoid', label: '장애물 회피 (열린 방향 선택)', code }` 추가

**완료 조건**
- 예제 셀렉트에 5번째 항목이 나타나고 "코드 불러오기 → 자동 주행"이 정상 동작
- 프리셋 6x6 연습 미로에서 이지 모드 완주 (하드 모드 완주는 R9 해결 전까지 필수 아님)
- `tests/integration.test.mjs`에 새 예제의 end-to-end 케이스 추가

**테스트**: `tests/integration.test.mjs` 확장 + 프리셋 3종 x 이지 모드 수동 QA.

### R5. 토프바 "비교 준비 중" 표기 정리

**문제.** Phase 4에서 비교 기능은 이미 `index.html` 하단 통합 패널로 **완성**되었는데, 토프바 내비게이션에는 `비교 <em>준비 중</em>`(`index.html:41`, `docs/intro.html:353`)이 그대로 남아 있다. 처음 방문한 사용자가 "비교 기능은 아직 없구나"로 오해한다. `학습 준비 중`(`index.html:44`)도 같은 문제이나 이쪽은 실제로 미구현이라 정당하다.

**선택지**

| 안 | 내용 | 장점 | 단점 |
|---|---|---|---|
| **(a) 앵커 링크로 변경 (권장)** | `준비 중` 배지를 떼고 `<a href="#compare-title">비교</a>`로 하단 비교 패널로 스크롤 | 30분, 구조 변경 없음, 통합 UX 유지 | 스펙 3-2의 "별도 페이지"와 다름 |
| (b) `compare.html` 분리 | 스펙 3-2대로 별도 페이지 + `ui/ComparePage.js` + `compare-main.js` | 스펙 준수, 2단계 레이스 뷰 진입점 | 지금 잘 동작하는 통합 패널을 뜯어야 함. 상태 공유(현재 미로/코드) 재설계 필요 |

**권장.** (a)로 가고, `RoverLab_개발_스펙.md` 3-2절에 "통합 패널로 구현하기로 변경했다"는 결정과 근거를 남긴다(R11). 별도 페이지는 2단계 레이스 뷰를 만들 때 그 화면과 함께 설계한다 — 그때가 되면 요구사항이 달라져 있을 가능성이 높다.

**완료 조건**: 토프바 "비교"를 눌렀을 때 실제 비교 기능에 도달하고, 어디에도 실구현과 모순되는 "준비 중" 표기가 없다.

---

## 5. P2 — 과제 산출물 마무리 (소개 페이지)

> 근거 문서: [`docs/소개_페이지_PRD.md`](./소개_페이지_PRD.md)

### R7. "개발 중 겪은 실수" 섹션 추가

**문제.** `docs/intro.html`의 섹션 구성은 `계기`(Plot I) → `무엇을 만들었나`(II) → `동작 흐름`(III) → `실제 화면`(IV) → `그룹 피드백`(V) 다섯 개다. 소개 페이지 PRD 5.2절이 **과제 필수 항목**으로 지정한 "만드는 과정에서 있었던 실수"가 빠져 있다. PRD 9장 성공 기준의 4가지 콘텐츠 중 하나가 누락된 상태다.

**소재.** 코드/문서에 근거가 남아 있는 실수 후보 (본인 기억으로 확정 필요):

| 후보 | 근거 |
|---|---|
| `drive(sensor)` 반환 계약이 두 번 바뀜 | 최초 PRD는 `{left, right}` -1~1 모터값 → boolean 조합 → `steer` 추가 → `leftWheel`/`rightWheel` differential drive 추가. `src/car/driveContract.js` |
| 자동 주행 90도 회전 desync | Worker 응답이 비동기라 `drive()`가 매 프레임 호출되지 않는데 예제가 프레임 기준으로 회전량을 관리해 과회전. "직전 결정 이후 실제 경과 시간"을 `sensor.dt`로 넘겨 해결 (Notion 자가 리뷰 기록) |
| 차체 확대 → 완주율 0/12 | `CORRIDOR_WIDTH_RATIO`를 0.35까지 낮춰도 프리셋 3종 x 예제 4종 12개 조합 전부 실패. 기본값을 스펙 제안 0.65~0.75가 아닌 0.5로 낮춤 (README 알려진 제한사항) |
| 랜덤 미로 `mazeId` 중복 → ★ 오판정 | 크기만으로 id를 만들어 서로 다른 랜덤 미로가 한 미로로 묶임. FNV-1a 레이아웃 지문(`mazeFingerprint.js`)으로 해결 |
| 프리셋 미로를 손으로 만들어 고립 블록 발생 | DFS + braiding으로 재생성 (개선 #8) |
| `stageTabs` 알 수 없는 tabId → 패널 전체 소멸 | 설정 복원 값을 그대로 넘겼을 때 모든 패널이 `hidden=true`가 되던 버그. 조기 반환 가드 추가 |
| localStorage 키를 스펙과 다르게 씀 | 커밋 `c952bcf`로 사후 정정 |

**구현 방향**: `Plot IV`(실제 화면) 다음에 `Plot V — 무엇을 틀렸나`를 넣고 기존 `그룹 피드백`을 `Plot VI`로 밀어낸다. 각 항목은 **"무엇을 시도했다 → 무엇이 잘못됐다 → 어떻게 고쳤다 → 무엇을 배웠다"** 4단 구조로 3~4개만 (전부 넣으면 발표 시간을 넘긴다). 차체 확대/완주율 0/12 사례는 정량 근거가 있어 가장 설득력이 높다.

**완료 조건**: PRD 9장 성공 기준 4가지 콘텐츠(의도/방향, 실수, 동작 흐름 다이어그램, 그룹 피드백)가 모두 존재.

**본인 확인 필요**: 위 표의 후보 중 실제로 겪은 것과, 코드에 흔적이 없는 에피소드.

### R8. Artifacts 게시 + Share 범위

- 완성한 `docs/intro.html`을 Claude Artifacts에 게시
- Share → General Access를 **"Everyone in Codesquad"**로 설정 (과제 채점 기준)
- 제약: 외부 CDN 의존 금지(Artifacts CSP). 현재 `docs/intro.html`은 `src/style.css`를 `<link>`로 참조하므로 **Artifacts 게시본은 CSS를 인라인화한 단일 파일 버전이 별도로 필요하다**. 배포용(vite 멀티 엔트리, 공유 CSS)과 Artifacts용(단일 파일)을 구분할 것
- 스크린샷 2장은 이미 data URI로 임베드되어 있음 (`grep -c "data:image"` = 2)

---

## 6. P2 — 품질 · 배포

### R6. 센서 값 추이 스파크라인 (스펙 3-1, 선택)

최근 N프레임(예: 120프레임 ≈ 2초)의 센서 값을 작은 Canvas 스파크라인으로 표시. `ui/compareChart.js`가 이미 외부 라이브러리 없이 Canvas로 막대 차트를 그리므로 그 패턴을 재사용한다. 링 버퍼는 `SimulationEngine`이 아니라 UI 레이어에 두어 엔진의 순수성을 유지한다 — 엔진은 표시용 히스토리를 알 필요가 없다.

**완료 조건**: 5개 센서 각각의 최근 추이가 보이고, 60fps에서 프레임 드랍이 없다(측정: `performance.now()` 기준 프레임 시간 증가 1ms 이내).

### R9. 회전 클리어런스 문제

**문제.** README "알려진 제한사항"에 기록된 대로, 차체를 통로 폭에 비례해 스케일링하고 실제 차체 비율(3:2)을 반영한 뒤로 **프리셋 3종 x 예제 4종 12개 조합이 전부 충돌/시간초과** 상태다(완주 0/12). 통로 폭이 정확히 셀 하나인 그리드 구조에서 "제자리 90도 피벗" 전략이 근본적으로 성립하기 어렵다.

**선택지** (하나 이상 조합)

| 안 | 내용 | 비용 |
|---|---|---|
| (a) 이동 중 조향 예제 | R4의 장애물 회피 예제를 `steer` 기반 연속 조향으로 만들어 "이렇게 하면 통과한다"는 참조 구현 제공 | R4에 포함, 추가 비용 0 |
| (b) 기존 4종 예제의 회전 문턱값 조정 | 차체 크기에 비례해 회전 시작 시점을 앞당김 | 2~3h. 예제 4종 전부 수정 |
| (c) 통로 폭 2셀 미로 옵션 | 미로 생성기에 통로 폭 파라미터 추가 | 4~6h. 렌더/센서/충돌 전반 영향 |
| (d) 현상 유지 + 문서화 | 지금처럼 "의도된 한계"로 남기고 차체 비율 `3:4` 선택을 안내 | 0 |

**권장.** (a) + (d). (a)로 "성공하는 참조 구현"을 하나 만들어 두면 "예제의 한계를 보여주는 것"이 교육적 의도로 성립한다 — 성공 사례 없이 전부 실패하면 그냥 버그로 읽힌다. (b)/(c)는 1단계 범위를 넘는다.

**완료 조건**: 최소 1개 예제가 프리셋 3종 전부에서 하드 모드 완주. 나머지 예제의 실패는 README에 "왜 실패하는지 + 어떻게 하면 되는지"와 함께 유지.

### R10. 실제 배포

`base: './'` + 멀티 엔트리 대응은 끝났으나(R1) 실제 호스팅에 올라간 URL이 없다.

1. `npm run build`
2. GitHub Pages / Netlify / Cloudflare Pages 중 선택 — 저장소가 GitHub에 있으면 **GitHub Actions + Pages**가 가장 마찰이 적다
3. 배포 후 확인: 서브패스에서 (a) 시뮬레이터 정상 렌더, (b) 토프바 "소개" 링크 200, (c) Web Worker 청크(`driveWorker-*.js`) 로드 성공, (d) localStorage 4개 키 정상 동작
4. 확보한 URL을 README와 소개 페이지에 기재

### R11. 스펙 문서 갱신

구현이 스펙과 갈라진 지점을 문서에 반영한다 — 지금 상태로는 다음에 읽는 사람(또는 미래의 본인)이 "미구현"으로 오판한다.

- 4-5절 localStorage 표에 `roverlab.compare.v1` 추가 + 두 컬렉션으로 나눈 이유
- 3-2절: `compare.html` 별도 페이지 → `index.html` 통합 패널로 변경한 결정과 근거 (R5)
- 6절 폴더 구조:
  - `maze/mazeEditor.js` → `Maze.toggleWall`/`setStart`/`setGoal` + `mazeSerializer.js` + `ui/mazeEditing.js`로 분산 구현됨
  - `engine/RunMetrics.js` → 실제 위치는 **`game/RunMetrics.js`**. `engine/`에는 `SimulationEngine.js` 하나뿐
  - `algorithms/AlgorithmSlot.js`는 2단계로 이월
  - 스펙에 없는데 실제로 생긴 모듈들을 표에 추가: `ui/{runMetricsUi, runHistoryUi, runHistoryPanel, compareChart, telemetryUi, mazeModes, simulatorUiState, stageTabs, stageTabsKeyboard, debounce}`, `maze/{mazeFingerprint, mazeValidation}`, `game/RunHistory`, `history/safeStorage`
- 0절 테스트 개수 84개 → 366개
- 참고: 스펙이 요구한 신규 테스트 4종(`engine`/`run-metrics`/`maze-editor`/`run-history-store`)은 전부 존재 — 이 부분은 스펙대로 지켜졌다

---

## 7. 2단계 (백엔드) 로드맵

> 1단계 완료 후 별도 상세 설계 문서로 분리한다. 여기서는 순서와 전제조건만 잡는다.

### 7-1. R12 — 계정 · 서버 저장 (선행)

| 항목 | 내용 |
|---|---|
| 목적 | 실행 결과 영구 저장, 기기 간 동기화 |
| 교체 지점 | `history/RunHistoryStore.js`의 `save/list/remove/clear` 인터페이스에 REST 구현체 추가. **호출부(`ui/runHistoryPanel.js`) 변경 없음** — Phase 4에서 이 분리를 미리 해뒀다 |
| 데이터 모델 | `RunResult`(스펙 4-4)를 그대로 서버 스키마로. `mazeSnapshot`/`trail`(최대 500포인트)이 행당 수 KB이므로 JSONB 컬럼 또는 오브젝트 스토리지 분리 판단 필요 |
| 인증 | 1차는 OAuth(GitHub) 하나로 충분. 자체 비밀번호 관리 회피 |
| 마이그레이션 | 로그인 시 기존 localStorage 기록을 서버로 올릴지 물어보는 1회성 업로드 흐름. `.v1` 키 접미사가 여기서 값을 한다 |
| 오프라인 | localStorage 구현체를 캐시로 남기고 온라인 시 동기화 — 아니면 로그인 없이는 아무것도 안 되는 제품이 된다 |

**선행 조건**: R1~R5 완료(1단계 기능 확정). 인터페이스가 흔들리는 상태에서 서버 스키마를 굳히면 두 번 일한다.

### 7-2. R13 — 레이스 뷰 (`AlgorithmSlot`)

여러 알고리즘을 동시에 나란히 달리게 하는 화면. 스펙 6절의 `algorithms/AlgorithmSlot.js`(DriveRunner + SimulationEngine + 결과 하나를 캡슐화)가 이 기능의 단위다.

**전제조건은 이미 충족**: `SimulationEngine`이 DOM을 전혀 모르는 순수 클래스라(Phase 1) 인스턴스를 N개 만드는 것이 자연스럽다.

**주의**: 슬롯마다 Web Worker가 하나씩 필요하다. 4슬롯이면 Worker 4개 + 각각의 100ms 타임아웃 관리. `DriveRunner`가 인스턴스별로 독립 동작하는지 먼저 검증할 것. `requestAnimationFrame` 한 번에 N개 엔진을 tick하면 프레임 예산(16.6ms)을 나눠 써야 하므로 슬롯 수 상한(예: 4)을 둔다.

### 7-3. 그 이후 (우선도 미정)

- 실험 결과 공유 퍼머링크 — 미로 + 코드 + 결과를 URL로. 서버 저장(R12) 이후
- 커뮤니티 알고리즘 공유/포크 — 임의 코드 실행이라 Worker 샌드박스만으로 충분한지 재검토 필요
- 움직이는(동적) 장애물 미로 — 센서/충돌 로직이 정적 벽 선분 전제(`wallSegments.js`)라 영향 범위가 넓다
- 리더보드 · 성능 히스토리 그래프
- 3D/등각 렌더링, 모바일 대응 강화

---

## 8. 판단이 필요한 열린 질문

| # | 질문 | 관련 |
|---|---|---|
| 1 | 소개 페이지 "실수" 섹션에 넣을 에피소드 — 5장 표의 후보 중 실제로 겪은 것은? 코드에 흔적이 없는 것도 있는지? | R7 |
| 2 | 비교 기능을 통합 패널로 확정할지, 스펙대로 `compare.html`로 분리할지 | R5 |
| 3 | 회전 클리어런스: 참조 구현 하나로 갈음할지, 통로 폭 2셀 옵션까지 갈지 | R9 |
| 4 | 배포 대상 호스팅 (GitHub Pages / Netlify / Cloudflare Pages) | R10 |
| 5 | 토프바 "학습 준비 중"의 정체 — 튜토리얼? 문서? 2단계 항목으로 확정할지 삭제할지 | R5 |
| 6 | 2단계 착수 시점 — 과제 제출(R7/R8) 이후로 미룰지 | R12 |

---

## 9. 권장 진행 순서

```
1주차 (즉시)
  R1 커밋 → R2 리포 정리                      ... 반나절, 유실 위험 제거
  R7 실수 섹션 → R8 Artifacts 게시            ... 과제 마감이 있다면 최우선

2주차
  R3 센서 HUD 5개  ─┐
  R4 장애물 회피 예제 ┴→ 짝으로 진행 (R4가 rightForward/rear를 실제로 쓴다)
  R5 "준비 중" 표기 정리 + R11 스펙 문서 갱신
  → 여기까지가 "스펙 1장 MVP 7개 기능 전부 완료" 지점

3주차
  R9 회전 클리어런스 (R4의 연속 조향 예제로 대부분 해소 기대)
  R10 실제 배포 + URL 확보
  R6 스파크라인 (여유 있으면)
  → 1단계 완료. 포트폴리오 제출 가능 상태

이후
  R12 서버 저장 → R13 레이스 뷰 (별도 설계 문서)
```

**각 단계 공통 완료 조건**
- `npm test` 전량 통과 (현재 366개, 기능 추가 시 증가)
- `RoverLab_개발_스펙.md` 7장 공통 수동 QA 체크리스트 8항목 + Phase 5 좁은 화면 체크리스트 5항목 통과
- 동작을 바꾸는 커밋과 구조를 바꾸는 커밋을 섞지 않는다 (스펙 5-1 원칙)

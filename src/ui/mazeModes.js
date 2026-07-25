/**
 * 미로 생성 방식(#maze-mode) 정의 - "모드 -> 이 모드에서 보여야 할 필드" 표.
 *
 * 원래 SimulatorPage.js는 `isRandom` 불리언 하나로 갈렸다:
 *
 *     const isRandom = mazeModeSelect.value === 'random'
 *     presetSelectWrap.classList.toggle('hidden', isRandom)
 *     ...
 *     if (isRandom) applySelectedRandomSize()
 *     else applySelectedPreset()
 *
 * 이 구조는 모드가 2개일 때만 맞는다. Phase 3에서 '내 미로'(편집·저장한 미로) 모드가
 * 들어오면 새 모드가 else 분기로 조용히 떨어져 **프리셋이 로드되고**, hidden 토글 3개도
 * 이진이라 UI가 어긋난다. 그래서 기능 변경 없이 표 기반으로 먼저 바꿔둔다 - 모드 추가가
 * MODE_FIELDS에 한 줄 넣는 것으로 끝나게.
 *
 * 이 모듈은 DOM을 전혀 모른다(순수 함수). 실제 요소 토글과 "미로를 어떻게 만들지"는
 * SimulatorPage가 이 표를 보고 배선한다.
 */

/** 미로 환경 섹션에 존재하는 조작 필드 전체. */
export const MAZE_FIELDS = ['preset', 'size', 'regenerate', 'custom', 'customManage']

/** 모드별로 보여야 할 필드. 여기 없는 필드는 자동으로 숨겨진다. */
const MODE_FIELDS = {
  preset: ['preset'],
  random: ['size', 'regenerate'],
  // '내 미로'(편집해서 저장한 미로)는 목록 select와 이름 변경/삭제 버튼을 함께 쓴다.
  // "현재 미로 저장"은 이 표에 없다 - 프리셋/랜덤 미로를 편집한 뒤에도 저장해야 하므로
  // 모드와 무관하게 항상 보이는 미로 도구 섹션에 둔다.
  custom: ['custom', 'customManage'],
}

/** index.html의 <select id="maze-mode"> option 값과 반드시 일치해야 한다(테스트로 강제). */
export const MAZE_MODE_IDS = Object.keys(MODE_FIELDS)

export const DEFAULT_MAZE_MODE = 'preset'

export function isKnownMazeMode(mode) {
  return Object.prototype.hasOwnProperty.call(MODE_FIELDS, mode)
}

/**
 * 모르는 모드 값(오래된 저장 설정, 오타 등)이 들어와도 앱이 죽지 않게 기본 모드로 되돌린다.
 * "조용히 다른 걸 로드"하는 것과의 차이: 폴백이 여기 한 곳에만 있어서 추적 가능하다.
 */
export function normalizeMazeMode(mode) {
  return isKnownMazeMode(mode) ? mode : DEFAULT_MAZE_MODE
}

/** 이 모드에서 보여야 할 필드 이름 집합. */
export function getVisibleMazeFields(mode) {
  return new Set(MODE_FIELDS[normalizeMazeMode(mode)])
}

/**
 * 이 필드가 해당 모드에서 숨겨져야 하는지.
 * classList.toggle('hidden', isMazeFieldHidden(mode, field))로 그대로 쓴다.
 */
export function isMazeFieldHidden(mode, field) {
  return !getVisibleMazeFields(mode).has(field)
}

/**
 * 이 표(MODE_FIELDS / MAZE_FIELDS)와 SimulatorPage의 배선이 갈라지지 않았는지 확인한다.
 *
 * 왜 필요한가: 표 기반으로 바꾸면서 "새 모드가 조용히 프리셋으로 떨어지는" 문제는 없앴지만,
 * 그 자리를 더 나쁜 것이 대체할 수 있다 - MODE_FIELDS와 index.html에만 모드를 추가하고
 * SimulatorPage의 핸들러 표를 빼먹으면, normalizeMazeMode가 "아는 모드"로 통과시키므로
 * 폴백이 작동하지 않고 `handlers[mode].selection()`이 렌더 루프 한복판에서 TypeError를 낸다.
 *
 * 마운트 시점에 한 번 불러 **바로 그 자리에서** 원인이 분명한 에러로 터뜨린다.
 *
 * @param {string[]} handlerModes SimulatorPage가 실제로 배선한 모드 목록
 * @param {string[]} fieldElementNames SimulatorPage가 실제로 잡아둔 필드 요소 이름 목록
 * @throws {Error} 어느 한쪽이라도 빠지거나 남으면
 */
export function assertMazeModeCoverage(handlerModes, fieldElementNames) {
  const missingHandlers = MAZE_MODE_IDS.filter((mode) => !handlerModes.includes(mode))
  const strayHandlers = handlerModes.filter((mode) => !MAZE_MODE_IDS.includes(mode))
  const missingElements = MAZE_FIELDS.filter((field) => !fieldElementNames.includes(field))
  const strayElements = fieldElementNames.filter((field) => !MAZE_FIELDS.includes(field))

  const problems = []
  if (missingHandlers.length) problems.push(`핸들러 없는 모드: ${missingHandlers.join(', ')}`)
  if (strayHandlers.length) problems.push(`mazeModes.js에 없는 모드: ${strayHandlers.join(', ')}`)
  if (missingElements.length) problems.push(`요소 없는 필드: ${missingElements.join(', ')}`)
  if (strayElements.length) problems.push(`MAZE_FIELDS에 없는 필드: ${strayElements.join(', ')}`)

  if (problems.length > 0) {
    throw new Error(`미로 모드 배선이 mazeModes.js와 어긋났습니다 - ${problems.join(' / ')}`)
  }
}

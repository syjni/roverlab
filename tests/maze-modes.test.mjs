import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  MAZE_FIELDS,
  MAZE_MODE_IDS,
  DEFAULT_MAZE_MODE,
  isKnownMazeMode,
  normalizeMazeMode,
  getVisibleMazeFields,
  isMazeFieldHidden,
  assertMazeModeCoverage,
} from '../src/ui/mazeModes.js'

test('프리셋 모드는 프리셋 선택만 보여준다', () => {
  assert.deepEqual([...getVisibleMazeFields('preset')], ['preset'])
  assert.equal(isMazeFieldHidden('preset', 'preset'), false)
  assert.equal(isMazeFieldHidden('preset', 'size'), true)
  assert.equal(isMazeFieldHidden('preset', 'regenerate'), true)
})

test('랜덤 모드는 크기 선택과 재생성 버튼만 보여준다', () => {
  assert.deepEqual([...getVisibleMazeFields('random')].sort(), ['regenerate', 'size'])
  assert.equal(isMazeFieldHidden('random', 'preset'), true)
  assert.equal(isMazeFieldHidden('random', 'size'), false)
  assert.equal(isMazeFieldHidden('random', 'regenerate'), false)
})

test('내 미로 모드는 목록 select와 관리 버튼만 보여준다', () => {
  assert.deepEqual([...getVisibleMazeFields('custom')].sort(), ['custom', 'customManage'])
  assert.equal(isMazeFieldHidden('custom', 'preset'), true)
  assert.equal(isMazeFieldHidden('custom', 'size'), true)
  assert.equal(isMazeFieldHidden('custom', 'regenerate'), true)
  // 프리셋/랜덤 모드에서는 내 미로 관련 필드가 숨는다.
  assert.equal(isMazeFieldHidden('preset', 'custom'), true)
  assert.equal(isMazeFieldHidden('random', 'customManage'), true)
})

test('모르는 모드 값은 기본 모드로 폴백한다 (필드가 전부 사라지지 않는다)', () => {
  assert.equal(isKnownMazeMode('labyrinth'), false)
  assert.equal(normalizeMazeMode('labyrinth'), DEFAULT_MAZE_MODE)
  assert.equal(normalizeMazeMode(undefined), DEFAULT_MAZE_MODE)
  assert.equal(normalizeMazeMode(''), DEFAULT_MAZE_MODE)

  // 폴백이 "빈 집합"이면 미로 환경 섹션이 통째로 비어버린다 - 그건 폴백이 아니라 고장이다.
  assert.ok(getVisibleMazeFields('없는모드').size > 0)
  assert.deepEqual(getVisibleMazeFields('없는모드'), getVisibleMazeFields(DEFAULT_MAZE_MODE))
})

test('모든 모드가 쓰는 필드는 MAZE_FIELDS 안에 있다 (오타 방지)', () => {
  for (const mode of MAZE_MODE_IDS) {
    for (const field of getVisibleMazeFields(mode)) {
      assert.ok(MAZE_FIELDS.includes(field), `${mode} 모드가 모르는 필드를 참조한다: ${field}`)
    }
  }
})

test('모든 모드는 최소 하나의 필드를 갖는다', () => {
  for (const mode of MAZE_MODE_IDS) {
    assert.ok(getVisibleMazeFields(mode).size > 0, `${mode} 모드에 보여줄 필드가 없다`)
  }
})

/*
 * 이 테스트가 이 파일의 핵심이다.
 *
 * 원래 코드는 `isRandom` 불리언 하나로 갈렸기 때문에, index.html에 <option value="custom">을
 * 추가하면 새 모드가 else 분기로 떨어져 조용히 프리셋이 로드됐다 - 에러도, 경고도 없이.
 * HTML의 option 목록과 JS의 모드 표가 갈라지는 순간 여기서 잡는다.
 */
test('index.html의 #maze-mode option 값과 mazeModes.js의 모드 목록이 일치한다', () => {
  const html = readFileSync(fileURLToPath(new URL('../index.html', import.meta.url)), 'utf8')

  const selectMatch = html.match(/<select[^>]*id="maze-mode"[^>]*>([\s\S]*?)<\/select>/)
  assert.ok(selectMatch, 'index.html에서 #maze-mode select를 찾지 못했다')

  const htmlModes = [...selectMatch[1].matchAll(/<option[^>]*value="([^"]*)"/g)].map((m) => m[1])

  assert.ok(htmlModes.length > 0, '#maze-mode에 option이 하나도 없다')
  assert.deepEqual(
    htmlModes.slice().sort(),
    MAZE_MODE_IDS.slice().sort(),
    'index.html의 모드와 mazeModes.js의 MODE_FIELDS가 어긋났다 - 한쪽만 고치면 새 모드가 조용히 기본 모드로 떨어진다',
  )
})

/*
 * assertMazeModeCoverage - 표(mazeModes.js)와 배선(SimulatorPage.js)이 갈라지는 것을 막는다.
 *
 * MODE_FIELDS와 index.html에만 모드를 추가하고 SimulatorPage의 핸들러 표를 빼먹으면,
 * normalizeMazeMode가 "아는 모드"로 통과시켜서 폴백이 작동하지 않고
 * handlers[mode].selection()이 렌더 루프 한복판에서 TypeError를 낸다.
 * 마운트 시점에 원인이 분명한 에러로 바꿔주는 게 이 함수의 역할이다.
 */
test('현재 배선이 모드/필드를 전부 덮으면 통과한다', () => {
  assert.doesNotThrow(() => assertMazeModeCoverage(MAZE_MODE_IDS, MAZE_FIELDS))
  // 순서가 달라도 상관없다
  assert.doesNotThrow(() => assertMazeModeCoverage(MAZE_MODE_IDS.slice().reverse(), MAZE_FIELDS.slice().reverse()))
})

test('핸들러가 빠진 모드가 있으면 마운트 시점에 던진다', () => {
  assert.throws(
    () => assertMazeModeCoverage(['preset'], MAZE_FIELDS),
    /핸들러 없는 모드: random/,
  )
})

test('표에 없는 모드를 배선하면 던진다', () => {
  // 'custom'은 Phase 3에서 실제 모드가 되었으므로, 여기서는 아직 존재하지 않는 이름을 쓴다.
  assert.throws(
    () => assertMazeModeCoverage([...MAZE_MODE_IDS, 'labyrinth'], MAZE_FIELDS),
    /mazeModes.js에 없는 모드: labyrinth/,
  )
})

test('필드 요소가 빠지거나 남으면 던진다', () => {
  assert.throws(() => assertMazeModeCoverage(MAZE_MODE_IDS, ['preset']), /요소 없는 필드/)
  assert.throws(
    () => assertMazeModeCoverage(MAZE_MODE_IDS, [...MAZE_FIELDS, 'oops']),
    /MAZE_FIELDS에 없는 필드: oops/,
  )
})

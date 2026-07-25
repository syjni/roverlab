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

test('모르는 모드 값은 기본 모드로 폴백한다 (필드가 전부 사라지지 않는다)', () => {
  assert.equal(isKnownMazeMode('custom'), false)
  assert.equal(normalizeMazeMode('custom'), DEFAULT_MAZE_MODE)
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

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/*
 * Phase 5 QA - 좁은 화면(900px 이하) 회귀 방지.
 *
 * 원래 문제: max-width:900px에서 .dashboard가 1열로 쌓이면 DOM 순서(조작 패널 → 미로 →
 * 관측 패널)가 그대로 시각 순서가 되어, 미로에 닿으려면 조작 패널 전체를 스크롤해야 했다 -
 * "미로가 스크롤 없이 한 화면에 들어온다"는 완료 조건을 못 채웠다. .stage-column에 order:-1을
 * 줘서 고쳤다. 이 테스트는 그 CSS가 다시 빠지지 않는지 확인한다.
 *
 * jsdom 없이 실제 레이아웃 계산은 검증할 수 없으므로(기존 프로젝트 패턴대로), CSS 텍스트
 * 안에 필요한 규칙이 올바른 미디어 쿼리 블록 안에 있는지를 정규식으로 확인하는 수준에 그친다.
 * 실제 뷰포트별 렌더링은 npm run dev로 수동 QA해야 한다(RoverLab_개발_스펙.md 참고).
 */

const css = readFileSync(fileURLToPath(new URL('../src/style.css', import.meta.url)), 'utf8')

/** css 문자열에서 `@media (...) { ... }` 최상위 블록 하나를 중괄호 균형을 맞춰 잘라낸다. */
function extractMediaBlock(css, mediaSelector) {
  const start = css.indexOf(mediaSelector)
  assert.ok(start >= 0, `"${mediaSelector}" 미디어 쿼리를 찾지 못했다`)

  const openBrace = css.indexOf('{', start)
  let depth = 0
  let i = openBrace
  for (; i < css.length; i++) {
    if (css[i] === '{') depth++
    else if (css[i] === '}') {
      depth--
      if (depth === 0) break
    }
  }
  return css.slice(openBrace + 1, i)
}

test('max-width:900px 블록 안에서 .stage-column이 order:-1로 먼저 오게 배치된다', () => {
  const block900 = extractMediaBlock(css, '@media (max-width: 900px)')
  assert.match(
    block900,
    /\.stage-column\s*\{[^}]*order:\s*-1[^}]*\}/,
    '.stage-column { order: -1 } 규칙이 900px 블록 안에 없다 - 미로가 다시 스크롤 맨 아래로 밀릴 수 있다',
  )
  // 좌측 조작 패널이 sticky 사이드바에서 일반 흐름으로 풀리는 기존 규칙도 함께 있어야
  // 1열 스택 자체가 정상 동작한다(이 테스트가 다루는 회귀와 직접 연관된 전제조건).
  assert.match(block900, /\.control-column\s*\{[^}]*position:\s*static[^}]*\}/)
})

test('max-width:620px 블록에서 비교표 가로 스크롤은 의도된 동작으로 유지된다', () => {
  const block620 = extractMediaBlock(css, '@media (max-width: 620px)')
  assert.match(
    block620,
    /\.compare-table\s*\{[^}]*overflow-x:\s*auto[^}]*\}/,
    '.compare-table의 overflow-x:auto가 없다 - 이건 열이 많은 표를 위한 의도된 동작이라 QA에서 깨짐으로 오판하면 안 된다',
  )
})

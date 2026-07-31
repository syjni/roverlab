import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const simulatorSource = readFileSync(new URL('../src/ui/SimulatorPage.js', import.meta.url), 'utf8')
const styleSource = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8')
const introSource = readFileSync(new URL('../docs/intro.html', import.meta.url), 'utf8')

test('코드 로드와 drive(sensor) 오류는 전용 error 상태를 사용한다', () => {
  assert.match(simulatorSource, /message\.startsWith\('코드 로드 실패:'\)/)
  assert.match(simulatorSource, /message\.startsWith\('drive\(sensor\) 오류:'\)/)
  assert.match(styleSource, /#drive-status\[data-status='error'\][\s\S]*?var\(--rl-color-error\)/)
})

test('두 페이지는 focus-visible 판정과 무관한 키보드 포커스 링 보조 규칙을 갖는다', () => {
  assert.match(styleSource, /\.simulator-page button:focus/)
  assert.match(introSource, /\.intro-page :focus/)
})

test('모바일 내비게이션과 터치 컨트롤 보정은 breakpoint 안에 유지된다', () => {
  assert.match(styleSource, /@media \(max-width: 390px\)[\s\S]*?topnav-link\[href="#compare-title"\]/)
  assert.match(styleSource, /@media \(max-width: 900px\)[\s\S]*?sensor-config-select[\s\S]*?min-height: 40px/)
})

test('소개 페이지 섹션 헤더는 시뮬레이터의 flex 규칙을 상속하지 않는다', () => {
  assert.match(introSource, /\.intro-page \.section-head \{ display: block; \}/)
})

test('슬라이더는 이전 주황색 대신 Soft Pixel 보라색 토큰을 사용한다', () => {
  const trackRule = styleSource.match(/\.slider-field input\[type='range'\] \{[\s\S]*?\n\}/)?.[0] ?? ''
  const focusRule = styleSource.match(/\.slider-field input\[type='range'\]:focus-visible \{[\s\S]*?\n\}/)?.[0] ?? ''

  assert.match(trackRule, /var\(--rl-color-primary-strong\)/)
  assert.match(trackRule, /var\(--rl-color-primary\)/)
  assert.doesNotMatch(`${trackRule}\n${focusRule}`, /242,\s*138,\s*15/)
})

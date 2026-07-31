import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/*
 * Phase 5 회귀 방지용.
 *
 * 원래 버그: index.html의 상단 네비게이션이 항상 "/docs/intro.html"(절대경로)을 가리켰는데,
 * vite.config.js에는 index.html만 엔트리로 등록돼 있어서 docs/intro.html이 빌드 산출물에
 * 아예 없었다 - 배포본에서 "소개" 링크가 확실히 404였다. 여기서는 (1) 두 엔트리가 모두
 * vite 설정에 등록돼 있는지, (2) 페이지 이동용 <a href>가 서브패스 배포에서도 깨지지 않게
 * 절대경로("/...")가 아니라 상대경로("./...")로 돼 있는지를 고정한다.
 */

const root = fileURLToPath(new URL('..', import.meta.url))
const indexHtml = readFileSync(`${root}/index.html`, 'utf8')
const introHtml = readFileSync(`${root}/docs/intro.html`, 'utf8')
const showcaseHtml = readFileSync(`${root}/showcase.html`, 'utf8')
const viteConfig = readFileSync(`${root}/vite.config.js`, 'utf8')

test('vite.config.js는 시뮬레이터와 두 소개 페이지를 모두 빌드 엔트리로 등록한다', () => {
  assert.match(viteConfig, /rollupOptions/, 'rollupOptions.input 설정 자체가 없다')
  assert.match(viteConfig, /(['"`])\.\/index\.html\1|new URL\(\s*(['"`])\.\/index\.html\2/, 'index.html이 엔트리로 없다')
  assert.match(
    viteConfig,
    /(['"`])\.\/docs\/intro\.html\1|new URL\(\s*(['"`])\.\/docs\/intro\.html\2/,
    'docs/intro.html이 엔트리로 없다 - 이 파일이 없으면 배포본에서 소개 링크가 404다',
  )
  assert.match(
    viteConfig,
    /(['"`])\.\/showcase\.html\1|new URL\(\s*(['"`])\.\/showcase\.html\2/,
    'showcase.html이 엔트리로 없다 - 공식 소개 링크가 배포본에서 404가 된다',
  )
})

test('서브패스 배포에서도 페이지 이동이 깨지지 않도록 base가 상대경로다', () => {
  assert.match(viteConfig, /base\s*:\s*(['"`])\.\/\1/, "base: './' 설정이 없다")
})

test('index.html의 상단 네비게이션 <a href>는 절대경로("/"로 시작)가 아니다', () => {
  const navLinks = [...indexHtml.matchAll(/class="(?:brand|topnav-link)"[^>]*href="([^"]*)"/g)].map((m) => m[1])
  assert.ok(navLinks.length >= 3, '브랜드/topnav-link href를 찾지 못했다')
  for (const href of navLinks) {
    assert.ok(!href.startsWith('/'), `절대경로로 남은 네비게이션 링크: "${href}"`)
  }
  // "소개" 링크가 실제로 showcase.html을 가리키는지도 함께 확인한다(엔트리만 등록하고
  // 링크 자체를 안 고치는 실수를 잡는다).
  assert.ok(indexHtml.includes('href="./showcase.html"'), 'index.html에 공식 소개 페이지로 가는 상대경로 링크가 없다')
})

test('showcase.html은 시뮬레이터로 돌아가는 상대경로 링크를 사용한다', () => {
  assert.ok(showcaseHtml.includes('href="./"'), 'showcase.html에 시뮬레이터로 돌아가는 링크가 없다')
  assert.doesNotMatch(showcaseHtml, /(?:href|src)="\/(?!\/)/)
})

test('docs/intro.html의 상단 네비게이션도 절대경로가 아니고, 시뮬레이터로 돌아가는 링크가 있다', () => {
  const navLinks = [...introHtml.matchAll(/class="(?:brand|topnav-link)"[^>]*href="([^"]*)"/g)].map((m) => m[1])
  assert.ok(navLinks.length >= 3, '소개 페이지에서 브랜드/topnav-link href를 찾지 못했다')
  for (const href of navLinks) {
    assert.ok(!href.startsWith('/'), `절대경로로 남은 네비게이션 링크: "${href}"`)
  }
  assert.ok(introHtml.includes('href="../"'), 'docs/intro.html에 상위(시뮬레이터)로 돌아가는 상대경로 링크가 없다')
})

test('docs/intro.html은 src/style.css를 링크해 대시보드와 토큰을 공유한다', () => {
  assert.match(introHtml, /<link[^>]*rel="stylesheet"[^>]*href="\.\.\/src\/style\.css"/, 'src/style.css를 불러오는 링크가 없다')
})

/*
 * 톤 통일 - 다크 모드 전용 블록을 뺐다(대시보드 자체가 고정 톤이라 이 페이지만 다크 배리언트를
 * 유지하면 톤이 갈린다). 나중에 실수로 다시 추가되는 것을 잡는다.
 */
test('docs/intro.html에는 다크 모드 전용 CSS 블록이 없다', () => {
  assert.doesNotMatch(introHtml, /prefers-color-scheme:\s*dark/)
  assert.doesNotMatch(introHtml, /data-theme=["']dark["']/)
})

test('docs/intro.html에는 이탤릭 스타일이 남아있지 않다(대시보드는 이탤릭을 쓰지 않는다)', () => {
  assert.doesNotMatch(introHtml, /font-style:\s*italic/)
})

// docs/intro.html -> dist/intro-artifact.html
//
// 왜 필요한가: docs/intro.html은 2.9MB인데 그중 2.5MB+가 base64 mp4, 0.3MB가 base64
// png다(실제 마크업은 20KB 안팎). 이 크기를 대화 출력이나 도구 호출로 옮기는 건
// 사실상 불가능하므로, 반드시 노드 스크립트로 디스크 -> 디스크로 조립한다. 수동으로
// 복사본을 만들지 않는 이유는 원본(docs/intro.html)이 바뀔 때마다 두 파일이 어긋나기
// 때문이다 - 이 스크립트를 다시 돌리면 항상 최신 원본 기준으로 재생성된다.
//
// Claude Artifacts는 외부 리소스(CDN, <link>, 상대경로 파일)를 못 불러온다(CSP +
// 형제 파일 없음). 그래서 이 스크립트는 세 가지를 처리한다:
//   1. <link rel="stylesheet" href="../src/style.css">를 style.css 전문을 담은
//      <style> 블록으로 치환한다. 일부 규칙만 골라 넣지 않는 이유: intro.html
//      자체 <style>은 페이지 고유 스타일만 담고 있고, 상단바(.topbar/.brand/.topnav
//      등)는 src/style.css에만 정의돼 있다. 전문을 통째로 넣어야 지금 브라우저가
//      렌더링하는 것과 정확히 같은 결과가 보장된다(style.css는 44KB뿐이라 부담 없음).
//   2. favicon <link>을 data URI로 바꾼다(favicon.svg는 형제 파일이라 Artifact에서
//      못 읽는다).
//   3. Artifact에는 형제 페이지(index.html, 즉 "시뮬레이터")가 없어서 죽는 두 링크
//      (brand 로고, 상단 네비 "시뮬레이터")를 비활성 텍스트로 바꾼다 - 사용자 확인:
//      기존 "준비 중" 배지와 같은 패턴을 재사용하기로 함.
//
// 사용법: npm run build:artifact  ->  dist/intro-artifact.html

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const rootDir = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const introPath = path.join(rootDir, 'docs/intro.html')
const styleCssPath = path.join(rootDir, 'src/style.css')
const faviconPath = path.join(rootDir, 'public/favicon.svg')
const outPath = path.join(rootDir, 'dist/intro-artifact.html')

let html = readFileSync(introPath, 'utf8')
const styleCss = readFileSync(styleCssPath, 'utf8')
const faviconSvg = readFileSync(faviconPath)

function replaceOnce(source, label, oldStr, newStr) {
  const idx = source.indexOf(oldStr)
  if (idx === -1) {
    throw new Error(`[build-artifact] 예상한 패턴을 찾지 못했다 (${label}). docs/intro.html이 바뀌었다면 이 스크립트도 같이 손봐야 한다.`)
  }
  if (source.indexOf(oldStr, idx + oldStr.length) !== -1) {
    throw new Error(`[build-artifact] 패턴이 두 곳 이상에서 발견됐다 (${label}) - 의도치 않은 곳까지 바뀔 수 있어 중단한다.`)
  }
  return source.slice(0, idx) + newStr + source.slice(idx + oldStr.length)
}

// 1) src/style.css <link> -> 전문 인라인 <style>
html = replaceOnce(
  html,
  'style.css <link>',
  '<link rel="stylesheet" href="../src/style.css" />',
  `<style>\n/* --- src/style.css 전문을 그대로 인라인 (scripts/build-artifact.mjs가 생성) --- */\n${styleCss}\n</style>`
)

// 2) favicon <link> -> data URI
html = replaceOnce(
  html,
  'favicon <link>',
  '<link rel="icon" type="image/svg+xml" href="../favicon.svg" />',
  `<link rel="icon" type="image/svg+xml" href="data:image/svg+xml;base64,${faviconSvg.toString('base64')}" />`
)

// 3) brand 로고 링크 -> 비활성 텍스트 (형제 페이지가 없어 href="../"가 죽는다)
html = replaceOnce(
  html,
  'brand 로고 여는 태그',
  '<a class="brand" href="../">',
  '<span class="brand" aria-disabled="true">'
)
html = replaceOnce(
  html,
  'brand 로고 닫는 태그',
  `        </span>\n      </a>\n\n      <nav class="topnav" aria-label="주요 메뉴">`,
  `        </span>\n      </span>\n\n      <nav class="topnav" aria-label="주요 메뉴">`
)

// 4) 상단 네비 "시뮬레이터" 링크 -> 비활성 텍스트 (기존 "준비 중" 배지와 같은 패턴)
html = replaceOnce(
  html,
  '"시뮬레이터" 네비 링크',
  '<a class="topnav-link" href="../">시뮬레이터</a>',
  `<span class="topnav-link is-pending" aria-disabled="true">\n          시뮬레이터 <em>별도 배포 예정</em>\n        </span>`
)

mkdirSync(path.dirname(outPath), { recursive: true })
writeFileSync(outPath, html)

const sizeMb = (Buffer.byteLength(html) / (1024 * 1024)).toFixed(2)
console.log(`[build-artifact] dist/intro-artifact.html 생성 완료 (${sizeMb}MB)`)

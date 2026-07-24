import Prism from 'prismjs'
import 'prismjs/themes/prism-tomorrow.css'

/**
 * 코드 문법 강조 오버레이 (main.js에서 분리, Phase 1).
 *
 * 실제 입력은 투명하게 만든 <textarea>가 그대로 받고(값/커서/선택 영역 등 기존 로직은 손 안
 * 대고 그대로 재사용), 그 아래 깔린 <pre><code>에 Prism.js로 하이라이트한 HTML을 렌더링해서
 * VSCode처럼 색이 입혀진 것처럼 보이게 한다("가짜 에디터" 오버레이 기법).
 *
 * @param {{codeInput: HTMLTextAreaElement, highlightCode: Element|null, highlightPre: Element|null}} options
 * @returns {{update(): void}}
 */
export function createCodeHighlighter({ codeInput, highlightCode, highlightPre }) {
  function syncScroll() {
    if (!highlightPre) return
    highlightPre.scrollTop = codeInput.scrollTop
    highlightPre.scrollLeft = codeInput.scrollLeft
  }

  function update() {
    if (!highlightCode) return
    // 마지막 개행 뒤의 빈 줄도 <pre>가 높이에 포함하도록 보이지 않는 공백 하나만 보탠다.
    const source = codeInput.value.endsWith('\n') ? `${codeInput.value} ` : codeInput.value
    highlightCode.innerHTML = Prism.highlight(source, Prism.languages.javascript, 'javascript')
    syncScroll()
  }

  // textarea가 세로/가로로 스크롤되면(긴 코드) 하이라이트 레이어도 같이 스크롤해서 어긋나지 않게 한다.
  codeInput.addEventListener('scroll', syncScroll)
  codeInput.addEventListener('input', update)
  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(syncScroll).observe(codeInput)
  }

  return { update }
}

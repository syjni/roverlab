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
  function update() {
    if (!highlightCode) return
    // 마지막 줄이 개행으로 끝나면 textarea에는 그만큼 빈 줄이 보이는데, <pre>는 트레일링
    // 개행 하나를 그대로 렌더링하면 높이가 줄어들 수 있어 개행을 하나 더 붙여 높이를 맞춘다.
    highlightCode.innerHTML = Prism.highlight(codeInput.value, Prism.languages.javascript, 'javascript') + '\n'
  }

  // textarea가 세로/가로로 스크롤되면(긴 코드) 하이라이트 레이어도 같이 스크롤해서 어긋나지 않게 한다.
  codeInput.addEventListener('scroll', () => {
    if (!highlightPre) return
    highlightPre.scrollTop = codeInput.scrollTop
    highlightPre.scrollLeft = codeInput.scrollLeft
  })
  codeInput.addEventListener('input', update)

  return { update }
}

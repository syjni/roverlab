import './style.css'
import { mountSimulatorPage } from './ui/SimulatorPage.js'

// Phase 1 리팩터링: 이 파일은 더 이상 시뮬레이션 로직/DOM 배선을 직접 갖지 않는다.
// - 실제 시뮬레이션 상태/루프: src/engine/SimulationEngine.js
// - 캔버스 리사이즈, 코드 문법 강조, DOM 이벤트 배선: src/ui/*
// main.js는 오류 배너 연결 + 페이지 마운트만 담당하는 부트스트랩으로 축소했다.

const errorBanner = document.querySelector('#error-banner')

/** 사용자에게 보이는 배너로 오류를 알린다 (7일차: 오류 처리). 콘솔에도 원본 에러를 남긴다. */
function showFatalError(message, error) {
  if (error) console.error(message, error)
  errorBanner.textContent = message
  errorBanner.classList.remove('hidden')
  const runStatus = document.querySelector('#run-status')
  if (runStatus) {
    runStatus.textContent = '오류'
    runStatus.dataset.status = 'error'
  }
}

window.addEventListener('error', (event) => {
  showFatalError('예상치 못한 오류가 발생했어요. 페이지를 새로고침해 주세요.', event.error)
})
window.addEventListener('unhandledrejection', (event) => {
  showFatalError('예상치 못한 오류가 발생했어요. 페이지를 새로고침해 주세요.', event.reason)
})

mountSimulatorPage({ onFatalError: showFatalError })

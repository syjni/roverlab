/**
 * 마지막 호출로부터 wait ms 동안 추가 호출이 없을 때만 fn을 실행한다.
 *
 * 왜 필요한가: 모터 출력/회전 민감도/감속 슬라이더는 드래그 한 번에 input 이벤트가 수십~수백 번
 * 발생한다. "변경할 때마다 설정을 저장한다"를 그대로 적용하면 드래그 한 번에 localStorage.setItem이
 * 그만큼 불려 불필요한 직렬화 비용과 쓰기가 쌓인다. 저장은 드래그가 끝난 뒤 한 번이면 충분하다.
 *
 * @param {Function} fn
 * @param {number} wait
 * @returns {Function & {cancel(): void, flush(): void}}
 */
export function debounce(fn, wait) {
  let timer = null
  let lastArgs = []

  function debounced(...args) {
    lastArgs = args
    clearTimeout(timer)
    timer = setTimeout(() => {
      timer = null
      fn(...lastArgs)
    }, wait)
  }

  /** 예약된 실행을 취소한다(실행하지 않는다). */
  debounced.cancel = () => {
    clearTimeout(timer)
    timer = null
  }

  /** 예약된 실행이 있으면 기다리지 않고 즉시 실행한다. */
  debounced.flush = () => {
    if (timer === null) return
    clearTimeout(timer)
    timer = null
    fn(...lastArgs)
  }

  return debounced
}

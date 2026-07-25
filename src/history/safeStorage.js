/**
 * localStorage 접근을 한 곳에서만 시도한다.
 *
 * 이제 저장소를 쓰는 곳이 세 군데(커스텀 미로 목록, 실행 기록, 비교 목록)라서, "쓸 수 있는지
 * 확인하는 방법"이 흩어지면 각자 다르게 실패한다. 여기서만 판단하고 결과를 나눠 쓴다.
 */

/** 테스트/폴백용 인메모리 저장소 (localStorage와 같은 인터페이스). */
export function createMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial))
  return {
    getItem(key) {
      return map.has(key) ? map.get(key) : null
    },
    setItem(key, value) {
      map.set(key, String(value))
    },
    removeItem(key) {
      map.delete(key)
    },
  }
}

/**
 * 실제 브라우저 localStorage를 "쓸 수 있으면" 돌려준다. 아니면 null.
 *
 * 참조 자체가 던지는 환경이 있다(서드파티 쿠키 차단, 일부 사파리 프라이빗 모드). 그래서
 * 존재 확인만으로는 부족하고 실제 쓰기 probe까지 해본다. Node 테스트 환경에서는 항상 null이다.
 */
export function getSafeLocalStorage() {
  try {
    const storage = globalThis.localStorage
    if (!storage) return null
    const probeKey = '__roverlab_probe__'
    storage.setItem(probeKey, '1')
    storage.removeItem(probeKey)
    return storage
  } catch {
    return null
  }
}

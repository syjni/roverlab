/**
 * 사용자가 작성한 코드 문자열에서 전역 `drive` 함수를 추출한다.
 * Worker 안에서도, Node 테스트 환경에서도 동일하게 동작하도록
 * self/window 같은 브라우저 전역에는 의존하지 않는 순수 함수로 만든다.
 *
 * 사용자 코드는 아래처럼 최상위에 drive 함수를 정의하는 것을 기대한다:
 *   function drive(sensor) { return { forward: true }; }
 *
 * new Function은 호출부의 지역 스코프에서 격리되어 실행되지만 완전한 샌드박스는 아니다
 * (전역 객체 접근 자체는 막지 못함). 무한루프 방어는 이 함수의 역할이 아니라
 * DriveRunner의 타임아웃 + Worker 종료(terminate)로 처리한다.
 */
export function extractDriveFunction(code) {
  const runner = new Function(
    `
    "use strict";
    ${code}
    if (typeof drive !== 'function') {
      return null;
    }
    return drive;
    `
  )

  return runner()
}

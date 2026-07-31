import { defineConfig } from 'vite'
import { fileURLToPath } from 'node:url'

// 기본 개발 서버 포트(5173)를 다른 프로그램이 이미 쓰고 있어서 3000번으로 바꿨다.
// 3000번도 사용 중이면 Vite가 자동으로 다음 빈 포트를 찾아 콘솔에 실제 사용 포트를 알려준다.
export default defineConfig({
  // Phase 5: GitHub Pages 같은 서브패스 배포에서도 그대로 동작하도록 상대 base를 쓴다.
  // index.html/docs/intro.html의 <a href>도 절대경로("/...")가 아니라 상대경로("./...")로
  // 맞춰뒀다 - base만 상대로 바꾸고 링크는 절대경로로 남겨두면 페이지 이동은 여전히 깨진다.
  base: './',
  server: {
    port: 3000,
  },
  preview: {
    port: 3000,
  },
  build: {
    // 이 리포가 실행되는 샌드박스의 마운트 파일시스템은 파일 삭제(unlink)를 허용하지
    // 않는다(rename/overwrite는 됨). emptyOutDir 기본값(true)은 빌드 전에 기존 dist/를
    // rm -rf로 비우려다 EPERM으로 실패한다. false로 두면 기존 dist를 지우지 않고 파일만
    // 덮어써서 빌드가 통과한다 - 대신 콘텐츠 해시가 바뀐 옛 번들 파일이 dist에 남을 수
    // 있는데, 이건 매 빌드마다 dist_old_* 백업이 쌓이는 것보다 훨씬 나은 트레이드오프다
    // (R2에서 이미 dist_old_* 3개를 정리했다 - 그 패턴을 다시 만들지 않기 위함).
    emptyOutDir: false,
    rollupOptions: {
      // 소개 페이지(docs/intro.html)를 실제 빌드 산출물에 포함시킨다 - 지금까지는
      // index.html만 엔트리였어서, dist/index.html의 "소개" 링크가 배포본에서 404였다.
      // src/style.css 토큰을 공유하려면(docs/intro.html의 <link rel="stylesheet">) 이렇게
      // 멀티 엔트리로 등록해야 vite가 그 CSS도 함께 처리·번들링한다.
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        intro: fileURLToPath(new URL('./docs/intro.html', import.meta.url)),
        showcase: fileURLToPath(new URL('./showcase.html', import.meta.url)),
      },
    },
  },
})

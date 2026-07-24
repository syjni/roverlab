import { defineConfig } from 'vite'

// 기본 개발 서버 포트(5173)를 다른 프로그램이 이미 쓰고 있어서 3000번으로 바꿨다.
// 3000번도 사용 중이면 Vite가 자동으로 다음 빈 포트를 찾아 콘솔에 실제 사용 포트를 알려준다.
export default defineConfig({
  server: {
    port: 3000,
  },
  preview: {
    port: 3000,
  },
})

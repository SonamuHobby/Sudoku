import { defineConfig } from '@playwright/test'

/** 화면 검사는 실제로 빌드한 결과에서, 저장소 계약 검사는 개발 서버에서 소스를 직접 불러와 실행한다. */
export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  workers: 6,
  // 한 판을 끝까지 푸는 시험은 동작마다 화면을 기록하느라 30초를 넘기기도 한다.
  timeout: 60_000,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:4173',
    locale: 'ko-KR',
    viewport: { width: 1280, height: 860 },
    trace: 'retain-on-failure',
  },
  webServer: [
    { command: 'pnpm build && pnpm preview --port 4173 --strictPort', port: 4173 },
    {
      command: 'pnpm dev --port 5273 --strictPort',
      port: 5273,
      env: { VITE_CACHE_DIR: 'node_modules/.vite-e2e' },
    },
  ],
})

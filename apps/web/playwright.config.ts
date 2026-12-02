import { defineConfig, devices } from "@playwright/test";

const PORT = 8787;

export default defineConfig({
  testDir: "./e2e",
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "on-first-retry",
    // 화면 문구는 한국어로 확인한다. 주소에 lang이 없는 방 화면은 브라우저 언어를 따르므로(SPEC Q61)
    // 이 값을 바꾸면 방 화면이 영어가 된다. 영어 화면은 e2e/i18n.spec.ts가 따로 본다
    locale: "ko-KR",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  // 운영과 같은 경로: apps/server Worker가 정적 내보내기(out/)와 /api 를 함께 서빙. 먼저 `pnpm build` 필요
  // 비밀값은 E2E 전용 값 (CI에는 .dev.vars가 없다). Turnstile은 Cloudflare 공개 "항상 통과" 테스트 키
  // 로컬 D1에 판 기록 표를 먼저 만든다 (이미 적용됐으면 건너뜀, SPEC M7-21)
  webServer: {
    command: `pnpm --filter @hocade/server db:migrate:local && pnpm --filter @hocade/server exec wrangler dev --port ${PORT} --var AUTH_SECRET:e2e-only-auth-secret --var TURNSTILE_SECRET_KEY:1x0000000000000000000000000000000AA`,
    url: `http://localhost:${PORT}/api/health`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});

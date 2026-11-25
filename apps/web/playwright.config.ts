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
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  // 운영과 같은 경로: apps/server Worker가 정적 내보내기(out/)와 /api 를 함께 서빙. 먼저 `pnpm build` 필요
  // AUTH_SECRET은 E2E 전용 값 (CI에는 .dev.vars가 없다)
  webServer: {
    command: `pnpm --filter @hocade/server exec wrangler dev --port ${PORT} --var AUTH_SECRET:e2e-only-auth-secret`,
    url: `http://localhost:${PORT}/api/health`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});

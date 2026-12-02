import path from "node:path";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

// 테스트 D1에 판 기록 마이그레이션을 적용한다 (test/applyMigrations.ts, SPEC M7-21)
const migrations = await readD1Migrations(path.join(import.meta.dirname, "drizzle"));

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc" },
      // 테스트 전용 값. 실제 키는 .dev.vars(로컬)·wrangler secret(원격)
      miniflare: {
        bindings: {
          AUTH_SECRET: "test-only-auth-secret",
          TURNSTILE_SECRET_KEY: "test-only-turnstile-secret",
          TEST_MIGRATIONS: migrations,
        },
      },
    }),
  ],
  test: {
    setupFiles: ["./test/applyMigrations.ts"],
  },
});

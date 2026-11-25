import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc" },
      // 테스트 전용 값. 실제 키는 .dev.vars(로컬)·wrangler secret(원격)
      miniflare: {
        bindings: {
          AUTH_SECRET: "test-only-auth-secret",
          TURNSTILE_SECRET_KEY: "test-only-turnstile-secret",
        },
      },
    }),
  ],
});

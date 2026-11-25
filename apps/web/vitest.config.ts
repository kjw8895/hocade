import { defineConfig } from "vitest/config";

// 웹 단위 테스트: 순수 로직(lib/*)만. DOM·화면 동작은 Playwright(e2e/)가 맡는다
export default defineConfig({
  test: {
    include: ["lib/**/*.test.ts"],
    environment: "node",
  },
});

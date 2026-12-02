// 테스트 파일마다 D1에 판 기록 표를 만든다 (vitest.config.ts setupFiles). 이미 적용됐으면 건너뛴다
import { applyD1Migrations, type D1Migration } from "cloudflare:test";
import { env } from "cloudflare:workers";

await applyD1Migrations(
  env.DB,
  (env as unknown as { TEST_MIGRATIONS: D1Migration[] }).TEST_MIGRATIONS,
);

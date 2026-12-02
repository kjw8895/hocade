// 마이그레이션 SQL 만들기 (`pnpm --filter @hocade/server db:generate`). 적용은 wrangler d1 migrations가 한다 (INFRA §4)
import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "sqlite",
  schema: "./db/schema.ts",
  out: "./drizzle",
});

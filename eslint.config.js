import js from "@eslint/js";
import nextPlugin from "@next/eslint-plugin-next";
import prettier from "eslint-config-prettier";
import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";

export default defineConfig(
  globalIgnores([
    "**/node_modules/",
    "**/out/",
    "**/.next/",
    "**/dist/",
    "**/.wrangler/",
    "**/next-env.d.ts",
    "**/test-results/",
    "**/playwright-report/",
  ]),
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    name: "hocade/web-next",
    files: ["apps/web/**/*.{js,jsx,ts,tsx}"],
    plugins: { "@next/next": nextPlugin },
    settings: { next: { rootDir: "apps/web/" } },
    rules: {
      ...nextPlugin.configs.recommended.rules,
      ...nextPlugin.configs["core-web-vitals"].rules,
    },
  },
  {
    // ARCHITECTURE §4 규칙 1: 서버·브라우저 양쪽에서 도는 코드는 Phaser·React·Cloudflare·DOM 금지
    name: "hocade/portable-code",
    files: ["packages/shared/**/*.ts", "packages/games/*/rules.ts", "packages/games/*/manifest.ts"],
    rules: {
      "@typescript-eslint/no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["phaser", "phaser/*"],
              allowTypeImports: true,
              message:
                "공용·규칙 코드에서는 Phaser를 `import type`으로만 참조한다 (ARCHITECTURE §4, §5.4).",
            },
            {
              group: [
                "react",
                "react/*",
                "react-dom",
                "react-dom/*",
                "next",
                "next/*",
                "cloudflare:*",
                "@cloudflare/*",
                "partysocket",
                "partysocket/*",
              ],
              message:
                "공용·규칙 코드는 React·Next·Cloudflare를 import할 수 없다 (ARCHITECTURE §4).",
            },
          ],
        },
      ],
      "no-restricted-globals": [
        "error",
        ...["window", "document", "navigator", "location", "localStorage", "sessionStorage"].map(
          (name) => ({ name, message: "공용·규칙 코드에서는 DOM을 쓸 수 없다 (ARCHITECTURE §4)." }),
        ),
      ],
    },
  },
  {
    // 로컬 개발용 Node 스크립트 (봇 클라이언트 등). Node 22+의 전역을 쓴다
    name: "hocade/node-scripts",
    files: ["apps/*/scripts/**/*.{js,mjs}", "scripts/**/*.{js,mjs}"],
    languageOptions: {
      globals: Object.fromEntries(
        [
          "console",
          "process",
          "fetch",
          "WebSocket",
          "setTimeout",
          "setInterval",
          "clearInterval",
          "performance",
        ].map((name) => [name, "readonly"]),
      ),
    },
  },
  prettier,
);

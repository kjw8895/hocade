// 만국기 국기 그림 가져오기 (M5-12). flag-icons(MIT) 패키지에서 UN 193개국 4:3 SVG를 복사하고
// 코드 → 파일 URL 표(packages/games/flags/flagUrls.ts)를 만든다. 국기 목록이 바뀌거나 flag-icons를 올릴 때만 돌린다.
//
//   npm pack flag-icons && tar xzf flag-icons-*.tgz     # package/ 폴더가 생긴다
//   node scripts/vendor-flags.mjs <package 폴더>
//
// 국기 목록은 packages/games/flags/data.ts의 COUNTRIES가 기준이다. 의존성 없음 (Node 22+).
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const GAME = path.join(ROOT, "packages/games/flags");
const OUT = path.join(GAME, "assets/flags");

const src = process.argv[2];
if (!src || !existsSync(path.join(src, "flags/4x3"))) {
  console.error("사용법: node scripts/vendor-flags.mjs <flag-icons package 폴더>");
  process.exit(1);
}
const pkg = JSON.parse(readFileSync(path.join(src, "package.json"), "utf8"));

// data.ts는 TS라 import하지 않고 COUNTRIES 블록에서 코드만 읽는다
const data = readFileSync(path.join(GAME, "data.ts"), "utf8");
const block = data.slice(data.indexOf("export const COUNTRIES"), data.indexOf("};"));
const codes = [...block.matchAll(/\b([a-z]{2}): "/g)].map((m) => m[1]);
if (codes.length !== 193) {
  console.error(`COUNTRIES에서 읽은 국가 수가 193이 아님: ${codes.length}`);
  process.exit(1);
}

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
let bytes = 0;
for (const code of codes) {
  const from = path.join(src, "flags/4x3", `${code}.svg`);
  if (!existsSync(from)) {
    console.error(`flag-icons에 없음: ${code}`);
    process.exit(1);
  }
  copyFileSync(from, path.join(OUT, `${code}.svg`));
  bytes += readFileSync(from).length;
}
writeFileSync(
  path.join(OUT, "LICENSE"),
  `국기 그림: flag-icons ${pkg.version} (https://github.com/lipis/flag-icons), MIT 라이선스\n\n` +
    readFileSync(path.join(src, "LICENSE"), "utf8"),
);

const lines = codes.map((c) => `  ${c}: new URL("./assets/flags/${c}.svg", import.meta.url).href,`);
writeFileSync(
  path.join(GAME, "flagUrls.ts"),
  `// 생성 파일 (scripts/vendor-flags.mjs, flag-icons ${pkg.version}). 손으로 고치지 않는다.
// 번들러가 파일마다 따로 내보내고, 씬은 판에 나온 국기만 불러온다 (scene.ts preload)
export const FLAG_URLS: Readonly<Record<string, string>> = {
${lines.join("\n")}
};
`,
);
console.log(`국기 ${codes.length}개 복사 (${(bytes / 1024).toFixed(0)} KiB), flagUrls.ts 생성`);

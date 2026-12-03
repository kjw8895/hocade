// M6-4: 게임 소개 페이지에 넣을 스크린샷을 데모 화면에서 찍어 public/games/ 에 저장한다.
// 그림 속 안내 글자가 화면 언어를 따르므로 언어마다 찍는다. 저장 위치는 gameShotSrc와 같다 (SPEC M10-39)
// 평소 E2E에서는 건너뛴다 (파일을 쓰므로). 다시 찍기: pnpm --filter @hocade/web screenshots
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { gameShotSrc, publicGameIds } from "../lib/gameInfo";
import { LOCALE_KEY, LOCALES } from "../lib/i18n/locale";
import { expect, test } from "./helpers";

/** 게임마다 "보여 줄 만한 장면"이 되는 데 걸리는 시간 */
const WAIT_MS: Record<string, number> = {
  // 외우기 18초가 지나 카드가 깔린 뒤
  flags: 19_000,
  // 스톱워치가 돌아가는 중
  "ten-seconds": 3_000,
};

/** PNG 머리말(IHDR)에서 가로·세로를 읽는다 */
function pngSize(path: string): [number, number] {
  const head = readFileSync(path).subarray(16, 24);
  return [head.readUInt32BE(0), head.readUInt32BE(4)];
}

test.skip(!process.env.HOCADE_SCREENSHOTS, "스크린샷 생성은 따로 돌린다 (HOCADE_SCREENSHOTS=1)");

// 세로 캔버스(720×1280)를 큼직하게 담는 창
test.use({ viewport: { width: 900, height: 1600 } });
// 언어마다 게임 13개 × 2.5~19초
test.setTimeout(360_000);

test("데모 화면을 언어마다 public/games 에 저장하고 크기 목록을 쓴다", async ({ page }) => {
  const sizes: Record<string, [number, number]> = {};
  for (const lang of LOCALES) {
    // 데모 페이지는 주소에 lang이 없어 저장된 언어를 따른다 (ClientIntlProvider)
    await page.addInitScript(({ key, value }) => localStorage.setItem(key, value), {
      key: LOCALE_KEY,
      value: lang,
    });
    for (const id of publicGameIds()) {
      await page.goto(`/dev/${id}`);
      await expect(page.locator("html")).toHaveAttribute("lang", lang);
      const canvas = page.locator("[data-testid=game-canvas]");
      await expect(canvas.locator("canvas")).toHaveCount(1, { timeout: 30_000 });
      await page.waitForTimeout(WAIT_MS[id] ?? 2_500);
      const path = `public${gameShotSrc(id, lang)}`;
      mkdirSync(dirname(path), { recursive: true });
      await canvas.screenshot({ path });
      // 같은 캔버스라 언어마다 크기가 같다. 다르면 sizes.json 하나로는 자리를 못 잡는다
      const size = pngSize(path);
      if (sizes[id]) expect(size, `${lang} ${id}`).toEqual(sizes[id]);
      sizes[id] = size;
    }
  }
  // 화면이 그림 자리를 미리 잡아 글이 밀리지 않게 한다 (CLS, RESEARCH §7)
  writeFileSync("public/games/sizes.json", `${JSON.stringify(sizes, null, 2)}\n`);
});

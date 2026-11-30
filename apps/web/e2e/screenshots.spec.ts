// M6-4: 게임 소개 페이지에 넣을 스크린샷을 데모 화면에서 찍어 public/games/ 에 저장한다.
// 평소 E2E에서는 건너뛴다 (파일을 쓰므로). 다시 찍기: pnpm --filter @hocade/web screenshots
import { readFileSync, writeFileSync } from "node:fs";
import { publicGameIds } from "../lib/gameInfo";
import { expect, test } from "./helpers";

/** 게임마다 "보여 줄 만한 장면"이 되는 데 걸리는 시간 */
const WAIT_MS: Record<string, number> = {
  // 외우기 18초가 지나 카드가 깔린 뒤
  flags: 19_000,
  // 스톱워치가 돌아가는 중
  "ten-seconds": 3_000,
  // 무대에 캐릭터가 자리를 잡은 뒤
  "poke-out": 3_000,
};

/** PNG 머리말(IHDR)에서 가로·세로를 읽는다 */
function pngSize(path: string): [number, number] {
  const head = readFileSync(path).subarray(16, 24);
  return [head.readUInt32BE(0), head.readUInt32BE(4)];
}

test.skip(!process.env.HOCADE_SCREENSHOTS, "스크린샷 생성은 따로 돌린다 (HOCADE_SCREENSHOTS=1)");

// 세로 캔버스(720×1280)를 큼직하게 담는 창
test.use({ viewport: { width: 900, height: 1600 } });
test.setTimeout(180_000);

test("데모 화면을 public/games 에 저장하고 크기 목록을 쓴다", async ({ page }) => {
  const sizes: Record<string, [number, number]> = {};
  for (const id of publicGameIds()) {
    await page.goto(`/dev/${id}`);
    const canvas = page.locator("[data-testid=game-canvas]");
    await expect(canvas.locator("canvas")).toHaveCount(1, { timeout: 30_000 });
    await page.waitForTimeout(WAIT_MS[id] ?? 2_500);
    const path = `public/games/${id}.png`;
    await canvas.screenshot({ path });
    sizes[id] = pngSize(path);
  }
  // 화면이 그림 자리를 미리 잡아 글이 밀리지 않게 한다 (CLS, RESEARCH §7)
  writeFileSync("public/games/sizes.json", `${JSON.stringify(sizes, null, 2)}\n`);
});

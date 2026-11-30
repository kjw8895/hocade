// M2-2: 첫 방문에 게스트 토큰을 받고, 새로고침해도 같은 guestId를 유지한다
import { expect, test, type Page } from "@playwright/test";

const KEY = "hocade.guest";

async function storedGuestId(page: Page): Promise<string> {
  const handle = await page.waitForFunction((key) => {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as { guestId: string }).guestId : null;
  }, KEY);
  return (await handle.jsonValue()) as string;
}

test("새로고침 후에도 같은 guestId", async ({ page }) => {
  await page.goto("/ko");
  const first = await storedGuestId(page);
  expect(first).toMatch(/^g_[A-Za-z0-9_-]{22}$/);

  await page.reload();
  expect(await storedGuestId(page)).toBe(first);
});

test("하루가 지난 토큰은 서버에서 갱신해도 같은 guestId", async ({ page }) => {
  await page.goto("/ko");
  const first = await storedGuestId(page);

  // 받은 시각을 이틀 전으로 돌려 갱신 요청을 유도한다
  await page.evaluate((key) => {
    const v = JSON.parse(localStorage.getItem(key)!) as { savedAt: number };
    v.savedAt -= 2 * 24 * 60 * 60 * 1000;
    localStorage.setItem(key, JSON.stringify(v));
  }, KEY);

  const renewed = page.waitForResponse((r) => r.url().endsWith("/api/guest") && r.status() === 200);
  await page.reload();
  await renewed;
  expect(await storedGuestId(page)).toBe(first);
});

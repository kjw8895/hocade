// M2-13: 로비에서 이모지 반응을 보내면 다른 참가자 화면 위쪽에 보내는 사람과 함께 잠깐 뜬다
// 횟수 제한(연결당 초당 3회)은 시간에 민감해 서버 테스트(apps/server/test/reactions.test.ts)에서 확인한다
import { expect, test, type Browser, type Page } from "@playwright/test";

async function enter(browser: Browser, code: string, nickname: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto(`/${code}`);
  await page.getByLabel("닉네임").fill(nickname);
  await page.getByRole("button", { name: "입장" }).click();
  await expect(page.locator("[data-room-status=lobby]")).toBeVisible();
  return page;
}

const reactionBar = (page: Page) => page.getByRole("group", { name: "반응 보내기" });

test("로비 반응이 보낸 사람 이름과 함께 모두에게 보였다가 사라진다", async ({
  browser,
  request,
}) => {
  const created = await request.post("/api/rooms", {
    data: { turnstileToken: "XXXX.DUMMY.TOKEN.XXXX" },
  });
  const { code } = (await created.json()) as { code: string };
  const alice = await enter(browser, code, "앨리스");
  const bob = await enter(browser, code, "밥");
  await expect(alice.locator('[data-player="밥"]')).toBeVisible();

  await expect(reactionBar(alice).getByRole("button")).toHaveCount(8);
  await reactionBar(alice).getByRole("button", { name: "박수" }).click();
  const onBob = bob.locator('[data-reaction="clap"][data-from="앨리스"]');
  await expect(onBob).toBeVisible();
  await expect(onBob).toContainText("👏");
  await expect(alice.locator('[data-reaction="clap"][data-from="앨리스"]')).toBeVisible();

  await reactionBar(bob).getByRole("button", { name: "광대" }).click();
  await expect(alice.locator('[data-reaction="clown"][data-from="밥"]')).toBeVisible();

  // 잠시 뒤 사라진다 (REACTION_SHOW_MS)
  await expect(bob.locator("[data-reaction]")).toHaveCount(0, { timeout: 10_000 });
});

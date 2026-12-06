// M2-13: 로비에서 이모지 반응을 보내면 다른 참가자 화면에 잠깐 뜬다. M7-14부터 보낸 사람 참가자 줄 옆에 뜬다
// 횟수 제한(연결당 초당 3회)은 시간에 민감해 서버 테스트(apps/server/test/reactions.test.ts)에서 확인한다
// M2-18: FEATURES.reactions로 켜고 끈다. 꺼져 있으면 아래 "이모지 반응"은 건너뛰고 "비활성화"만 돈다
import { FEATURES } from "@hocade/shared";
import type { Browser, Page } from "@playwright/test";
import { createRoom, enter, expect, newPage, test } from "./helpers";

async function join(browser: Browser, code: string, nickname: string): Promise<Page> {
  const page = await newPage(browser);
  await page.goto(`/${code}`);
  await enter(page, nickname);
  return page;
}

const reactionBar = (page: Page) => page.getByRole("group", { name: "반응 보내기" });

test.describe("이모지 반응", () => {
  test.skip(!FEATURES.reactions, "이모지 반응이 꺼져 있다 (M2-18)");

  test("로비 반응이 보낸 사람 줄 옆에 모두에게 보였다가 사라진다", async ({ browser, request }) => {
    const code = await createRoom(request);
    const alice = await join(browser, code, "앨리스");
    const bob = await join(browser, code, "밥");
    await expect(alice.locator('[data-player="밥"]')).toBeVisible();

    await expect(reactionBar(alice).getByRole("button")).toHaveCount(8);
    await reactionBar(alice).getByRole("button", { name: "박수" }).click();
    const onBob = bob.locator('[data-player="앨리스"] [data-reaction="clap"]');
    await expect(onBob).toBeVisible();
    await expect(onBob.getByRole("img", { name: "박수" })).toBeVisible();
    await expect(alice.locator('[data-player="앨리스"] [data-reaction="clap"]')).toBeVisible();
    // 닉네임을 가리지 않고 오른쪽에 뜬다 (2026-12-06 사용자 요청)
    const name = await bob
      .locator('[data-player="앨리스"]')
      .getByText("앨리스", { exact: true })
      .boundingBox();
    const bubble = await onBob.boundingBox();
    expect(bubble!.x).toBeGreaterThanOrEqual(name!.x + name!.width);
    await bob.screenshot({ path: test.info().outputPath("lobby-reaction.png") });
    // 로비에서는 화면 위쪽 표시를 쓰지 않는다
    await expect(bob.locator("[data-reactions]")).toHaveCount(0);

    await reactionBar(bob).getByRole("button", { name: "피식" }).click();
    await expect(alice.locator('[data-player="밥"] [data-reaction="smirk"]')).toBeVisible();

    // 잠시 뒤 사라진다 (REACTION_SHOW_MS)
    await expect(bob.locator("[data-reaction]")).toHaveCount(0, { timeout: 10_000 });
  });
});

test.describe("이모지 반응 비활성화 (M2-18)", () => {
  test.skip(FEATURES.reactions, "이모지 반응이 켜져 있다");

  test("로비에 반응 보내기 바가 없다", async ({ browser, request }) => {
    const code = await createRoom(request);
    const alice = await join(browser, code, "앨리스");
    await expect(alice.locator("[data-room-status=lobby]")).toBeVisible();
    await expect(reactionBar(alice)).toHaveCount(0);
    await expect(alice.locator("[data-reactions]")).toHaveCount(0);
  });
});

// M2-11: 홈에서 방을 만들고, 다른 브라우저가 코드로 들어와 같은 로비를 실시간으로 본다
// 방 생성은 Turnstile 공개 테스트 키(항상 통과)로 실제 위젯·확인 서버를 쓴다 (SPEC Q41)
import { expect, test, type Browser, type Page } from "@playwright/test";

async function newPage(browser: Browser): Promise<Page> {
  const context = await browser.newContext();
  return context.newPage();
}

async function submitNickname(page: Page, nickname: string) {
  await page.getByLabel("닉네임").fill(nickname);
  await page.getByRole("button", { name: "입장" }).click();
}

/** 닉네임을 넣고 입장해 로비가 보일 때까지 */
async function enterWithNickname(page: Page, nickname: string) {
  await submitNickname(page, nickname);
  await expect(page.locator("[data-room-status=lobby]")).toBeVisible();
}

const players = (page: Page) => page.locator("[data-players]");

test("브라우저 2개로 같은 방 입장, 목록·설정 실시간 반영, 정원 초과·강퇴", async ({ browser }) => {
  // 앨리스: 홈에서 방 만들기 → 짧은 주소 → 닉네임 → 로비 (방장)
  const alice = await newPage(browser);
  await alice.goto("/");
  await alice.getByRole("button", { name: "방 만들기" }).click();
  await expect(alice).toHaveURL(/\/[A-Z2-9]{4}$/);
  const code = new URL(alice.url()).pathname.slice(1);
  await enterWithNickname(alice, "앨리스");
  await expect(alice.locator("[data-room-code]")).toHaveText(code);
  await expect(players(alice)).toHaveAttribute("data-players", "1");
  await expect(alice.locator("[data-settings=host]")).toBeVisible();
  await expect(alice.getByRole("img", { name: "방 링크 QR 코드" })).toBeVisible();
  await expect(alice.getByLabel("방 링크")).toHaveValue(new RegExp(`/${code}$`));

  // 밥: 홈에서 소문자 코드 입력 → 같은 방
  const bob = await newPage(browser);
  await bob.goto("/");
  await bob.getByLabel("방 코드로 들어가기").fill(code.toLowerCase());
  await bob.getByRole("button", { name: "입장" }).click();
  await expect(bob).toHaveURL(new RegExp(`/${code}$`));
  await enterWithNickname(bob, "밥");
  await expect(players(bob)).toHaveAttribute("data-players", "2");
  await expect(bob.locator("[data-settings=readonly]")).toBeVisible();

  // 앨리스 화면에 밥이 바로 보인다
  await expect(players(alice)).toHaveAttribute("data-players", "2");
  await expect(alice.locator('[data-player="밥"]')).toBeVisible();

  // 방장이 정원·라운드를 바꾸면 밥 화면에 반영된다
  await alice.getByLabel("정원").selectOption("2");
  await alice.getByLabel("라운드 수").selectOption("2");
  await alice.getByLabel("1라운드 게임").selectOption("poke-out");
  await expect(bob.getByText("정원 2명")).toBeVisible();
  await expect(bob.getByText("2라운드: 여의봉 게임, 무작위")).toBeVisible();

  // 캐럴: 초대 링크로 왔지만 정원이 찼다
  const carol = await newPage(browser);
  await carol.goto(`/${code}`);
  await submitNickname(carol, "캐럴");
  await expect(carol.locator("[data-close-reason]")).toHaveAttribute(
    "data-close-reason",
    "roomFull",
  );
  await expect(carol.getByText("방이 가득 찼어요.")).toBeVisible();

  // 방장이 밥을 내보낸다
  await alice.locator('[data-player="밥"]').getByRole("button", { name: "내보내기" }).click();
  await expect(bob.locator("[data-close-reason]")).toHaveAttribute("data-close-reason", "kicked");
  await expect(bob.getByText("방장이 내보냈어요.")).toBeVisible();
  await expect(players(alice)).toHaveAttribute("data-players", "1");
});

test("닉네임 규칙에 맞지 않으면 입장하지 않고 안내", async ({ page, request }) => {
  const created = await request.post("/api/rooms", {
    data: { turnstileToken: "XXXX.DUMMY.TOKEN.XXXX" },
  });
  const { code } = (await created.json()) as { code: string };
  await page.goto(`/${code}`);
  await expect(page.getByLabel("닉네임")).not.toHaveValue(""); // 무작위 닉네임이 채워져 있다
  await page.getByLabel("닉네임").fill("   ");
  await page.getByRole("button", { name: "입장" }).click();
  await expect(page.getByText("닉네임을 입력해 주세요.")).toBeVisible();
  await page.getByLabel("닉네임").fill("열세글자가넘는아주긴닉네임");
  await page.getByRole("button", { name: "입장" }).click();
  await expect(page.getByText("12자 이하로 입력해 주세요.")).toBeVisible();
  await expect(page.locator("[data-room-status=found]")).toBeVisible();
});

test("홈에서 형식이 틀린 코드는 이동하지 않고 안내", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("방 코드로 들어가기").fill("K0QM");
  await page.getByRole("button", { name: "입장" }).click();
  await expect(page.getByText(/코드는 4자리예요/)).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
});

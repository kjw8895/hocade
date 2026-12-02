// M2-11: 홈에서 방을 만들고, 다른 브라우저가 코드로 들어와 같은 로비를 실시간으로 본다. M5-56: 나가기
// 방 생성은 Turnstile 공개 테스트 키(항상 통과)로 실제 위젯·확인 서버를 쓴다 (SPEC Q41)
import { devices, type Page } from "@playwright/test";
import ko from "../i18n/messages/ko.json" with { type: "json" };
import {
  createRoom,
  createRoomInUI,
  enter,
  expect,
  newPage,
  pickRoundGame,
  submitNickname,
  test,
} from "./helpers";

const players = (page: Page) => page.locator("[data-players]");

test("브라우저 2개로 같은 방 입장, 목록·설정 실시간 반영, 정원 초과·강퇴", async ({ browser }) => {
  // 앨리스: 홈에서 방 만들기 → 짧은 주소 → 닉네임 → 로비 (방장)
  const alice = await newPage(browser);
  const code = await createRoomInUI(alice);
  await enter(alice, "앨리스");
  await expect(alice.locator("[data-room-code]")).toHaveText(code);
  await expect(players(alice)).toHaveAttribute("data-players", "1");
  await expect(alice.locator("[data-settings=host]")).toBeVisible();
  await expect(alice.getByRole("img", { name: "방 링크 QR 코드" })).toBeVisible();
  await expect(alice.getByLabel("방 링크")).toHaveValue(new RegExp(`/${code}$`));

  // 밥: 홈에서 소문자 코드 입력 → 같은 방
  const bob = await newPage(browser);
  await bob.goto("/ko");
  await bob.getByLabel("방 코드로 들어가기").fill(code.toLowerCase());
  await bob.getByRole("button", { name: "입장" }).click();
  await expect(bob).toHaveURL(new RegExp(`/${code}$`));
  await enter(bob, "밥");
  await expect(players(bob)).toHaveAttribute("data-players", "2");
  await expect(bob.locator("[data-settings=readonly]")).toBeVisible();

  // 앨리스 화면에 밥이 바로 보인다
  await expect(players(alice)).toHaveAttribute("data-players", "2");
  await expect(alice.locator('[data-player="밥"]')).toBeVisible();
  // M10-33: 참가자 줄마다 닉네임 앞에 캐릭터(서기). 입장 순서대로 빨강(앨리스)·파랑(밥)
  for (const name of ["앨리스", "밥"]) {
    await expect(alice.locator(`[data-player="${name}"] svg[data-pose="idle"]`)).toHaveCount(1);
  }
  expect(await alice.locator('[data-player="앨리스"] svg').innerHTML()).toContain("#ff5a5f");
  expect(await alice.locator('[data-player="밥"] svg').innerHTML()).toContain("#3d8bff");

  // 방장이 정원·라운드를 바꾸면 밥 화면에 반영된다
  await alice.getByLabel("정원").selectOption("2");
  await alice.getByLabel("라운드 수").selectOption("2");
  await pickRoundGame(alice, 1, "patience-stairs");
  await expect(bob.getByText("정원 2명")).toBeVisible();
  // 참가자도 라운드마다 게임 그림·이름·한 줄 소개를 본다 (M5-57)
  const bobRounds = bob.locator("[data-settings=readonly] [data-round]");
  await expect(bobRounds).toHaveCount(2);
  await expect(bobRounds.nth(0)).toHaveAttribute("data-game", "patience-stairs");
  await expect(bobRounds.nth(0)).toContainText(ko.gameAbout["patience-stairs"].summary);
  await expect(bobRounds.nth(1)).toHaveAttribute("data-game", "random");
  await expect(bobRounds.nth(1)).toContainText(ko.game.randomSummary);
  // 인내의 계단은 난이도가 하나뿐이라 그 라운드에 "난이도 고정"이 붙는다 (M5-1, SPEC Q3)
  await expect(bobRounds.nth(0).locator("[data-fixed-difficulty]")).toBeVisible();
  await expect(alice.locator("[data-round] [data-fixed-difficulty]")).toHaveCount(1);

  // 방장이 난이도를 바꾸면 모든 참가자에게 반영된다 (M5-1 완료 조건)
  await expect(bob.getByText("난이도 보통")).toBeVisible();
  await alice.getByLabel("난이도").selectOption("hard");
  await expect(bob.getByText("난이도 어려움")).toBeVisible();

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

test("나가기: 나간 사람은 홈으로, 남은 사람 목록에서 바로 빠지고 방장은 위임된다 (M5-56)", async ({
  browser,
  request,
}) => {
  const code = await createRoom(request);
  const alice = await newPage(browser);
  await alice.goto(`/${code}`);
  await enter(alice, "앨리스");
  const bob = await newPage(browser);
  await bob.goto(`/${code}`);
  await enter(bob, "밥");
  const carol = await newPage(browser);
  await carol.goto(`/${code}`);
  await enter(carol, "캐럴");
  await expect(players(alice)).toHaveAttribute("data-players", "3");

  // 방장이 아닌 사람도 나가기 버튼이 있다. 유예(30초)를 기다리지 않고 바로 목록에서 빠진다
  await carol.getByTestId("leave").click();
  await expect(carol.getByLabel("방 코드로 들어가기")).toBeVisible();
  await expect(carol).not.toHaveURL(new RegExp(code));
  await expect(players(alice)).toHaveAttribute("data-players", "2");
  await expect(alice.locator('[data-player="캐럴"]')).toHaveCount(0);

  // 방장이 나가면 바로 밥이 방장이 된다
  await alice.getByTestId("leave").click();
  await expect(alice.getByLabel("방 코드로 들어가기")).toBeVisible();
  await expect(players(bob)).toHaveAttribute("data-players", "1");
  await expect(bob.locator("[data-settings=host]")).toBeVisible();
  await expect(bob.getByTestId("start")).toBeVisible();
});

test("닉네임 규칙에 맞지 않으면 입장하지 않고 안내", async ({ page, request }) => {
  const code = await createRoom(request);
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
  await page.goto("/ko");
  await page.getByLabel("방 코드로 들어가기").fill("K0QM");
  await page.getByRole("button", { name: "입장" }).click();
  await expect(page.getByText(/코드는 4자리예요/)).toBeVisible();
  await expect(page).toHaveURL(/\/ko$/); // 홈에 그대로 (M6-1부터 홈 주소에 lang이 붙는다)
});

// M10-13: 친구 초대. 공유 창(navigator.share)은 브라우저마다 있고 없고가 달라 테스트에서 직접 정한다
test.describe("친구 초대", () => {
  // 주소는 url로 따로 넘기지 않고 글 끝에 둔다 (M10-29: 따로 넘기면 macOS 공유 → 카톡에서 메시지가 갈린다)
  test("공유 창을 열 수 있으면 방 코드 문구와 방 링크를 한 글로 넘긴다", async ({
    page,
    request,
  }) => {
    await page.addInitScript(() => {
      Object.defineProperty(Navigator.prototype, "share", {
        configurable: true,
        value: async (data: ShareData) => {
          (window as unknown as { __shared: ShareData[] }).__shared ??= [];
          (window as unknown as { __shared: ShareData[] }).__shared.push(data);
        },
      });
    });
    const code = await createRoom(request);
    await page.goto(`/${code}`);
    await enter(page, "앨리스");
    await page.getByRole("button", { name: ko.lobby.invite }).click();
    const shared = () =>
      page.evaluate(() => (window as unknown as { __shared?: ShareData[] }).__shared ?? []);
    await expect.poll(shared).toHaveLength(1);
    const [data] = await shared();
    expect(data!.url).toBeUndefined();
    const [line, url, ...rest] = data!.text!.split("\n");
    expect(line).toBe(ko.lobby.inviteText.replace("{code}", code));
    expect(url).toMatch(new RegExp(`^https?://[^/]+/${code}$`));
    expect(rest).toEqual([]);
  });

  test("공유 창을 닫으면 아무 일도 없고, 공유에 실패하면 링크를 복사한다", async ({ browser }) => {
    const page = await newPage(browser, { clipboard: true });
    await page.addInitScript(() => {
      let calls = 0;
      Object.defineProperty(Navigator.prototype, "share", {
        configurable: true,
        // 첫 번째는 사용자가 닫은 것, 두 번째는 그 밖의 실패
        value: async () => {
          calls += 1;
          throw new DOMException("", calls === 1 ? "AbortError" : "NotAllowedError");
        },
      });
    });
    const code = await createRoomInUI(page);
    await enter(page, "앨리스");
    const invite = page.getByRole("button", { name: ko.lobby.invite });
    const copy = page.getByRole("button", { name: ko.lobby.copyLink });
    const clipboard = () => page.evaluate(() => navigator.clipboard.readText());
    // 닫으면 복사도 하지 않는다
    await invite.click();
    await expect(copy).toBeVisible();
    expect(await clipboard()).toBe("");
    await invite.click();
    await expect(page.getByRole("button", { name: ko.lobby.copied })).toBeVisible();
    expect(await clipboard()).toMatch(new RegExp(`/${code}$`));
  });

  test("공유 창이 없는 브라우저는 초대 버튼을 숨기고 링크 복사만 둔다", async ({
    page,
    request,
  }) => {
    await page.addInitScript(() => {
      delete (Navigator.prototype as { share?: unknown }).share;
    });
    const code = await createRoom(request);
    await page.goto(`/${code}`);
    await enter(page, "앨리스");
    await expect(page.getByRole("button", { name: ko.lobby.copyLink })).toBeVisible();
    await expect(page.getByRole("button", { name: ko.lobby.invite })).toHaveCount(0);
  });

  test("모바일 폭은 QR을 접어 두고 눌러 펼친다, PC 폭은 바로 보인다", async ({
    browser,
    request,
  }, info) => {
    const code = await createRoom(request);
    const phone = await newPage(browser, { device: devices["Pixel 7"] });
    // 실제 휴대폰 브라우저처럼 공유 창이 있다 (테스트용 크롬에는 없다)
    await phone.addInitScript(() => {
      Object.defineProperty(Navigator.prototype, "share", {
        configurable: true,
        value: async () => {},
      });
    });
    await phone.goto(`/${code}`);
    await enter(phone, "앨리스");
    const qr = phone.getByRole("img", { name: ko.lobby.qrAlt });
    await expect(qr).toBeHidden();
    // 첫 화면(스크롤 전)에 초대 버튼이 보인다
    await expect(phone.getByRole("button", { name: ko.lobby.invite })).toBeInViewport();
    await phone.screenshot({ path: info.outputPath("lobby-mobile.png") });
    await phone.getByRole("button", { name: ko.lobby.showQr }).click();
    await expect(qr).toBeVisible();
    await phone.getByRole("button", { name: ko.lobby.hideQr }).click();
    await expect(qr).toBeHidden();

    const pc = await newPage(browser);
    await pc.goto(`/${code}`);
    await enter(pc, "밥");
    await expect(pc.getByRole("img", { name: ko.lobby.qrAlt })).toBeVisible();
    await expect(pc.getByRole("button", { name: ko.lobby.showQr })).toBeHidden();
    await pc.screenshot({ path: info.outputPath("lobby-pc.png") });
  });
});

test("무작위에서 뺄 게임: 시트에서 고르면 참가자에게 보이고, 다 빼면 시작할 수 없다 (M5-74)", async ({
  browser,
}) => {
  const alice = await newPage(browser);
  const code = await createRoomInUI(alice);
  await enter(alice, "앨리스");
  const bob = await newPage(browser);
  await bob.goto(`/${code}`);
  await enter(bob, "밥");

  const row = alice.getByTestId("excluded-games");
  await expect(row.locator("[data-excluded-count]")).toHaveAttribute("data-excluded-count", "0");
  // 참가자 화면: 뺀 게임이 없으면 줄이 없다
  await expect(bob.locator("[data-excluded-readonly]")).toHaveCount(0);

  await row.click();
  const sheet = alice.getByTestId("exclude-picker");
  await expect(sheet).toBeVisible();
  const options = sheet.locator("[data-exclude-option]");
  const total = await options.count();
  await sheet.locator('[data-exclude-option="patience-stairs"]').click();
  await sheet.locator('[data-exclude-option="maze"]').click();
  await expect(sheet.locator('[data-exclude-option="maze"]')).toHaveAttribute(
    "aria-checked",
    "true",
  );
  // 2명이라 눈치 숫자(3~12명)는 원래 후보가 아니다: 남은 후보 = 전체 − 뺀 2개 − 1
  await expect(sheet.locator('[data-exclude-option="unique-pick"]')).toContainText(
    "지금 인원(2명)으로는 안 나와요",
  );
  await expect(sheet.locator("[data-pool]")).toHaveAttribute("data-pool", String(total - 3));
  // 완료는 닫기만 한다 (체크는 누를 때 이미 적용됐다)
  await sheet.getByTestId("exclude-done").click();
  await expect(sheet).toBeHidden();

  // 등록 순서로 정렬된 이름이 방장 줄과 참가자 줄에 보인다
  await expect(row.locator("[data-excluded-count]")).toHaveAttribute("data-excluded-count", "2");
  await expect(bob.locator("[data-excluded-readonly]")).toContainText("인내의 계단");
  await expect(bob.locator("[data-excluded-readonly]")).toContainText("미로");

  // 전체 선택으로 다 빼면 무작위 라운드가 막혀 시작할 수 없다
  await row.click();
  await sheet.getByTestId("select-all").click();
  await expect(sheet.locator("[data-pool]")).toHaveAttribute("data-pool", "0");
  await expect(sheet.locator('[aria-checked="true"]')).toHaveCount(total);
  await expect(sheet.getByTestId("select-all")).toBeDisabled();
  await sheet.getByRole("button", { name: "닫기" }).click();
  await expect(alice.getByTestId("blocked-excluded")).toBeVisible();
  await expect(alice.locator("[data-settings=host] [data-blocked]")).toHaveCount(3);
  await expect(alice.getByTestId("start")).toBeDisabled();

  // 남길 게임 하나만 풀면 다시 시작할 수 있다
  await row.click();
  await sheet.locator('[data-exclude-option="gugudan"]').click();
  await expect(sheet.locator("[data-pool]")).toHaveAttribute("data-pool", "1");
  await sheet.getByTestId("exclude-done").click();
  await expect(alice.getByTestId("start")).toBeEnabled();

  // 전체 해제로 되돌리면 뺀 게임이 없다
  await row.click();
  await sheet.getByTestId("clear-all").click();
  await expect(sheet.locator('[aria-checked="true"]')).toHaveCount(0);
  await expect(sheet.getByTestId("clear-all")).toBeDisabled();
  await sheet.getByRole("button", { name: "닫기" }).click();
  await expect(alice.getByTestId("blocked-excluded")).toHaveCount(0);
  await expect(alice.getByTestId("start")).toBeEnabled();
  await expect(bob.locator("[data-excluded-readonly]")).toHaveCount(0);
});

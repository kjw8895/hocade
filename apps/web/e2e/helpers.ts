// E2E 공용: 방 만들기와 입장. 스펙마다 따로 두던 것을 모았다 (M3-14)
import {
  expect,
  test as base,
  type APIRequestContext,
  type Browser,
  type BrowserContext,
  type BrowserContextOptions,
  type Page,
} from "@playwright/test";

/**
 * 테스트마다 다른 클라이언트 IP (M3-14). 방 생성은 IP당 분당 10회(SPEC Q28), 방 조회·티켓은 60회(Q34)라
 * localhost 한 IP로 묶이면 `--repeat-each`로 돌릴 때 429가 난다. 서버 단위 테스트의 freshIp()와 같은 방식이고
 * (apps/server/test/createRoom.test.ts), 운영에서는 Cloudflare 엣지가 CF-Connecting-IP를 덮어쓰므로
 * 이 헤더로 제한을 피할 길은 생기지 않는다.
 * 워커마다 다른 프로세스라 번호가 0부터 다시 시작하므로 워커 번호를 주소에 넣는다
 */
const WORKER = Number(process.env.TEST_WORKER_INDEX ?? 0) % 256;
let seq = 0;
export function freshIp(): string {
  const n = ++seq;
  return `10.${WORKER}.${(n >> 8) % 256}.${n % 256}`;
}

/**
 * 브라우저가 보내는 /api 요청에만 테스트 IP를 붙인다.
 * 컨텍스트 전체(extraHTTPHeaders)에 붙이면 Turnstile 위젯(challenges.cloudflare.com)까지 이 헤더를 받아
 * 토큰이 나오지 않고 "방 만들기"를 눌러도 "확인 중…"에서 멈춘다
 */
async function routeApiWithIp(context: BrowserContext, ip: string): Promise<void> {
  await context.route("**/api/**", (route) =>
    route.continue({ headers: { ...route.request().headers(), "CF-Connecting-IP": ip } }),
  );
}

/** 기본 page·context도 테스트마다 다른 IP로 /api를 부른다 */
export const test = base.extend({
  context: async ({ context }, use) => {
    await routeApiWithIp(context, freshIp());
    await use(context);
  },
});

export { expect };

/**
 * 새 창. 창마다 다른 IP를 줘서 요청 제한이 테스트끼리 섞이지 않게 한다.
 * device로 모바일 기기를 흉내 낼 수 있다 (손가락 입력이어야 TouchControls가 그려진다)
 */
export async function newPage(
  browser: Browser,
  options: { clipboard?: boolean; device?: BrowserContextOptions } = {},
): Promise<Page> {
  const context = await browser.newContext(options.device);
  await routeApiWithIp(context, freshIp());
  // 결과 복사(M3-7)를 확인하는 테스트만 쓴다
  if (options.clipboard) await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  return context.newPage();
}

/**
 * 방 만들기 API. Turnstile은 공개 테스트 키라 더미 토큰도 실제 siteverify를 통과한다 (SPEC Q41).
 * APIRequestContext는 context.route를 타지 않으므로 헤더를 직접 붙인다
 */
export async function createRoom(request: APIRequestContext): Promise<string> {
  const created = await request.post("/api/rooms", {
    headers: { "CF-Connecting-IP": freshIp() },
    data: { turnstileToken: "XXXX.DUMMY.TOKEN.XXXX" },
  });
  expect(created.status()).toBe(201);
  return ((await created.json()) as { code: string }).code;
}

/** 홈에서 방 만들기 버튼으로 (Turnstile 위젯까지 운영과 같은 경로). 방 코드를 돌려준다 */
export async function createRoomInUI(page: Page): Promise<string> {
  await page.goto("/ko");
  await page.getByRole("button", { name: "방 만들기" }).click();
  await expect(page).toHaveURL(/\/[A-Z2-9]{4}$/);
  return new URL(page.url()).pathname.slice(1);
}

/** 닉네임을 넣고 입장 버튼을 누른다 (결과는 보지 않는다) */
export async function submitNickname(page: Page, nickname: string): Promise<void> {
  await page.getByLabel("닉네임").fill(nickname);
  await page.getByRole("button", { name: "입장" }).click();
}

/** 닉네임을 넣고 로비가 보일 때까지 */
export async function enter(page: Page, nickname: string): Promise<void> {
  await submitNickname(page, nickname);
  await expect(page.locator("[data-room-status=lobby]")).toBeVisible();
}

/**
 * 로비 라운드 게임 고르기 (SPEC M5-57). round는 1부터. 라운드 줄을 눌러 시트를 열고 게임을 누른 뒤
 * 시트가 닫히고 그 줄이 바뀐 것까지 본다
 */
export async function pickRoundGame(page: Page, round: number, gameId: string): Promise<void> {
  const row = page.locator(`[data-settings=host] [data-round="${round - 1}"]`);
  await row.getByRole("button").click();
  const sheet = page.getByTestId("game-picker");
  await sheet.locator(`[data-game-option="${gameId}"]`).click();
  await expect(sheet).toBeHidden();
  await expect(row).toHaveAttribute("data-game", gameId);
}

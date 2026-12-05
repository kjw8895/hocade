import { games } from "@hocade/games";
import type { BoardRules } from "@hocade/shared";
import { createRng } from "@hocade/shared";
import { expect, type Page, test } from "@playwright/test";

// M5-12: 서버 없이 혼자 만국기. 외우기 18초(정답 국기를 한 장씩 1.2초 × 3번) → 고르기 20초에 카드를 골라 제출.
// 판은 테스트가 시드로 직접 계산한다 → 씬·로컬 루프가 서버와 같은 판을 쓰는지 바깥에서 확인하는 셈
type Board = { answers: string[]; cards: string[] };
type Play = { picked: number[]; submittedAt: number | null };
type Cfg = { memorizeMs: number; cards: number };
// 외우기가 18초라 기본 30초 제한으로는 빠듯하다
test.setTimeout(60_000);
const { manifest } = games.flags;
const rules = games.flags.rules as unknown as BoardRules<Cfg, Board, Play>;
/** 데모 페이지의 BASE_SEED + round(0) */
const SEED = 1000;
const DURATION_MS = manifest.durationSec * 1000;
const boardOf = (difficulty: string) => rules.board(createRng(SEED), rules.config(difficulty), 1);
const answerSlots = (b: Board) => b.answers.map((code) => b.cards.indexOf(code));

// 씬의 디자인 해상도와 카드·제출 버튼 배치 (packages/games/flags/scene.ts)
const W = 720;
const H = 1280;
const COLS = 5;
const CARD = { w: 136, h: 102, gap: 8, top: 190 };
const SUBMIT = { x: W / 2, y: H - 190 };
/** 씬은 외우기 끝 + 200ms에 고르기를 연다 */
const PICK_OPENS_MS = rules.config("normal").memorizeMs + 200;

interface Progress {
  q: number;
  play: Play;
  endsAt: number | null;
  over: boolean;
}

const state = (page: Page) =>
  page.evaluate(() => window.__hocade?.flags?.() as Progress | undefined);

/** 디자인 좌표를 캔버스 화면 좌표로 바꿔 누른다. 뷰포트 밖이면 먼저 굴려 넣는다 */
async function tapAt(page: Page, x: number, y: number) {
  const canvas = page.locator("[data-testid=game-canvas] canvas");
  const at = async () => {
    const box = (await canvas.boundingBox())!;
    const scale = box.width / W;
    return { x: box.x + x * scale, y: box.y + y * scale };
  };
  let p = await at();
  const vh = page.viewportSize()!.height;
  if (p.y > vh - 8 || p.y < 8) {
    await page.evaluate((dy) => window.scrollBy(0, dy), p.y - vh / 2);
    p = await at();
  }
  expect(p.y, "누를 곳이 화면 밖").toBeLessThan(vh);
  await page.mouse.click(p.x, p.y);
}

const cardCenter = (i: number) => {
  const rowW = COLS * CARD.w + (COLS - 1) * CARD.gap;
  return {
    x: (W - rowW) / 2 + (i % COLS) * (CARD.w + CARD.gap) + CARD.w / 2,
    y: CARD.top + Math.floor(i / COLS) * (CARD.h + CARD.gap) + CARD.h / 2,
  };
};
const tapCard = async (page: Page, i: number) => {
  const c = cardCenter(i);
  await tapAt(page, c.x, c.y);
};

async function ready(page: Page) {
  await page.goto("/dev/flags");
  await expect(page.locator("[data-testid=game-canvas] canvas")).toHaveCount(1);
  await expect.poll(async () => (await state(page))?.endsAt).not.toBeNull();
}

/** 플레이 시작 뒤 ms만큼 흘렀는지 (로컬 루프의 endsAt 기준, 상태 도달로 판단) */
async function elapsedAtLeast(page: Page, ms: number) {
  await expect
    .poll(
      async () => {
        const s = await state(page);
        return s?.endsAt ? Date.now() - (s.endsAt - DURATION_MS) : 0;
      },
      { timeout: ms + 5_000 },
    )
    .toBeGreaterThanOrEqual(ms);
}

test("만국기 혼자 플레이: 외우기 동안은 못 고르고, 정답 5장을 골라 제출하면 5개", async ({
  page,
}, info) => {
  await ready(page);
  const board = boardOf("normal");
  const slots = answerSlots(board);
  await elapsedAtLeast(page, 1_000);
  await page.screenshot({ path: info.outputPath("1-memorize.png") });
  // 외우기 중에는 카드가 없다 (눌러도 수가 나가지 않는다)
  await tapCard(page, slots[0]!);
  expect((await state(page))!.q).toBe(0);

  await elapsedAtLeast(page, PICK_OPENS_MS + 300);
  for (const [n, i] of slots.entries()) {
    await tapCard(page, i);
    await expect.poll(async () => (await state(page))?.q).toBe(n + 1);
  }
  await page.screenshot({ path: info.outputPath("2-picked.png") });
  await tapAt(page, SUBMIT.x, SUBMIT.y);
  await expect.poll(async () => (await state(page))?.play.submittedAt).not.toBeNull();
  const play = (await state(page))!.play;
  expect(play.picked.toSorted((a, b) => a - b)).toEqual(slots.toSorted((a, b) => a - b));
  expect(rules.result(board, play, rules.config("normal"), DURATION_MS).value).toBe(5);

  // 제출 뒤에는 눌러도 바뀌지 않는다
  await tapCard(page, slots[0]!);
  await expect.poll(async () => (await state(page))?.q, { timeout: 1_000 }).toBe(slots.length + 1);
  await page.screenshot({ path: info.outputPath("3-submitted.png") });
});

test("만국기: 다시 누르면 해제되고, 5장을 고르면 더 못 고른다. 틀린 카드는 감점 없음", async ({
  page,
}) => {
  await ready(page);
  const board = boardOf("normal");
  const slots = answerSlots(board);
  const wrong = board.cards.map((_, i) => i).filter((i) => !slots.includes(i));
  await elapsedAtLeast(page, PICK_OPENS_MS + 300);

  await tapCard(page, wrong[0]!);
  await tapCard(page, wrong[0]!); // 해제
  await expect.poll(async () => (await state(page))?.play.picked).toEqual([]);
  for (const i of [slots[0]!, slots[1]!, wrong[1]!, wrong[2]!, wrong[3]!]) await tapCard(page, i);
  await expect.poll(async () => (await state(page))?.play.picked.length).toBe(5);
  const q = (await state(page))!.q;
  await tapCard(page, slots[2]!); // 6번째는 고르지 못한다
  await expect.poll(async () => (await state(page))?.q, { timeout: 1_000 }).toBe(q);
  const play = (await state(page))!.play;
  expect(rules.result(board, play, rules.config("normal"), DURATION_MS)).toEqual({
    value: 2,
    atMs: DURATION_MS,
  });
});

test("만국기: 모바일 세로 어려움(30장)에서도 마지막 줄 카드와 제출 버튼을 누를 수 있다", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await ready(page);
  await page.getByTestId("difficulty-hard").click();
  await expect.poll(async () => (await state(page))?.q).toBe(0);
  const board = boardOf("hard");
  expect(board.cards).toHaveLength(30);
  await elapsedAtLeast(page, PICK_OPENS_MS + 300);
  await tapCard(page, 29);
  await expect.poll(async () => (await state(page))?.play.picked).toEqual([29]);
  await tapAt(page, SUBMIT.x, SUBMIT.y);
  await expect.poll(async () => (await state(page))?.play.submittedAt).not.toBeNull();
  await page.screenshot({ path: info.outputPath("mobile-hard.png") });
});

// M6-4: 게임 소개 페이지에 넣을 스크린샷을 데모 화면에서 찍어 public/games/ 에 저장한다.
// 그림 속 안내 글자가 화면 언어를 따르므로 언어마다 찍는다. 저장 위치는 gameShotSrc와 같다 (SPEC M10-39)
// 평소 E2E에서는 건너뛴다 (파일을 쓰므로). 다시 찍기: pnpm --filter @hocade/web screenshots
// 한 게임만: HOCADE_SCREENSHOTS_GAME=eyeball pnpm --filter @hocade/web screenshots (나머지 그림과 크기는 그대로)
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { games } from "@hocade/games";
import { SCENE_UI, createRng } from "@hocade/shared";
import type { Page } from "@playwright/test";
import type { OneStrokeBoard } from "../../../packages/games/one-stroke/rules";
import { GAME_THUMB_SIZE, gameShotSrc, gameThumbSrc, publicGameIds } from "../lib/gameInfo";
import { LOCALE_KEY, LOCALES } from "../lib/i18n/locale";
import { rules as eyeballRules } from "../../../packages/games/eyeball/rules";
import { dragTo } from "./eyeball";
import { expect, test } from "./helpers";

/** 찍을 게임. HOCADE_SCREENSHOTS_GAME이 있으면 그 게임만 */
const ids = () => {
  const only = process.env.HOCADE_SCREENSHOTS_GAME;
  return publicGameIds().filter((id) => !only || id === only);
};

/** 게임마다 "보여 줄 만한 장면"이 되는 데 걸리는 시간 */
const WAIT_MS: Record<string, number> = {
  // 외우기 18초가 지나 카드가 깔린 뒤
  flags: 19_000,
  // 스톱워치가 돌아가는 중
  "ten-seconds": 3_000,
  // 봇 셋이 판을 칠하는 중
  "tile-grab": 6_000,
};

/** 혼자 화면으로는 게임이 드러나지 않는 데모에 붙일 주소 뒤 (땅따먹기: 봇과 함께 칠한 판, 도형 맞추기: 삼각형 판) */
const QUERY: Record<string, string> = {
  "tile-grab": "?players=4",
  // 사진처럼 삼각형 칸이 나오는 시드 (보통 판, 시드 1000은 사각형)
  "shape-fit": "?seed=1001",
};

/**
 * 기다린 뒤 찍기 전에 할 일 (한붓그리기: 빈 판만으로는 게임이 드러나지 않아 정답 줄의 앞 60%를 끌어 둔다).
 * 판 배치는 packages/games/one-stroke/scene.ts BOARD, 데모 시드 1000·보통 판
 */
const ACT: Record<string, (page: Page) => Promise<void>> = {
  "one-stroke": async (page) => {
    const { rules } = games["one-stroke"];
    const board = rules.board(createRng(1000), rules.config("normal")) as OneStrokeBoard;
    const box = (await page.locator("[data-testid=game-canvas] canvas").boundingBox())!;
    const scale = box.width / 720;
    const size = Math.floor(600 / board.n);
    const left = Math.round((720 - size * board.n) / 2);
    const at = (k: number) => ({
      x: box.x + (left + ((k % board.n) + 0.5) * size) * scale,
      y: box.y + (240 + (Math.floor(k / board.n) + 0.5) * size) * scale,
    });
    const cells = board.path.slice(0, Math.ceil(board.path.length * 0.6));
    await page.mouse.move(at(cells[0]!).x, at(cells[0]!).y);
    await page.mouse.down();
    for (const k of cells.slice(1)) await page.mouse.move(at(k).x, at(k).y, { steps: 4 });
    await page.mouse.up();
    await page.waitForTimeout(200);
  },
  // 원 그리기: 빈 판(X)만으로는 게임이 드러나지 않아 X를 감싸는 원을 85%쯤 그리는 중인 장면 (손은 떼지 않는다).
  // 판 배치는 packages/games/circle-draw/scene.ts BOARD (왼쪽 40, 위 180, 640px, 판 좌표 0~1000)
  "circle-draw": async (page) => {
    const box = (await page.locator("[data-testid=game-canvas] canvas").boundingBox())!;
    const scale = box.width / 720;
    const at = (a: number) => {
      const r = 330 * (1 + 0.025 * Math.sin(a * 3));
      return {
        x: box.x + (40 + ((500 + Math.cos(a) * r) * 640) / 1000) * scale,
        y: box.y + (180 + ((500 + Math.sin(a) * r) * 640) / 1000) * scale,
      };
    };
    const start = -Math.PI / 2;
    await page.mouse.move(at(start).x, at(start).y);
    await page.mouse.down();
    for (let i = 1; i <= 52; i++) {
      const p = at(start + (i / 60) * 2 * Math.PI);
      await page.mouse.move(p.x, p.y);
    }
    await page.waitForTimeout(200);
  },
  // 달리기: 출발선에 선 모습만으로는 게임이 드러나지 않아 15m쯤까지 연타해 달리는 중인 장면 (먼지가 날린다).
  // 몸은 데모 페이지의 window.__hocade.sprint().body
  sprint: async (page) => {
    const x = () =>
      page.evaluate(
        () => (window.__hocade?.sprint?.() as { body?: { x: number } } | undefined)?.body?.x ?? 0,
      );
    const end = Date.now() + 20_000;
    while ((await x()) < 15 && Date.now() < end) {
      await page.keyboard.press("Space");
      await page.waitForTimeout(60);
    }
  },
  // 눈대중: 앞 두 단계를 정답 근처로 내고, 각도 단계에서 막대를 돌리는 중인 장면
  // (단계 상태는 window.__hocade.eyeball().stage)
  eyeball: async (page) => {
    const board = eyeballRules.board(createRng(1000));
    const input = (stage: number) =>
      expect
        .poll(
          () => page.evaluate(() => (window.__hocade?.eyeball?.() as { stage?: unknown })?.stage),
          { timeout: 20_000 },
        )
        .toEqual({ stage, phase: "input" });
    await input(0);
    await page.keyboard.type(String(board.dots.length - 4));
    await page.keyboard.press("Enter");
    await input(1);
    await dragTo(page, board, 1, board.landing.to - 15);
    await page.keyboard.press("Enter");
    await input(2);
    await dragTo(page, board, 2, 1_350);
    await page.waitForTimeout(200);
  },
  // 그린라이트: 꺼진 신호등만으로는 게임이 드러나지 않아 두 문제를 초록 0.2초 뒤에 누르고 세 번째 초록이 켜진 장면.
  // 신호 상태는 데모 페이지의 window.__hocade.greenLight().lamps (씬 알림)
  "green-light": async (page) => {
    const lamps = () =>
      page.evaluate(
        () => (window.__hocade?.greenLight?.() as { lamps?: { q: number; green: boolean } })?.lamps,
      );
    const fast = { intervals: [20], timeout: 15_000 };
    for (let q = 0; q < 3; q++) {
      await expect
        .poll(async () => {
          const l = await lamps();
          return l?.q === q && l.green;
        }, fast)
        .toBe(true);
      if (q === 2) break;
      await page.waitForTimeout(200);
      await page.keyboard.press("Space");
    }
  },
};

/** PNG 머리말(IHDR)에서 가로·세로를 읽는다 */
function pngSize(path: string): [number, number] {
  const head = readFileSync(path).subarray(16, 24);
  return [head.readUInt32BE(0), head.readUInt32BE(4)];
}

test.skip(!process.env.HOCADE_SCREENSHOTS, "스크린샷 생성은 따로 돌린다 (HOCADE_SCREENSHOTS=1)");

// 세로 캔버스(720×1280)를 큼직하게 담는 창
test.use({ viewport: { width: 900, height: 1600 } });
// 언어마다 공개 게임 수(publicGameIds) × 2.5~19초
test.setTimeout(360_000);

test("데모 화면을 언어마다 public/games 에 저장하고 크기 목록을 쓴다", async ({ page }) => {
  const sizes: Record<string, [number, number]> = process.env.HOCADE_SCREENSHOTS_GAME
    ? JSON.parse(readFileSync("public/games/sizes.json", "utf8"))
    : {};
  for (const lang of LOCALES) {
    // 데모 페이지는 주소에 lang이 없어 저장된 언어를 따른다 (ClientIntlProvider)
    await page.addInitScript(({ key, value }) => localStorage.setItem(key, value), {
      key: LOCALE_KEY,
      value: lang,
    });
    for (const id of ids()) {
      await page.goto(`/dev/${id}${QUERY[id] ?? ""}`);
      await expect(page.locator("html")).toHaveAttribute("lang", lang);
      const canvas = page.locator("[data-testid=game-canvas]");
      await expect(canvas.locator("canvas")).toHaveCount(1, { timeout: 30_000 });
      await page.waitForTimeout(WAIT_MS[id] ?? 2_500);
      await ACT[id]?.(page);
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

// 위에서 찍은(또는 이미 있는) 소개 그림만 읽으므로 이것만 따로 돌려도 된다: screenshots -- -g "작은 그림"
test("소개 그림을 줄여 홈에 흐르는 작은 그림을 만든다 (M10-40)", async ({ page }) => {
  await page.goto("about:blank");
  for (const lang of LOCALES) {
    for (const id of ids()) {
      const png = readFileSync(`public${gameShotSrc(id, lang)}`).toString("base64");
      // 9:16이 아닌 캔버스(땅따먹기 3:4, ADR-49)는 늘리지 않고 가운데 두고 남는 곳을 무대색으로 채운다
      const stage = games[id as keyof typeof games].manifest.stage;
      const bg = `#${SCENE_UI.bg[stage].toString(16).padStart(6, "0")}`;
      const webp = await page.evaluate(
        async ({ png, width, height, bg }) => {
          const img = new Image();
          img.src = `data:image/png;base64,${png}`;
          await img.decode();
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          const g = canvas.getContext("2d")!;
          g.imageSmoothingQuality = "high";
          g.fillStyle = bg;
          g.fillRect(0, 0, width, height);
          const s = Math.min(width / img.width, height / img.height);
          const w = img.width * s;
          const h = img.height * s;
          g.drawImage(img, (width - w) / 2, (height - h) / 2, w, h);
          return canvas.toDataURL("image/webp", 0.8);
        },
        { png, bg, ...GAME_THUMB_SIZE },
      );
      expect(webp.startsWith("data:image/webp;")).toBe(true);
      const path = `public${gameThumbSrc(id, lang)}`;
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, Buffer.from(webp.split(",")[1]!, "base64"));
    }
  }
});

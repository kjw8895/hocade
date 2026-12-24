// 게임 추가 뼈대 만들기 (M5-8, ARCHITECTURE §5.6).
//
//   pnpm new:game rock-paper-scissors                 # 문제열형 (기본)
//   pnpm new:game sumo --kind realtime                # 한 무대형
//   pnpm new:game flags --kind board                  # 판형 (판 하나에 수를 둔다)
//   pnpm new:game stairs --kind lane                  # 각자 진행형 (부딪히지 않는 실시간)
//   pnpm new:game rock-paper-scissors --dry-run       # 만들 파일·바꿀 곳만 출력
//
// 하는 일:
//   1. packages/games/_template-{parallel,board,realtime,lane}/ 를 packages/games/<id>/ 로 복사하고 이름을 바꾼다
//      (템플릿은 실제로 컴파일·테스트되는 폴더라 계약이 바뀌면 템플릿도 같이 깨진다)
//   2. packages/games/index.ts 의 games·texts·scenes 에 등록
//   3. apps/web/lib/debug.d.ts 에 디버그 훅, apps/web/app/(shell)/dev/<id>/ 데모 페이지, apps/web/e2e/dev-<id>.spec.ts
//   4. 소개 페이지(/games/<id>)가 빌드되도록 ko·en 문구(gameAbout)와 스크린샷 크기(public/games/sizes.json)에 자리를 만든다.
//      로비 게임 고르기의 아이콘(public/games/icons/<id>.svg, M5-57)도 자리 그림을 둔다
//   5. 쓴 파일에 prettier를 돌린다
// 하나라도 이미 있으면 아무것도 쓰지 않고 멈춘다. 의존성 없음 (Node 22+).
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const GAMES = path.join(ROOT, "packages/games");
const INDEX = path.join(GAMES, "index.ts");
const DEBUG_D_TS = path.join(ROOT, "apps/web/lib/debug.d.ts");
const MESSAGES = ["ko", "en"].map((lang) => ({
  lang,
  file: path.join(ROOT, `apps/web/i18n/messages/${lang}.json`),
}));
const SIZES = path.join(ROOT, "apps/web/public/games/sizes.json");
/**
 * 스크린샷을 찍기 전 자리 크기 (세로 캔버스를 찍은 크기, 다른 게임과 같다).
 * `pnpm --filter @hocade/web screenshots`가 실제 그림과 크기로 바꾼다
 */
const DEFAULT_SIZE = [630, 1120];
const ICONS = path.join(ROOT, "apps/web/public/games/icons");
/** 로비 아이콘 자리 (점선 네모 + 물음표). 다른 아이콘처럼 64×64 흰 선 그림으로 바꾼다 */
const ICON_PLACEHOLDER = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
<rect x="10" y="10" width="44" height="44" rx="6" stroke-dasharray="4 5"/><path d="M26 26c0-8 12-8 12-1 0 4-6 5-6 9"/><circle cx="32" cy="41" r="1.4" fill="#fff"/>
</svg>
`;
/**
 * 소개 문구 자리. 규칙(docs/GAMES.md)을 쓴 뒤 바꾼다. summary가 두 문장이면 문장 사이에 \n을 넣는다 —
 * 화면이 그 자리에서 줄을 바꾼다 (M5-58). 조작법(howTo)도 키보드·터치를 \n으로 나눈다
 */
const ABOUT_PLACEHOLDER = {
  // 잘하는 법(tips)·이럴 때 좋아요(goodFor)는 일부러 한 줄만 둔다. 공개 게임은 3~4줄·2~3줄이어야 해서
  // (lib/i18n/messages.test.ts, M10-52) 실제 문구를 쓰기 전까지 pnpm test가 알려 준다
  ko: {
    summary: "(소개 문구를 쓴다)",
    rules: ["(규칙을 한 줄씩 쓴다)"],
    tips: ["(잘하는 법을 3~4줄 쓴다)"],
    goodFor: ["(이럴 때 좋아요를 2~3줄 쓴다)"],
  },
  en: {
    summary: "(Write the summary)",
    rules: ["(One rule per line)"],
    tips: ["(Write 3 to 4 tips)"],
    goodFor: ["(Write 2 to 3 good-for lines)"],
  },
};

/**
 * 게임 id: 프로토콜 GameIdSchema(`^[a-z0-9-]{1,32}$`)보다 조금 좁다.
 * 글자로 시작해야 TS 식별자(파스칼·카멜 이름)를 만들 수 있고, `-`가 겹치거나 끝에 오면 이름이 어색하다
 */
const ID_RE = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;

const KINDS = {
  parallel: { template: "template-parallel", title: "문제열형" },
  board: { template: "template-board", title: "판형" },
  realtime: { template: "template-realtime", title: "한 무대형" },
  lane: { template: "template-lane", title: "각자 진행형" },
};

function fail(message) {
  console.error(`new:game: ${message}`);
  process.exit(1);
}

function parseArgs(argv) {
  const args = { id: null, kind: "parallel", dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--dry-run") args.dryRun = true;
    else if (a === "--kind") args.kind = argv[++i];
    else if (a.startsWith("--kind=")) args.kind = a.slice("--kind=".length);
    else if (a === "--") continue;
    else if (a.startsWith("-")) fail(`모르는 옵션 ${a}`);
    else if (args.id === null) args.id = a;
    else fail(`id는 하나만 (${args.id}, ${a})`);
  }
  if (args.id === null) {
    fail("사용법: pnpm new:game <id> [--kind parallel|board|realtime|lane] [--dry-run]");
  }
  if (!(args.kind in KINDS)) fail(`--kind는 parallel·board·realtime·lane 중 하나 (${args.kind})`);
  if (args.id.length > 32 || !ID_RE.test(args.id)) {
    fail(`id는 소문자로 시작하는 케밥 표기, 32자 이하 (예: rock-paper-scissors): ${args.id}`);
  }
  return args;
}

const pascal = (id) =>
  id
    .split("-")
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join("");
const camel = (id) => pascal(id)[0].toLowerCase() + pascal(id).slice(1);
/** 객체 키: 식별자로 쓸 수 있으면 그대로, 아니면 따옴표 */
const key = (id) => (/^[a-z][a-z0-9]*$/.test(id) ? id : `"${id}"`);

/** 템플릿 이름 표기 3가지를 새 id로 바꾼다 */
function rename(text, from, to) {
  return text
    .replaceAll(from, to)
    .replaceAll(pascal(from), pascal(to))
    .replaceAll(camel(from), camel(to));
}

/** find가 처음 참인 줄 뒤(또는 앞)에 한 줄 넣는다. 못 찾으면 실패 */
function insertLine(text, file, find, line, where = "after") {
  const lines = text.split("\n");
  const i = lines.findIndex(find);
  if (i === -1) fail(`${path.relative(ROOT, file)}에서 넣을 자리를 찾지 못함`);
  lines.splice(where === "after" ? i + 1 : i, 0, line);
  return lines.join("\n");
}

/** `export const <name> = {` 객체의 닫는 줄(`} satisfies`) 앞에 한 줄 넣는다 */
function appendToObject(text, name, line) {
  const lines = text.split("\n");
  const start = lines.findIndex((l) => l.startsWith(`export const ${name} = {`));
  const end = lines.findIndex((l, i) => i > start && l.startsWith("} satisfies"));
  if (start === -1 || end === -1) fail(`packages/games/index.ts에서 ${name} 객체를 찾지 못함`);
  lines.splice(end, 0, line);
  return lines.join("\n");
}

function registerInIndex(text, id) {
  const c = camel(id);
  // key(id)는 [a-z0-9-"]만 담아 정규식에 그대로 넣어도 된다
  if (new RegExp(`^\\s*${key(id)}:`, "m").test(text)) {
    fail(`packages/games/index.ts에 이미 ${id}가 있음`);
  }
  const imports = [
    `import { i18n as ${c}I18n } from "./${id}/i18n";`,
    `import { manifest as ${c}Manifest } from "./${id}/manifest";`,
    `import { rules as ${c}Rules } from "./${id}/rules";`,
  ];
  // 게임 import 마지막 줄 뒤에 붙인다
  const lines = text.split("\n");
  let last = -1;
  lines.forEach((l, i) => {
    if (/^import .* from "\.\/[^"]+";$/.test(l)) last = i;
  });
  if (last === -1) fail("packages/games/index.ts에서 게임 import를 찾지 못함");
  lines.splice(last + 1, 0, ...imports);
  let out = lines.join("\n");
  out = appendToObject(out, "games", `  ${key(id)}: { manifest: ${c}Manifest, rules: ${c}Rules },`);
  out = appendToObject(out, "texts", `  ${key(id)}: ${c}I18n,`);
  out = appendToObject(out, "scenes", `  ${key(id)}: () => import("./${id}/scene"),`);
  return out;
}

// ── 데모 페이지·E2E 뼈대 (문자열 템플릿) ─────────────────────

function parallelDemo(id) {
  const c = camel(id);
  return `"use client";

import { games, scenes } from "@hocade/games";
import type { GameScene, GameSceneContext, RankEntry } from "@hocade/shared";
import { useLocale } from "next-intl";
import { useEffect, useState } from "react";
import { GameCanvas } from "../../../../components/GameCanvas";
import { createKeyboardInput } from "../../../../lib/input/keyboard";
import { gameT } from "../../../../lib/lobby";
import { createLocalParallelLoop, type LocalParallelLoop } from "../../../../lib/localParallelLoop";
import type { Locale } from "../../../../lib/i18n/locale";
import { useValueText } from "../../../../lib/i18n/useValueText";
import { formatValue } from "../../../../lib/resultText";

// ${id} 데모: 서버 없이 혼자 플레이 (pnpm new:game으로 만든 뼈대). 경기 중에는 점수·정오를 보여 주지 않는다.
const { manifest, rules } = games[${JSON.stringify(id)}];
const ME = "p0";
/** E2E가 같은 시드로 정답을 계산할 수 있게 고정한다 (라운드마다 +1) */
const BASE_SEED = 1000;

export default function ${pascal(id)}DemoPage() {
  const tValue = useValueText();
  const lang = useLocale() as Locale;
  const [scene, setScene] = useState<GameScene | null>(null);
  const [round, setRound] = useState(0);
  const [difficulty, setDifficulty] = useState<string>(manifest.defaultDifficulty);
  const [result, setResult] = useState<RankEntry | null>(null);
  const [left, setLeft] = useState<number>(manifest.durationSec);
  const [setup, setSetup] = useState<{
    loop: LocalParallelLoop;
    ctx: GameSceneContext;
    lang: Locale;
  } | null>(null);

  // 씬 모듈은 Phaser를 포함하므로 브라우저에서만 불러온다
  useEffect(() => {
    void scenes[${JSON.stringify(id)}]().then((m) => setScene(m.scene));
  }, []);

  useEffect(() => {
    const seed = BASE_SEED + round;
    const keyboard = createKeyboardInput(manifest.input.actions);
    const loop = createLocalParallelLoop({
      manifest,
      rules,
      difficulty,
      seed,
      me: ME,
      onEnd: (ranking) => setResult(ranking.find((r) => r.playerId === ME) ?? null),
    });
    loop.start();
    const ctx: GameSceneContext = {
      me: ME,
      players: [{ id: ME, index: 0, nickname: "나" }],
      difficulty,
      seed,
      startedAt: performance.now(),
      input: { read: () => keyboard.read() },
      net: loop.net,
      events: { emit: () => {} },
      t: gameT(manifest.id, lang),
    };
    window.__hocade = { ...window.__hocade, ${c}: loop.peek };
    setSetup({ loop, ctx, lang });
    setResult(null);
    setLeft(manifest.durationSec);

    const tick = setInterval(() => {
      const endsAt = loop.peek().endsAt;
      if (endsAt !== null) setLeft(Math.max(0, Math.ceil((endsAt - Date.now()) / 1000)));
    }, 200);

    return () => {
      clearInterval(tick);
      loop.stop();
      keyboard.dispose();
    };
  }, [round, difficulty, lang]);

  return (
    <>
      <h1 className="mb-2 text-xl font-bold">{${JSON.stringify(id)}} 혼자 플레이</h1>
      <div className="mb-3 flex items-center gap-3 text-sm">
        <span data-testid="time-left">남은 시간 {left}초</span>
        {manifest.difficulties.map((d) => (
          <button
            key={d}
            type="button"
            data-testid={\`difficulty-\${d}\`}
            className={\`rounded px-3 py-1 \${difficulty === d ? "bg-slate-900 text-white" : "bg-slate-200 text-slate-900"}\`}
            onClick={() => setDifficulty(d)}
          >
            {d === "normal" ? "보통" : "어려움"}
          </button>
        ))}
      </div>
      <div className="relative mx-auto aspect-[9/16] h-[70vh]">
        {scene && setup && (
          <GameCanvas
            // key는 setup에서 뽑는다. state가 먼저 바뀌면 캔버스가 예전 ctx로 리마운트된다 (M3-13)
            key={\`\${setup.ctx.seed}-\${setup.ctx.difficulty}-\${setup.lang}\`}
            width={720}
            height={1280}
            className="h-full w-full overflow-hidden rounded"
            scenes={() => [scene.create(setup.ctx)]}
          />
        )}
        {result && (
          <div
            data-testid="result"
            className="absolute inset-0 flex flex-col items-center justify-center gap-3 rounded bg-slate-900/70 text-white"
          >
            <p className="text-2xl font-bold">결과</p>
            <p data-testid="result-value">{formatValue(manifest.id, result.value, result.record, tValue, lang)}</p>
            <button
              type="button"
              className="rounded bg-white px-4 py-2 font-bold text-slate-900"
              onClick={() => setRound((r) => r + 1)}
            >
              다시 하기
            </button>
          </div>
        )}
      </div>
    </>
  );
}
`;
}

function parallelSpec(id) {
  const c = camel(id);
  return `import { games } from "@hocade/games";
import type { AnswerResult, ParallelRules } from "@hocade/shared";
import { createRng } from "@hocade/shared";
import { expect, type Page, test } from "@playwright/test";

// ${id}: 서버 없이 혼자 플레이 (pnpm new:game으로 만든 뼈대). 게임에 맞게 정답 계산(solve)과 시나리오를 늘린다.
// 정답은 테스트가 시드로 직접 계산한다 → 씬·로컬 루프가 서버와 같은 문제열을 쓰는지 바깥에서 확인하는 셈
const rules = games[${JSON.stringify(id)}].rules as ParallelRules<unknown, unknown, unknown>;
/** 데모 페이지의 BASE_SEED + round(0) */
const SEED = 1000;

/** 문제 → 정답 (게임에 맞게 바꾼다) */
const solve = (p: unknown) => (p as { n: number }).n;

interface Progress {
  q: number;
  results: AnswerResult[];
  score: number;
  endsAt: number | null;
  over: boolean;
}

const state = (page: Page) =>
  page.evaluate(() => window.__hocade?.${c}?.() as Progress | undefined);

/** 서버 puzzleAt과 같은 규약: 시드 하나로 만든 Rng를 0번부터 이어 쓴다 */
function puzzles(difficulty: string, count: number) {
  const rng = createRng(SEED);
  const cfg = rules.config(difficulty);
  return Array.from({ length: count }, (_, i) => rules.generate(rng, cfg, i));
}

async function ready(page: Page) {
  await page.goto("/dev/${id}");
  await expect(page.locator("[data-testid=game-canvas] canvas")).toHaveCount(1);
  // 루프가 실제로 시작됐는지로 판단한다 (시간이 아니라 상태 도달)
  await expect.poll(async () => (await state(page))?.endsAt).not.toBeNull();
}

test("${id} 혼자 플레이: 정답을 내면 다음 문제로", async ({ page }, info) => {
  await ready(page);
  const [p0] = puzzles("normal", 1);
  await page.keyboard.type(String(solve(p0)));
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await state(page))?.q).toBe(1);
  expect((await state(page))!.results[0]).toMatchObject({ q: 0, correct: true });
  await page.screenshot({ path: info.outputPath("answered.png") });
});
`;
}

function boardDemo(id) {
  return parallelDemo(id)
    .replace(
      'import { createLocalParallelLoop, type LocalParallelLoop } from "../../../../lib/localParallelLoop";',
      'import { createLocalBoardLoop, type LocalBoardLoop } from "../../../../lib/localBoardLoop";',
    )
    .replace("loop: LocalParallelLoop;", "loop: LocalBoardLoop;")
    .replace("createLocalParallelLoop({", "createLocalBoardLoop({")
    .replace("경기 중에는 점수·정오를 보여 주지 않는다.", "판형(문제 풀이형): 판 하나에 수를 둔다.")
    .replace(
      "/** E2E가 같은 시드로 정답을 계산할 수 있게 고정한다 (라운드마다 +1) */",
      "/** E2E가 같은 시드로 판을 계산할 수 있게 고정한다 (라운드마다 +1) */",
    )
    .replace(
      "const keyboard = createKeyboardInput(manifest.input.actions);",
      "// 판형은 캔버스 안을 누른다(pointer). 키보드 입력은 쓰지 않지만 ctx 모양을 맞춘다\n    const keyboard = createKeyboardInput(manifest.input.actions);",
    );
}

function boardSpec(id) {
  const c = camel(id);
  return `import { games } from "@hocade/games";
import type { BoardRules } from "@hocade/shared";
import { createRng } from "@hocade/shared";
import { expect, type Page, test } from "@playwright/test";

// ${id}: 서버 없이 혼자 플레이 (pnpm new:game --kind board로 만든 뼈대). 게임에 맞게 배치·시나리오를 바꾼다.
// 판은 테스트가 시드로 직접 계산한다 → 씬·로컬 루프가 서버와 같은 판을 쓰는지 바깥에서 확인하는 셈
type Board = { answers: number[] };
type Cfg = { memorizeMs: number };
const rules = games[${JSON.stringify(id)}].rules as unknown as BoardRules<Cfg, Board, unknown>;
/** 데모 페이지의 BASE_SEED + round(0) */
const SEED = 1000;
const cfg = rules.config("normal");
const board = rules.board(createRng(SEED), cfg);
const DURATION_MS = games[${JSON.stringify(id)}].manifest.durationSec * 1000;

// 씬의 디자인 해상도와 카드·제출 버튼 배치 (packages/games/${id}/scene.ts)
const W = 720;
const H = 1280;
const COLS = 3;
const CARD = { w: 190, h: 130, gap: 24, top: 260 };
const SUBMIT = { x: W / 2, y: H - 170 };

interface Progress {
  q: number;
  play: { picked: number[]; submittedAt: number | null };
  endsAt: number | null;
  over: boolean;
}

const state = (page: Page) =>
  page.evaluate(() => window.__hocade?.${c}?.() as Progress | undefined);

/** 디자인 좌표를 캔버스 화면 좌표로 바꿔 누른다 (Scale.FIT, 9:16 상자라 가로세로 배율이 같다) */
async function tapAt(page: Page, x: number, y: number) {
  const box = (await page.locator("[data-testid=game-canvas] canvas").boundingBox())!;
  const scale = box.width / W;
  await page.mouse.click(box.x + x * scale, box.y + y * scale);
}

const cardCenter = (i: number) => {
  const rowW = COLS * CARD.w + (COLS - 1) * CARD.gap;
  return {
    x: (W - rowW) / 2 + (i % COLS) * (CARD.w + CARD.gap) + CARD.w / 2,
    y: CARD.top + Math.floor(i / COLS) * (CARD.h + CARD.gap) + CARD.h / 2,
  };
};

async function ready(page: Page) {
  await page.goto("/dev/${id}");
  await expect(page.locator("[data-testid=game-canvas] canvas")).toHaveCount(1);
  await expect.poll(async () => (await state(page))?.endsAt).not.toBeNull();
}

/** 외우기가 끝날 때까지 (로컬 루프 시작 시각 기준, 상태 도달로 판단) */
async function pickPhase(page: Page) {
  await expect
    .poll(
      async () => {
        const s = await state(page);
        return s?.endsAt ? Date.now() - (s.endsAt - DURATION_MS) : 0;
      },
      { timeout: cfg.memorizeMs + 5_000 },
    )
    .toBeGreaterThan(cfg.memorizeMs + 200);
}

test("${id} 혼자 플레이: 정답 카드를 골라 제출한다", async ({ page }, info) => {
  await ready(page);
  await pickPhase(page);
  for (const [n, i] of board.answers.entries()) {
    const c = cardCenter(i);
    await tapAt(page, c.x, c.y);
    await expect.poll(async () => (await state(page))?.q).toBe(n + 1);
  }
  await tapAt(page, SUBMIT.x, SUBMIT.y);
  await expect.poll(async () => (await state(page))?.play.submittedAt).not.toBeNull();
  expect((await state(page))!.play.picked.toSorted()).toEqual(board.answers.toSorted());
  await page.screenshot({ path: info.outputPath("submitted.png") });
});
`;
}

function realtimeDemo(id) {
  const c = camel(id);
  return `"use client";

import { games, scenes } from "@hocade/games";
import type { GameScene, GameSceneContext, RankEntry } from "@hocade/shared";
import { useLocale } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { GameCanvas } from "../../../../components/GameCanvas";
import { TouchControls } from "../../../../components/TouchControls";
import { createGameInput } from "../../../../lib/input/game";
import { gameT } from "../../../../lib/lobby";
import { createTouchState } from "../../../../lib/input/touch";
import { createLocalLoop, type LocalLoop } from "../../../../lib/localLoop";
import type { Locale } from "../../../../lib/i18n/locale";
import { useValueText } from "../../../../lib/i18n/useValueText";
import { formatValue } from "../../../../lib/resultText";

// ${id} 데모: 서버 없이 혼자 플레이 (pnpm new:game으로 만든 뼈대)
const { manifest, rules } = games[${JSON.stringify(id)}];
const ME = "p0";

export default function ${pascal(id)}DemoPage() {
  const tValue = useValueText();
  const lang = useLocale() as Locale;
  const [scene, setScene] = useState<GameScene | null>(null);
  const [round, setRound] = useState(0);
  const [result, setResult] = useState<RankEntry | null>(null);
  const touch = useRef(createTouchState()).current;
  const [setup, setSetup] = useState<{
    loop: LocalLoop;
    ctx: GameSceneContext;
    lang: Locale;
  } | null>(null);

  // 씬 모듈은 Phaser를 포함하므로 브라우저에서만 불러온다
  useEffect(() => {
    void scenes[${JSON.stringify(id)}]().then((m) => setScene(m.scene));
  }, []);

  useEffect(() => {
    const input = createGameInput(manifest.input.actions, touch);
    const loop = createLocalLoop({
      manifest,
      rules,
      players: [{ id: ME, index: 0 }],
      me: ME,
      seed: round + 1,
      onEnd: (ranking) => setResult(ranking.find((r) => r.playerId === ME) ?? null),
    });
    const ctx: GameSceneContext = {
      me: ME,
      players: [{ id: ME, index: 0, nickname: "나" }],
      difficulty: manifest.defaultDifficulty,
      seed: round + 1,
      input: { read: () => input.read() },
      hud: {
        touch: window.matchMedia("(pointer: coarse)").matches,
        setCooldown: (action, remaining) => {
          touch.cooldown[action] = remaining;
        },
      },
      net: loop.net,
      events: { emit: () => {} },
      t: gameT(manifest.id, lang),
    };
    window.__hocade = { ...window.__hocade, ${c}: loop.peek };
    setSetup({ loop, ctx, lang });
    setResult(null);
    loop.start();
    return () => {
      loop.stop();
      input.dispose();
    };
  }, [round, touch, lang]);

  return (
    <>
      <h1 className="mb-2 text-xl font-bold">{${JSON.stringify(id)}} 혼자 플레이</h1>
      <div className="relative mx-auto aspect-[9/16] h-[70vh]">
        {scene && setup && (
          <GameCanvas
            // key는 round가 아니라 setup에서 뽑는다 (M3-13)
            key={\`\${setup.ctx.seed}-\${setup.lang}\`}
            width={720}
            height={1280}
            className="h-full w-full overflow-hidden rounded"
            scenes={() => [scene.create(setup.ctx)]}
          />
        )}
        {result && (
          <div
            data-testid="result"
            className="absolute inset-0 flex flex-col items-center justify-center gap-3 rounded bg-slate-900/70 text-white"
          >
            <p className="text-2xl font-bold">결과</p>
            <p data-testid="result-value">{formatValue(manifest.id, result.value, result.record, tValue, lang)}</p>
            <button
              type="button"
              className="rounded bg-white px-4 py-2 font-bold text-slate-900"
              onClick={() => setRound((r) => r + 1)}
            >
              다시 하기
            </button>
          </div>
        )}
      </div>
      <TouchControls actions={manifest.input.actions} stage={manifest.stage} state={touch} />
    </>
  );
}
`;
}

function realtimeSpec(id) {
  const c = camel(id);
  return `import { expect, type Page, test } from "@playwright/test";

// ${id}: 서버 없이 혼자 플레이 (pnpm new:game으로 만든 뼈대). 게임에 맞게 상태 모양과 시나리오를 바꾼다.
// 시간이 아니라 상태 도달로 판단한다 (키를 N ms 누르기 대신 목표 위치에 도달하면 떼기)
interface Body {
  id: string;
  x: number;
  y: number;
}
type State = { t: number; bodies: Body[] };

const state = (page: Page) =>
  page.evaluate(() => window.__hocade?.${c}?.() as State | undefined);
const me = async (page: Page) => (await state(page))?.bodies.find((b) => b.id === "p0");

async function ready(page: Page) {
  await page.goto("/dev/${id}");
  await expect(page.locator("[data-testid=game-canvas] canvas")).toHaveCount(1);
  await expect.poll(async () => (await state(page))?.t ?? 0).toBeGreaterThan(0);
}

test("${id} 혼자 플레이: 방향키로 움직인다", async ({ page }, info) => {
  await ready(page);
  const x0 = (await me(page))!.x;
  await page.keyboard.down("ArrowRight");
  await expect.poll(async () => (await me(page))!.x).toBeGreaterThan(x0 + 0.3);
  await page.keyboard.up("ArrowRight");
  await page.screenshot({ path: info.outputPath("moved.png") });
});
`;
}

/** 각자 진행형 데모: realtimeDemo와 같고 루프만 createLocalLaneLoop */
function laneDemo(id) {
  return (
    realtimeDemo(id)
      .replace(
        'import { createLocalLoop, type LocalLoop } from "../../../../lib/localLoop";',
        'import { createLocalLaneLoop, type LocalLaneLoop } from "../../../../lib/localLaneLoop";',
      )
      .replace("loop: LocalLoop;", "loop: LocalLaneLoop;")
      .replace(
        `    const loop = createLocalLoop({
      manifest,
      rules,
      players: [{ id: ME, index: 0 }],
      me: ME,`,
        `    const loop = createLocalLaneLoop({
      manifest,
      rules,
      me: { id: ME, index: 0 },`,
      )
      // 못 끝내면 기록 없음 (rankByFinish noRecord)
      .replace(
        'import { formatValue } from "../../../../lib/resultText";',
        'import { formatEntry } from "../../../../lib/resultText";',
      )
      .replace(
        "{formatValue(manifest.id, result.value, result.record, tValue, lang)}",
        "{formatEntry(manifest.id, result, tValue, lang, true)}",
      )
  );
}

function laneSpec(id) {
  const c = camel(id);
  return `import { expect, type Page, test } from "@playwright/test";

// ${id}: 서버 없이 혼자 플레이 (pnpm new:game으로 만든 뼈대). 게임에 맞게 몸 모양과 시나리오를 바꾼다.
// 시간이 아니라 상태 도달로 판단한다 (키를 N ms 누르기 대신 목표 위치에 도달하면 떼기)
interface Lane {
  body: { x: number; y: number };
  steps: number;
  finishedStep?: number;
}

const lane = (page: Page) =>
  page.evaluate(() => window.__hocade?.${c}?.() as Lane | undefined);

async function ready(page: Page) {
  await page.goto("/dev/${id}");
  await expect(page.locator("[data-testid=game-canvas] canvas")).toHaveCount(1);
  await expect.poll(async () => (await lane(page))?.steps ?? 0).toBeGreaterThan(0);
}

test("${id} 혼자 플레이: 위로 올라간다", async ({ page }, info) => {
  await ready(page);
  const y0 = (await lane(page))!.body.y;
  await page.keyboard.down("ArrowUp");
  await expect.poll(async () => (await lane(page))!.body.y).toBeGreaterThan(y0 + 0.3);
  await page.keyboard.up("ArrowUp");
  await page.screenshot({ path: info.outputPath("moved.png") });
});
`;
}

// ── 실행 ────────────────────────────────────────────

const args = parseArgs(process.argv.slice(2));
const { id, kind } = args;
const { template, title } = KINDS[kind];
const templateDir = path.join(GAMES, `_${template}`);
const gameDir = path.join(GAMES, id);
const demoFile = path.join(ROOT, `apps/web/app/(shell)/dev/${id}/page.dev.tsx`);
const specFile = path.join(ROOT, `apps/web/e2e/dev-${id}.spec.ts`);
const iconFile = path.join(ICONS, `${id}.svg`);

// 모두 확인한 뒤에 쓴다 (중간에 실패해서 반쯤 만들어진 상태를 남기지 않는다)
for (const p of [gameDir, path.dirname(demoFile), specFile, iconFile]) {
  if (existsSync(p)) fail(`이미 있음: ${path.relative(ROOT, p)}`);
}
const writes = new Map();
for (const name of readdirSync(templateDir)) {
  const text = readFileSync(path.join(templateDir, name), "utf8");
  writes.set(path.join(gameDir, name), rename(text, template, id));
}
writes.set(INDEX, registerInIndex(readFileSync(INDEX, "utf8"), id));
const debug = readFileSync(DEBUG_D_TS, "utf8");
if (new RegExp(`^\\s*${camel(id)}\\?:`, "m").test(debug)) {
  fail(`apps/web/lib/debug.d.ts에 이미 ${camel(id)}가 있음`);
}
writes.set(
  DEBUG_D_TS,
  // __hocade 블록의 닫는 줄 앞 (끝에 붙인다)
  insertLine(
    debug,
    DEBUG_D_TS,
    (l, i, lines) => l === "    };" && lines.slice(0, i).some((x) => x.includes("__hocade?: {")),
    `      ${camel(id)}?: () => unknown;`,
    "before",
  ),
);
// 소개 페이지 문구·스크린샷 크기 (없으면 /games/<id> 정적 생성이 실패한다)
for (const { lang, file } of MESSAGES) {
  const messages = JSON.parse(readFileSync(file, "utf8"));
  if (!messages.gameAbout) fail(`${path.relative(ROOT, file)}에 gameAbout이 없음`);
  if (messages.gameAbout[id]) fail(`${path.relative(ROOT, file)}에 이미 gameAbout.${id}가 있음`);
  messages.gameAbout[id] = ABOUT_PLACEHOLDER[lang];
  writes.set(file, `${JSON.stringify(messages, null, 2)}\n`);
}
const sizes = JSON.parse(readFileSync(SIZES, "utf8"));
if (sizes[id]) fail(`${path.relative(ROOT, SIZES)}에 이미 ${id}가 있음`);
sizes[id] = DEFAULT_SIZE;
writes.set(SIZES, `${JSON.stringify(sizes, null, 2)}\n`);
writes.set(iconFile, ICON_PLACEHOLDER);

const MAKERS = {
  parallel: [parallelDemo, parallelSpec],
  board: [boardDemo, boardSpec],
  realtime: [realtimeDemo, realtimeSpec],
  lane: [laneDemo, laneSpec],
};
writes.set(demoFile, MAKERS[kind][0](id));
writes.set(specFile, MAKERS[kind][1](id));

const rel = (p) => path.relative(ROOT, p);
console.log(`${title} 게임 ${id} (템플릿 _${template})`);
for (const p of writes.keys()) console.log(`  ${existsSync(p) ? "수정" : "생성"} ${rel(p)}`);
if (args.dryRun) {
  console.log("--dry-run: 아무것도 쓰지 않았습니다");
  process.exit(0);
}

for (const [p, text] of writes) {
  mkdirSync(path.dirname(p), { recursive: true });
  writeFileSync(p, text);
}
const prettier = path.join(ROOT, "node_modules/.bin/prettier");
if (existsSync(prettier)) {
  // SVG는 prettier가 다루지 않는다 (넘기면 "No parser" 오류로 멈춘다)
  const formattable = [...writes.keys()].filter((p) => !p.endsWith(".svg"));
  execFileSync(prettier, ["--write", "--log-level", "warn", ...formattable], {
    stdio: "inherit",
  });
} else {
  console.log("prettier가 없어 포맷하지 않았습니다: pnpm install 뒤 pnpm format");
}

console.log(`
다음 할 일:
  - docs/GAMES.md에 ${id} 규칙 절을 쓰고, SPEC.md에 작업 행이 있는지 확인
  - apps/web/i18n/messages/{ko,en}.json 의 gameAbout.${id} 자리 문구를 소개·규칙·잘하는 법(3~4줄)·이럴 때 좋아요(2~3줄)로 바꾼다
  - 스크린샷: pnpm --filter @hocade/web screenshots (언어마다 public/games/${id}.png·public/games/en/${id}.png, sizes.json)
  - 로비 아이콘: apps/web/public/games/icons/${id}.svg 자리 그림을 게임 그림으로 바꾼다 (64×64 흰 선)
  - packages/games/${id}/ 의 rules·scene·i18n을 규칙에 맞게 바꾼다 (manifest.modes는 없으면 방 경기만, ARCHITECTURE §5.1)
  - apps/web/e2e/dev-${id}.spec.ts 의 시나리오를 게임에 맞게 늘린다
  - 확인: pnpm typecheck && pnpm lint && pnpm test && pnpm build && pnpm test:e2e
  - 데모: pnpm --filter @hocade/web dev → http://localhost:3000/dev/${id}`);

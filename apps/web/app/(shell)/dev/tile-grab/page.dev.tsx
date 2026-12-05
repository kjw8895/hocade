"use client";

import { games, scenes } from "@hocade/games";
import type { GameScene, GameSceneContext, RankEntry } from "@hocade/shared";
import { createRng } from "@hocade/shared";
import { useLocale } from "next-intl";
import { useEffect, useState } from "react";
import { GameCanvas } from "../../../../components/GameCanvas";
import { portraitSize } from "../../../../components/room/GameStage";
import { createKeyboardInput } from "../../../../lib/input/keyboard";
import { gameT } from "../../../../lib/lobby";
import { createLocalBoardLoop, type LocalBoardLoop } from "../../../../lib/localBoardLoop";
import type { Locale } from "../../../../lib/i18n/locale";
import { useValueText } from "../../../../lib/i18n/useValueText";
import { formatValue } from "../../../../lib/resultText";

// 땅따먹기 데모 (M5-86): 서버 없이 플레이. 로비는 2명부터지만(SPEC Q121) 데모는 혼자 칠해 볼 수 있다.
// ?players=N(2~12)이면 봇 N-1명이 시드대로 칸을 눌러 공유 판을 함께 칠한다 (판 크기·남의 칸 덮어쓰기·순위 확인용).
// 판 크기는 봇을 포함한 인원으로 정하고, 채점은 로컬 루프가 서버와 같은 boardEntries(settle)로 모두를 한다
const { manifest, rules } = games["tile-grab"];
const ME = "p0";
/** E2E가 같은 시드로 판을 계산할 수 있게 고정한다 (라운드마다 +1) */
const BASE_SEED = 1000;
/** 봇 하나가 칸을 누르는 간격 */
const BOT_MS = 400;
/** 방 화면과 같은 캔버스 (stageAspect "3:4" → 720×960). 상자는 높이 70vh 또는 폭 100% 중 작은 쪽에 맞춰 3:4를 지킨다 */
const SIZE = portraitSize(manifest);

export default function TileGrabDemoPage() {
  const tValue = useValueText();
  const lang = useLocale() as Locale;
  const [scene, setScene] = useState<GameScene | null>(null);
  const [round, setRound] = useState(0);
  const [count, setCount] = useState<number | null>(null);
  const [ranking, setRanking] = useState<RankEntry[] | null>(null);
  const [left, setLeft] = useState<number>(manifest.durationSec);
  const [setup, setSetup] = useState<{
    loop: LocalBoardLoop;
    ctx: GameSceneContext;
    lang: Locale;
  } | null>(null);

  // 씬 모듈은 Phaser를 포함하므로 브라우저에서만 불러온다
  useEffect(() => {
    void scenes["tile-grab"]().then((m) => setScene(m.scene));
    const n = Number(new URLSearchParams(window.location.search).get("players"));
    setCount(Number.isInteger(n) && n >= 2 && n <= manifest.players.max ? n : 1);
  }, []);

  useEffect(() => {
    if (count === null) return;
    const seed = BASE_SEED + round;
    const difficulty = manifest.defaultDifficulty;
    const players = Array.from({ length: count }, (_, i) => ({
      id: i === 0 ? ME : `b${i}`,
      index: i,
      nickname: i === 0 ? "나" : `봇${i}`,
    }));
    const bots = players.slice(1);
    // 판형은 캔버스 안을 누른다(pointer). 키보드 입력은 쓰지 않지만 ctx 모양을 맞춘다
    const keyboard = createKeyboardInput(manifest.input.actions);
    let final: RankEntry[] | null = null;
    const loop = createLocalBoardLoop({
      manifest,
      rules,
      difficulty,
      seed,
      me: ME,
      playerCount: count,
      myIndex: 0,
      others: bots.map((b) => b.id),
      onEnd: (r) => {
        final = r;
        setRanking(r);
      },
    });
    loop.start();
    const size = rules.board(createRng(seed), rules.config(), count).size;
    // 봇: 시드로 고른 칸을 차례로 누른다. 봇 수만큼 나눠 BOT_MS마다 한 명씩 돌아가며
    const rng = createRng(seed + 7);
    let turn = 0;
    const botTimer =
      bots.length > 0
        ? setInterval(() => {
            const bot = bots[turn % bots.length]!;
            turn += 1;
            loop.act(bot, { cell: rng.int(0, size * size - 1) });
          }, BOT_MS / bots.length)
        : undefined;

    const ctx: GameSceneContext = {
      me: ME,
      players,
      difficulty,
      seed,
      playerCount: count,
      startedAt: performance.now(),
      input: { read: () => keyboard.read() },
      net: loop.net,
      events: { emit: () => {} },
      t: gameT(manifest.id, lang),
    };
    window.__hocade = {
      ...window.__hocade,
      tileGrab: () => ({ ...loop.peek(), size, ranking: final }),
    };
    setSetup({ loop, ctx, lang });
    setRanking(null);
    setLeft(manifest.durationSec);

    const tick = setInterval(() => {
      const endsAt = loop.peek().endsAt;
      if (endsAt !== null) setLeft(Math.max(0, Math.ceil((endsAt - Date.now()) / 1000)));
    }, 200);

    return () => {
      clearInterval(tick);
      if (botTimer !== undefined) clearInterval(botTimer);
      loop.stop();
      keyboard.dispose();
    };
  }, [count, round, lang]);

  const mine = ranking?.find((r) => r.playerId === ME) ?? null;

  return (
    <>
      <h1 className="mb-2 text-xl font-bold">
        땅따먹기 {count && count > 1 ? `${count}명(봇 ${count - 1})` : "혼자"}
      </h1>
      <div className="mb-3 flex items-center gap-3 text-sm">
        <span data-testid="time-left">남은 시간 {left}초</span>
      </div>
      <div className="relative mx-auto aspect-[3/4] w-[min(100%,52.5vh)]">
        {scene && setup && (
          <GameCanvas
            // key는 setup에서 뽑는다. state가 먼저 바뀌면 캔버스가 예전 ctx로 리마운트된다 (M3-13)
            key={`${setup.ctx.seed}-${setup.ctx.players.length}-${setup.lang}`}
            width={SIZE.w}
            height={SIZE.h}
            className="h-full w-full overflow-hidden rounded"
            scenes={() => [scene.create(setup.ctx)]}
          />
        )}
        {ranking && mine && (
          <div
            data-testid="result"
            className="absolute inset-0 flex flex-col items-center justify-center gap-3 rounded bg-slate-900/70 text-white"
          >
            <p className="text-2xl font-bold">결과</p>
            <p data-testid="result-value">
              {mine.rank}위 · {formatValue(manifest.id, mine.value, mine.record, tValue, lang)}
            </p>
            {ranking.length > 1 && (
              <ol data-testid="result-ranking" className="text-sm">
                {ranking.map((r) => (
                  <li key={r.playerId}>
                    {r.rank}위 {r.playerId === ME ? "나" : r.playerId} {r.value}칸
                  </li>
                ))}
              </ol>
            )}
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

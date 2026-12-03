"use client";

import { games, scenes } from "@hocade/games";
import type { GameScene, GameSceneContext, RankEntry } from "@hocade/shared";
import { boardEntries, createRng, rankByValue } from "@hocade/shared";
import { useLocale } from "next-intl";
import { useEffect, useState } from "react";
import { GameCanvas } from "../../../../components/GameCanvas";
import { createKeyboardInput } from "../../../../lib/input/keyboard";
import { gameT } from "../../../../lib/lobby";
import { createLocalBoardLoop, type LocalBoardLoop } from "../../../../lib/localBoardLoop";
import type { Locale } from "../../../../lib/i18n/locale";
import { useValueText } from "../../../../lib/i18n/useValueText";
import { formatEntry } from "../../../../lib/resultText";

// 눈치 숫자 데모 (M5-63): 서버 없이 혼자 연습(숫자 1~3, 늘 1등). 고르기 10초 → 공개 10초 → 결과.
// ?players=N(2~12)이면 봇 N-1명이 시드로 숫자를 골라 함께 공개한다 (두 줄 배치·겹침 도장 확인용).
// 봇이 있으면 채점은 서버와 같은 boardEntries(settle) → rankByValue로 페이지가 한다
const { manifest, rules } = games["unique-pick"];
const ME = "p0";
/** E2E가 같은 시드로 봇 숫자를 계산할 수 있게 고정한다 (라운드마다 +1) */
const BASE_SEED = 1000;

/** 봇 숫자: 시드로 1~range (E2E도 이 식으로 계산한다) */
function botPicks(seed: number, bots: number, range: number): number[] {
  const rng = createRng(seed + 7);
  return Array.from({ length: bots }, () => rng.int(1, range));
}

type Phase = "pick" | "reveal" | "result";

export default function UniquePickDemoPage() {
  const tValue = useValueText();
  const lang = useLocale() as Locale;
  const [scene, setScene] = useState<GameScene | null>(null);
  const [round, setRound] = useState(0);
  const [count, setCount] = useState<number | null>(null);
  const [phase, setPhase] = useState<Phase>("pick");
  const [result, setResult] = useState<RankEntry | null>(null);
  const [left, setLeft] = useState<number>(manifest.durationSec);
  const [setup, setSetup] = useState<{
    loop: LocalBoardLoop;
    ctx: GameSceneContext;
    lang: Locale;
  } | null>(null);

  // 씬 모듈은 Phaser를 포함하므로 브라우저에서만 불러온다
  useEffect(() => {
    void scenes["unique-pick"]().then((m) => setScene(m.scene));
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
    const bots = botPicks(seed, count - 1, Math.max(count, 3));
    const keyboard = createKeyboardInput(manifest.input.actions);
    let ranking: RankEntry[] | null = null;
    const subs = new Set<(r: readonly RankEntry[]) => void>();
    const events: { reveal?: unknown; hidden?: unknown } = {};
    let revealTimer: ReturnType<typeof setTimeout> | undefined;

    const loop = createLocalBoardLoop({
      manifest,
      rules,
      difficulty,
      seed,
      me: ME,
      onEnd: (solo) => {
        // 봇이 있으면 모두의 play로 다시 채점한다 (서버 boardRound.end와 같은 길)
        const plays: Record<string, unknown> = { [ME]: loop.peek().play };
        bots.forEach((pick, i) => (plays[`b${i + 1}`] = { pick }));
        ranking =
          count === 1
            ? solo
            : rankByValue(
                boardEntries(
                  rules,
                  rules.board(),
                  players.map((p) => p.id),
                  plays as never,
                  rules.config(difficulty),
                  manifest.durationSec * 1000,
                ),
                manifest.scoring.order,
                manifest.scoring.tieBreak,
              );
        for (const cb of subs) cb(ranking);
        setPhase("reveal");
        revealTimer = setTimeout(
          () => {
            setResult(ranking!.find((r) => r.playerId === ME) ?? null);
            setPhase("result");
          },
          (manifest.revealSec ?? 0) * 1000,
        );
      },
    });
    loop.start();
    const ctx: GameSceneContext = {
      me: ME,
      players,
      difficulty,
      seed,
      startedAt: performance.now(),
      input: { read: () => keyboard.read() },
      net: loop.net,
      events: {
        emit: (type, payload) => {
          if (type === "reveal" || type === "hidden") events[type] = payload;
        },
      },
      t: gameT(manifest.id, lang),
      reveal: {
        onRanking: (cb) => {
          subs.add(cb);
          if (ranking) cb(ranking);
          return () => subs.delete(cb);
        },
      },
    };
    window.__hocade = {
      ...window.__hocade,
      uniquePick: () => ({ ...loop.peek(), bots, ranking, ...events }),
    };
    setSetup({ loop, ctx, lang });
    setResult(null);
    setPhase("pick");
    setLeft(manifest.durationSec);

    const tick = setInterval(() => {
      const endsAt = loop.peek().endsAt;
      if (endsAt !== null) setLeft(Math.max(0, Math.ceil((endsAt - Date.now()) / 1000)));
    }, 200);

    return () => {
      clearInterval(tick);
      clearTimeout(revealTimer);
      loop.stop();
      keyboard.dispose();
    };
  }, [round, count, lang]);

  return (
    <>
      <h1 className="mb-2 text-xl font-bold">
        눈치 숫자 {count === 1 ? "혼자 연습" : `${count ?? ""}명 (봇)`}
      </h1>
      <div className="mb-3 flex items-center gap-3 text-sm">
        <span data-testid="time-left">
          {phase === "pick" ? `남은 시간 ${left}초` : phase === "reveal" ? "공개 중" : "결과"}
        </span>
      </div>
      <div className="relative mx-auto aspect-[9/16] h-[70vh]">
        {scene && setup && (
          <GameCanvas
            // key는 setup에서 뽑는다. state가 먼저 바뀌면 캔버스가 예전 ctx로 리마운트된다 (M3-13)
            key={`${setup.ctx.seed}-${setup.ctx.players.length}-${setup.lang}`}
            width={720}
            height={1280}
            className="h-full w-full overflow-hidden rounded"
            scenes={() => [scene.create(setup.ctx)]}
          />
        )}
        {phase === "result" && result && (
          <div
            data-testid="result"
            className="absolute inset-0 flex flex-col items-center justify-center gap-3 rounded bg-slate-900/70 text-white"
          >
            <p className="text-2xl font-bold">결과 {result.rank}등</p>
            <p data-testid="result-value">
              {formatEntry(manifest.id, result, tValue, lang, count === 1)}
            </p>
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

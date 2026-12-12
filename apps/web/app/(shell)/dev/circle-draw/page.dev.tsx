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
import { grade, resample } from "../../../../../../packages/games/circle-draw/rules";

// 원 그리기 데모 (SPEC M5-100): 서버 없이 혼자 플레이. 그리기 15초(모두 그리면 3초 뒤) → 공개 6초 → 결과.
// ?players=N(2~12)이면 봇 N-1명이 시드로 만든 원을 시작하자마자 공유 판에 내고 함께 공개한다 (두 줄 배치·1등 확인용).
// 봇이 있으면 채점은 서버와 같은 boardEntries(rules.result) → rankByValue로 페이지가 한다
const { manifest, rules } = games["circle-draw"];
const ME = "p0";
/** E2E가 같은 시드로 봇 원을 계산할 수 있게 고정한다 (라운드마다 +1) */
const BASE_SEED = 1000;
const SIZE = { w: 720, h: 960 };

/** 봇 원: 시드로 반지름·흔들림·찌그러짐을 정한 64점 선 (E2E는 window.__hocade로 점수를 본다) */
function botPaths(seed: number, bots: number): number[][] {
  const rng = createRng(seed + 7);
  return Array.from({ length: bots }, () => {
    const r = rng.int(220, 400);
    const wobble = rng.int(0, 12) / 100;
    const squash = 1 + rng.int(0, 25) / 100;
    const phase = rng.int(0, 99) / 10;
    const points: [number, number][] = [];
    for (let a = 0; a <= 2 * Math.PI + 0.01; a += 0.05) {
      const rr = r * (1 + wobble * Math.sin(a * 3 + phase));
      points.push([500 + Math.cos(a) * rr * squash, 500 + Math.sin(a) * rr]);
    }
    return resample(points);
  });
}

type Phase = "draw" | "reveal" | "result";

export default function CircleDrawDemoPage() {
  const tValue = useValueText();
  const lang = useLocale() as Locale;
  const [scene, setScene] = useState<GameScene | null>(null);
  const [round, setRound] = useState(0);
  const [count, setCount] = useState<number | null>(null);
  const [phase, setPhase] = useState<Phase>("draw");
  const [result, setResult] = useState<RankEntry | null>(null);
  const [left, setLeft] = useState<number>(manifest.durationSec);
  const [setup, setSetup] = useState<{
    loop: LocalBoardLoop;
    ctx: GameSceneContext;
    lang: Locale;
  } | null>(null);

  // 씬 모듈은 Phaser를 포함하므로 브라우저에서만 불러온다
  useEffect(() => {
    void scenes["circle-draw"]().then((m) => setScene(m.scene));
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
    const bots = botPaths(seed, count - 1);
    const keyboard = createKeyboardInput(manifest.input.actions);
    let ranking: RankEntry[] | null = null;
    const subs = new Set<(r: readonly RankEntry[]) => void>();
    const events: { reveal?: unknown; drawn?: unknown; x?: unknown; guide?: unknown } = {};
    let revealTimer: ReturnType<typeof setTimeout> | undefined;

    const loop = createLocalBoardLoop({
      manifest,
      rules,
      difficulty,
      seed,
      me: ME,
      playerCount: count,
      onEnd: (solo) => {
        // 봇이 있으면 모두의 play로 다시 채점한다 (서버 boardRound.end와 같은 길)
        const plays: Record<string, unknown> = { [ME]: loop.peek().play };
        bots.forEach((path, i) => (plays[`b${i + 1}`] = { path }));
        ranking =
          count === 1
            ? solo
            : rankByValue(
                boardEntries(
                  rules,
                  rules.board(),
                  players.map((p) => p.id),
                  plays as never,
                  rules.config(),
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
    bots.forEach((path, i) => loop.act({ id: `b${i + 1}`, index: i + 1 }, { path }));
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
          if (type === "reveal" || type === "drawn" || type === "x" || type === "guide") {
            events[type] = payload;
          }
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
      circleDraw: () => ({
        ...loop.peek(),
        bots: bots.map((path) => grade(path).value),
        ranking,
        ...events,
      }),
    };
    setSetup({ loop, ctx, lang });
    setResult(null);
    setPhase("draw");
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
        원 그리기 {count === 1 ? "혼자 플레이" : `${count ?? ""}명 (봇)`}
      </h1>
      <div className="mb-3 flex items-center gap-3 text-sm">
        <span data-testid="time-left">
          {phase === "draw" ? `남은 시간 ${left}초` : phase === "reveal" ? "공개 중" : "결과"}
        </span>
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

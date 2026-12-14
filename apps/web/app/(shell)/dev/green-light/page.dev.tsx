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
import {
  greenAt,
  PUZZLES,
  rules as greenRules,
  type GreenLightBoard,
  type GreenLightPlay,
} from "../../../../../../packages/games/green-light/rules";

// 그린라이트 데모 (SPEC M5-101): 서버 없이 혼자 플레이. 다섯 문제(모두 끝나면 2초 뒤) → 결과.
// ?players=N(2~12)이면 봇 N-1명이 시드로 정한 반응 시간(0.18~0.40초, 가끔 실격)으로 다섯 문제를 한 것으로 치고 함께 채점한다.
// 봇이 있으면 채점은 서버와 같은 boardEntries(rules.result) → rankByValue로 페이지가 한다
const { manifest, rules } = games["green-light"];
const ME = "p0";
/** E2E가 같은 시드로 판을 계산할 수 있게 고정한다 (라운드마다 +1) */
const BASE_SEED = 1000;

/** 봇 한 명의 play: 문제마다 시드로 반응 시간을 고르고, 10%는 초록 0.3초 전에 눌러 실격 */
function botPlay(board: GreenLightBoard, seed: number): GreenLightPlay {
  const rng = createRng(seed);
  let play = greenRules.start();
  for (let q = 0; q < PUZZLES; q++) {
    const reaction = rng.int(1, 10) === 1 ? -300 : rng.int(180, 400);
    const at = greenAt(board, play, q) + reaction;
    play = greenRules.move(board, play, { q, at }, at);
  }
  return play;
}

type Phase = "play" | "result";

export default function GreenLightDemoPage() {
  const tValue = useValueText();
  const lang = useLocale() as Locale;
  const [scene, setScene] = useState<GameScene | null>(null);
  const [round, setRound] = useState(0);
  const [count, setCount] = useState<number | null>(null);
  const [phase, setPhase] = useState<Phase>("play");
  const [result, setResult] = useState<RankEntry | null>(null);
  const [left, setLeft] = useState<number>(manifest.durationSec);
  const [setup, setSetup] = useState<{
    loop: LocalBoardLoop;
    ctx: GameSceneContext;
    lang: Locale;
  } | null>(null);

  // 씬 모듈은 Phaser를 포함하므로 브라우저에서만 불러온다
  useEffect(() => {
    void scenes["green-light"]().then((m) => setScene(m.scene));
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
    const board = greenRules.board(createRng(seed));
    const bots = players.slice(1).map((p, i) => botPlay(board, seed * 100 + i));
    const keyboard = createKeyboardInput(manifest.input.actions);
    const events: { lamps?: unknown; mark?: unknown } = {};
    let ranking: RankEntry[] | null = null;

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
        bots.forEach((play, i) => (plays[`b${i + 1}`] = play));
        ranking =
          count === 1
            ? solo
            : rankByValue(
                boardEntries(
                  rules,
                  board,
                  players.map((p) => p.id),
                  plays as never,
                  rules.config(),
                  manifest.durationSec * 1000,
                ),
                manifest.scoring.order,
                manifest.scoring.tieBreak,
              );
        setResult(ranking.find((r) => r.playerId === ME) ?? null);
        setPhase("result");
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
          if (type === "lamps" || type === "mark") events[type] = payload;
        },
      },
      t: gameT(manifest.id, lang),
    };
    window.__hocade = {
      ...window.__hocade,
      greenLight: () => ({ ...loop.peek(), board, ranking, ...events }),
    };
    setSetup({ loop, ctx, lang });
    setResult(null);
    setPhase("play");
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
  }, [round, count, lang]);

  return (
    <>
      <h1 className="mb-2 text-xl font-bold">
        그린라이트 {count === 1 ? "혼자 플레이" : `${count ?? ""}명 (봇)`}
      </h1>
      <div className="mb-3 flex items-center gap-3 text-sm">
        <span data-testid="time-left">{phase === "play" ? `남은 시간 ${left}초` : "결과"}</span>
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

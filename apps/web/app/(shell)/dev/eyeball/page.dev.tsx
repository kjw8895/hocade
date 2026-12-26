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
  answerOf,
  rules as eyeballRules,
  SCHEDULE,
  type EyeballBoard,
  type EyeballMove,
} from "../../../../../../packages/games/eyeball/rules";

// 눈대중 데모 (SPEC M5-112): 서버 없이 혼자 플레이. 네 단계 → 결과. 주소 뒤 ?seed=N이면 그 문제부터.
// ?players=N(2~12)이면 봇 N-1명이 단계마다 정답 근처 값을 고르는 시간 안에 낸다 (공유 판으로 "n / N명 제출"이 보인다).
// 봇이 있으면 채점은 서버와 같은 boardEntries → rankByValue로 페이지가 한다
const { manifest, rules } = games.eyeball;
const ME = "p0";
/** E2E가 같은 시드로 문제를 계산할 수 있게 고정한다 (라운드마다 +1) */
const BASE_SEED = 1000;

interface BotMove {
  at: number;
  move: EyeballMove;
}

/** 봇 한 명의 답 네 개: 단계가 열리고 1.5~4초 뒤, 정답에서 최대 15% 벗어난 값 */
function botMoves(board: EyeballBoard, seed: number): BotMove[] {
  const rng = createRng(seed);
  return SCHEDULE.map((time, stage) => {
    const answer = answerOf(board, stage);
    const value = Math.min(990, Math.round((answer * rng.int(85, 115)) / 100));
    return {
      at: time.open + rng.int(1_500, 4_000),
      move: { stage, value: stage === 2 ? answer + rng.int(-150, 150) : value },
    };
  });
}

type Phase = "play" | "result";

export default function EyeballDemoPage() {
  const tValue = useValueText();
  const lang = useLocale() as Locale;
  const [scene, setScene] = useState<GameScene | null>(null);
  const [round, setRound] = useState(0);
  const [query, setQuery] = useState<{ count: number; seed: number } | null>(null);
  const [phase, setPhase] = useState<Phase>("play");
  const [result, setResult] = useState<RankEntry | null>(null);
  const [setup, setSetup] = useState<{
    loop: LocalBoardLoop;
    ctx: GameSceneContext;
    lang: Locale;
  } | null>(null);

  // 씬 모듈은 Phaser를 포함하므로 브라우저에서만 불러온다
  useEffect(() => {
    void scenes.eyeball().then((m) => setScene(m.scene));
    const params = new URLSearchParams(window.location.search);
    const n = Number(params.get("players"));
    const seed = Number(params.get("seed"));
    setQuery({
      count: Number.isInteger(n) && n >= 2 && n <= manifest.players.max ? n : 1,
      seed: Number.isInteger(seed) && seed > 0 ? seed : BASE_SEED,
    });
  }, []);

  useEffect(() => {
    // 씬을 받은 뒤 시작한다: 로딩이 길면 첫 단계(점 3초)를 놓친다
    if (query === null || scene === null) return;
    const { count } = query;
    const seed = query.seed + round;
    const difficulty = manifest.defaultDifficulty;
    const players = Array.from({ length: count }, (_, i) => ({
      id: i === 0 ? ME : `b${i}`,
      index: i,
      nickname: i === 0 ? "나" : `봇${i}`,
    }));
    const board = eyeballRules.board(createRng(seed));
    const bots = players.slice(1).map((p, i) => ({
      slot: { id: p.id, index: p.index },
      moves: botMoves(board, seed * 100 + i),
    }));
    const keyboard = createKeyboardInput(manifest.input.actions);
    const events: Record<string, unknown> = {};
    let ranking: RankEntry[] | null = null;

    const loop = createLocalBoardLoop({
      manifest,
      rules,
      difficulty,
      seed,
      me: ME,
      playerCount: count,
      onEnd: (solo) => {
        const plays: Record<string, unknown> = { [ME]: loop.peek().play };
        for (const bot of bots) {
          plays[bot.slot.id] = bot.moves.reduce(
            (play, m) => eyeballRules.move(board, play, m.move, m.at),
            eyeballRules.start(),
          );
        }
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
    const timers = bots.flatMap((bot) =>
      bot.moves.map((m) => setTimeout(() => loop.act(bot.slot, m.move), m.at)),
    );
    const ctx: GameSceneContext = {
      me: ME,
      players,
      difficulty,
      seed,
      startedAt: performance.now(),
      input: { read: () => keyboard.read() },
      net: loop.net,
      events: { emit: (type, payload) => (events[type] = payload) },
      t: gameT(manifest.id, lang),
    };
    window.__hocade = {
      ...window.__hocade,
      eyeball: () => ({ ...loop.peek(), board, ranking, ...events }),
    };
    setSetup({ loop, ctx, lang });
    setResult(null);
    setPhase("play");

    return () => {
      timers.forEach(clearTimeout);
      loop.stop();
      keyboard.dispose();
    };
  }, [round, query, scene, lang]);

  return (
    <>
      <h1 className="mb-2 text-xl font-bold">
        눈대중 {query === null || query.count === 1 ? "혼자 플레이" : `${query.count}명 (봇)`}
      </h1>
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
              {formatEntry(manifest.id, result, tValue, lang, query?.count === 1)}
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

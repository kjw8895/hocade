"use client";

import { games, scenes } from "@hocade/games";
import type { GameScene, GameSceneContext, RankEntry } from "@hocade/shared";
import { useLocale } from "next-intl";
import { useEffect, useState } from "react";
import { GameCanvas } from "../../../../components/GameCanvas";
import { portraitSize } from "../../../../components/room/GameStage";
import { createKeyboardInput } from "../../../../lib/input/keyboard";
import { gameT } from "../../../../lib/lobby";
import { createLocalBoardLoop, type LocalBoardLoop } from "../../../../lib/localBoardLoop";
import type { Locale } from "../../../../lib/i18n/locale";
import { useValueText } from "../../../../lib/i18n/useValueText";
import { formatEntry } from "../../../../lib/resultText";

// 도형 맞추기 데모: 서버 없이 플레이 (SPEC M5-93). 판형(문제 풀이형): 조각 하나를 놓거나 빼는 것이 수 하나.
// 다 채우면 로컬 루프도 서버처럼 5초 뒤 채점한다 (allDoneEndSec, SPEC M5-69).
// ?seed=N: 첫 판 시드 (기본 1000, 사각형·삼각형 판을 골라 보는 용도). ?difficulty=hard: 처음 난이도 (판 보기 /dev/shape-fit/boards에서 연다).
// ?players=N(2~12): 가만히 있는 봇 N-1명과 함께
// (기다리는 글·1명이 아닌 화면 확인용. 봇은 채우지 않으므로 채점은 제한시간에)
const { manifest, rules } = games["shape-fit"];
const ME = "p0";
/** E2E가 같은 시드로 판을 계산할 수 있게 고정한다 (라운드마다 +1) */
const BASE_SEED = 1000;
/** 방 화면과 같은 캔버스 (stageAspect "3:4" → 720×960) */
const SIZE = portraitSize(manifest);

export default function ShapeFitDemoPage() {
  const tValue = useValueText();
  const lang = useLocale() as Locale;
  const [scene, setScene] = useState<GameScene | null>(null);
  const [round, setRound] = useState(0);
  const [params, setParams] = useState<{ seed: number; count: number } | null>(null);
  const [difficulty, setDifficulty] = useState<string>(manifest.defaultDifficulty);
  const [result, setResult] = useState<RankEntry | null>(null);
  const [left, setLeft] = useState<number>(manifest.durationSec);
  const [setup, setSetup] = useState<{
    loop: LocalBoardLoop;
    ctx: GameSceneContext;
    lang: Locale;
  } | null>(null);

  // 씬 모듈은 Phaser를 포함하므로 브라우저에서만 불러온다
  useEffect(() => {
    void scenes["shape-fit"]().then((m) => setScene(m.scene));
    const q = new URLSearchParams(window.location.search);
    const seed = Number(q.get("seed"));
    const n = Number(q.get("players"));
    const d = q.get("difficulty");
    if (d !== null && manifest.difficulties.includes(d as never)) setDifficulty(d);
    setParams({
      seed: q.has("seed") && Number.isInteger(seed) ? seed : BASE_SEED,
      count: Number.isInteger(n) && n >= 2 && n <= manifest.players.max ? n : 1,
    });
  }, []);

  useEffect(() => {
    if (params === null) return;
    const seed = params.seed + round;
    const players = Array.from({ length: params.count }, (_, i) => ({
      id: i === 0 ? ME : `b${i}`,
      index: i,
      nickname: i === 0 ? "나" : `봇${i}`,
    }));
    // 판형은 캔버스 안을 누른다(pointer). 키보드 입력은 쓰지 않지만 ctx 모양을 맞춘다
    const keyboard = createKeyboardInput(manifest.input.actions);
    const loop = createLocalBoardLoop({
      manifest,
      rules,
      difficulty,
      seed,
      me: ME,
      playerCount: params.count,
      others: players.slice(1).map((p) => p.id),
      onEnd: (ranking) => setResult(ranking.find((r) => r.playerId === ME) ?? null),
    });
    loop.start();
    // 씬 이벤트(보관함 방향 등)를 E2E가 상태로 읽는다
    const events = new Map<string, unknown>();
    const ctx: GameSceneContext = {
      me: ME,
      players,
      difficulty,
      seed,
      startedAt: performance.now(),
      input: { read: () => keyboard.read() },
      net: loop.net,
      events: { emit: (type, payload) => events.set(type, payload) },
      t: gameT(manifest.id, lang),
    };
    window.__hocade = {
      ...window.__hocade,
      shapeFit: () => ({ ...loop.peek(), seed, tray: events.get("tray") }),
    };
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
  }, [round, difficulty, lang, params]);

  return (
    <>
      <h1 className="mb-2 text-xl font-bold">도형 맞추기 혼자 플레이</h1>
      <div className="mb-3 flex items-center gap-3 text-sm">
        <span data-testid="time-left">남은 시간 {left}초</span>
        {manifest.difficulties.map((d) => (
          <button
            key={d}
            type="button"
            data-testid={`difficulty-${d}`}
            className={`rounded px-3 py-1 ${difficulty === d ? "bg-slate-900 text-white" : "bg-slate-200 text-slate-900"}`}
            onClick={() => setDifficulty(d)}
          >
            {d === "normal" ? "보통" : d === "hard" ? "어려움" : "매우 어려움"}
          </button>
        ))}
      </div>
      <div className="relative mx-auto aspect-[3/4] w-[min(100%,52.5vh)]">
        {scene && setup && (
          <GameCanvas
            // key는 setup에서 뽑는다. state가 먼저 바뀌면 캔버스가 예전 ctx로 리마운트된다 (M3-13)
            key={`${setup.ctx.seed}-${setup.ctx.difficulty}-${setup.lang}-${setup.ctx.players.length}`}
            width={SIZE.w}
            height={SIZE.h}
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
            <p data-testid="result-value">{formatEntry(manifest.id, result, tValue, lang, true)}</p>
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

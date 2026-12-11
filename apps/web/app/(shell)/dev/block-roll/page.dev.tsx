"use client";

import { games, scenes } from "@hocade/games";
import { createRng, type GameScene, type GameSceneContext, type RankEntry } from "@hocade/shared";
import { useLocale } from "next-intl";
import { useEffect, useState } from "react";
import { GameCanvas } from "../../../../components/GameCanvas";
import { createKeyboardInput } from "../../../../lib/input/keyboard";
import { gameT } from "../../../../lib/lobby";
import { createLocalBoardLoop, type LocalBoardLoop } from "../../../../lib/localBoardLoop";
import type { Locale } from "../../../../lib/i18n/locale";
import { useValueText } from "../../../../lib/i18n/useValueText";
import { formatEntry } from "../../../../lib/resultText";

// 블록 굴리기 데모: 서버 없이 혼자 플레이 (SPEC M5-68). 판형(문제 풀이형): 굴리기 한 번이 수 하나.
// 도착하면 로컬 루프도 서버처럼 5초 뒤 채점한다 (allDoneEndSec, SPEC M5-69)
const { manifest, rules } = games["block-roll"];
const ME = "p0";
/** E2E가 같은 시드로 판을 계산할 수 있게 고정한다 (라운드마다 +1). ?seed=·?difficulty=로 바꿔 열 수 있다 (시안 확인용) */
const BASE_SEED = 1000;

export default function BlockRollDemoPage() {
  const tValue = useValueText();
  const lang = useLocale() as Locale;
  const [scene, setScene] = useState<GameScene | null>(null);
  const [round, setRound] = useState(0);
  const [baseSeed, setBaseSeed] = useState<number | null>(null);
  const [difficulty, setDifficulty] = useState<string>(manifest.defaultDifficulty);
  const [result, setResult] = useState<RankEntry | null>(null);
  const [left, setLeft] = useState<number>(manifest.durationSec);
  const [setup, setSetup] = useState<{
    loop: LocalBoardLoop;
    ctx: GameSceneContext;
    lang: Locale;
    /** 이 판의 최단 수 (시안 확인용 표시) */
    minMoves: number;
  } | null>(null);

  // 씬 모듈은 Phaser를 포함하므로 브라우저에서만 불러온다
  useEffect(() => {
    void scenes["block-roll"]().then((m) => setScene(m.scene));
    const q = new URLSearchParams(window.location.search);
    const seed = Number(q.get("seed"));
    const d = q.get("difficulty");
    if (d !== null && manifest.difficulties.includes(d as never)) setDifficulty(d);
    setBaseSeed(q.has("seed") && Number.isInteger(seed) ? seed : BASE_SEED);
  }, []);

  useEffect(() => {
    if (baseSeed === null) return;
    const seed = baseSeed + round;
    // 방향키는 누를 때 한 번(direction). 화면 방향키는 씬이 그린다
    const keyboard = createKeyboardInput(manifest.input.actions);
    const loop = createLocalBoardLoop({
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
    window.__hocade = { ...window.__hocade, blockRoll: loop.peek };
    const minMoves = rules.board(createRng(seed), rules.config(difficulty)).minMoves;
    setSetup({ loop, ctx, lang, minMoves });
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
  }, [round, difficulty, lang, baseSeed]);

  return (
    <>
      <h1 className="mb-2 text-xl font-bold">블록 굴리기 혼자 플레이</h1>
      <div className="mb-3 flex items-center gap-3 text-sm">
        <span data-testid="time-left">남은 시간 {left}초</span>
        {setup && (
          <span data-testid="board-info" className="text-slate-500">
            시드 {setup.ctx.seed} · 최단 {setup.minMoves}수
          </span>
        )}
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
      <div className="relative mx-auto aspect-[9/16] h-[70vh]">
        {scene && setup && (
          <GameCanvas
            // key는 setup에서 뽑는다. state가 먼저 바뀌면 캔버스가 예전 ctx로 리마운트된다 (M3-13)
            key={`${setup.ctx.seed}-${setup.ctx.difficulty}-${setup.lang}`}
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

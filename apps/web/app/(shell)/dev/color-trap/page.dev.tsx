"use client";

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

// 글자 말고 색깔 데모 (M5-60): 서버 없이 혼자 플레이. 정오는 씬이 O·X로 바로 보여 주고 점수는 보여 주지 않는다 (M10-6).
const { manifest, rules } = games["color-trap"];
const ME = "p0";
/** E2E가 같은 시드로 정답을 계산할 수 있게 고정한다 (라운드마다 +1) */
const BASE_SEED = 1000;

export default function ColorTrapDemoPage() {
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
    void scenes["color-trap"]().then((m) => setScene(m.scene));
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
    window.__hocade = { ...window.__hocade, colorTrap: loop.peek };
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
      <h1 className="mb-2 text-xl font-bold">{"color-trap"} 혼자 플레이</h1>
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
            {d === "normal" ? "보통" : "어려움"}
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
            <p data-testid="result-value">
              {formatValue(manifest.id, result.value, result.record, tValue, lang)}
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

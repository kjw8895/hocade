"use client";

import { games, scenes } from "@hocade/games";
import type { GameScene, GameSceneContext, RankEntry } from "@hocade/shared";
import { useLocale } from "next-intl";
import { useEffect, useState } from "react";
import { GameCanvas } from "../../../../components/GameCanvas";
import { createKeyboardInput } from "../../../../lib/input/keyboard";
import { gameT } from "../../../../lib/lobby";
import { playSound } from "../../../../lib/sound";
import { createLocalBoardLoop, type LocalBoardLoop } from "../../../../lib/localBoardLoop";
import type { Locale } from "../../../../lib/i18n/locale";
import { useValueText } from "../../../../lib/i18n/useValueText";
import { formatValue } from "../../../../lib/resultText";

// M5-14 데모: 서버 없이 혼자 순서대로 콕. 난이도가 하나라 난이도 버튼은 없다.
const { manifest, rules } = games["number-order"];
const ME = "p0";
/** E2E가 같은 시드로 판을 계산할 수 있게 고정한다 (라운드마다 +1) */
const BASE_SEED = 1000;

export default function NumberOrderDemoPage() {
  const tValue = useValueText();
  const lang = useLocale() as Locale;
  const [scene, setScene] = useState<GameScene | null>(null);
  const [round, setRound] = useState(0);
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
    void scenes["number-order"]().then((m) => setScene(m.scene));
  }, []);

  useEffect(() => {
    const seed = BASE_SEED + round;
    // 판형은 캔버스 안을 누른다(pointer). 키보드 입력은 쓰지 않지만 ctx 모양을 맞춘다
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
      sound: { play: playSound },
      t: gameT(manifest.id, lang),
    };
    window.__hocade = { ...window.__hocade, numberOrder: loop.peek };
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
      <h1 className="mb-2 text-xl font-bold">순서대로 콕 혼자 플레이</h1>
      <p className="mb-2 text-sm text-slate-600">
        위에 보이는 다음 숫자가 적힌 타일을 누르세요. 누른 타일은 다음 20개 수 중 아직 안 나온 수로
        무작위로 바뀝니다. 틀리면 타일이 빨갛게 흔들리고, 다음 숫자는 그대로입니다.
      </p>
      <div className="mb-3 flex items-center gap-3 text-sm">
        <span data-testid="time-left">남은 시간 {left}초</span>
        {/* 난이도가 하나뿐이면 고를 것이 없다 (SPEC Q3) */}
        {manifest.difficulties.length > 1 &&
          manifest.difficulties.map((d) => (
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

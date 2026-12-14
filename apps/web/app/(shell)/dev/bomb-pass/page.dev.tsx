"use client";

import { games, scenes } from "@hocade/games";
import type { GameScene, GameSceneContext, RankEntry } from "@hocade/shared";
import { useLocale } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { GameCanvas } from "../../../../components/GameCanvas";
import { TouchControls } from "../../../../components/TouchControls";
import { createGameInput } from "../../../../lib/input/game";
import { gameT } from "../../../../lib/lobby";
import { createTouchState } from "../../../../lib/input/touch";
import { createLocalLaneLoop, type LocalLaneLoop } from "../../../../lib/localLaneLoop";
import type { Locale } from "../../../../lib/i18n/locale";
import { useValueText } from "../../../../lib/i18n/useValueText";
import { formatEntry } from "../../../../lib/resultText";

// 폭탄 돌리기 시제품 데모 (SPEC M5-104): 서버 없이 혼자 플레이. 넘김은 방 경기와 laneNet 지연 시뮬레이션 테스트로 확인한다.
// 로컬 루프는 allDoneEndSec를 모르므로, 결과창을 그 초만큼 늦게 띄워 서버처럼 폭발 연출을 보여 준다 (SPEC M5-106)
const { manifest, rules } = games["bomb-pass"];
const ME = "p0";

export default function BombPassDemoPage() {
  const tValue = useValueText();
  const lang = useLocale() as Locale;
  const [scene, setScene] = useState<GameScene | null>(null);
  const [round, setRound] = useState(0);
  const [result, setResult] = useState<RankEntry | null>(null);
  const touch = useRef(createTouchState()).current;
  const [setup, setSetup] = useState<{
    loop: LocalLaneLoop;
    ctx: GameSceneContext;
    lang: Locale;
  } | null>(null);

  // 씬 모듈은 Phaser를 포함하므로 브라우저에서만 불러온다
  useEffect(() => {
    void scenes["bomb-pass"]().then((m) => setScene(m.scene));
  }, []);

  useEffect(() => {
    const input = createGameInput(manifest.input.actions, touch);
    let showResult: ReturnType<typeof setTimeout> | undefined;
    const loop = createLocalLaneLoop({
      manifest,
      rules,
      me: { id: ME, index: 0 },
      seed: round + 1,
      onEnd: (ranking) => {
        showResult = setTimeout(
          () => setResult(ranking.find((r) => r.playerId === ME) ?? null),
          (manifest.allDoneEndSec ?? 0) * 1000,
        );
      },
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
    window.__hocade = { ...window.__hocade, bombPass: loop.peek };
    setSetup({ loop, ctx, lang });
    setResult(null);
    loop.start();
    return () => {
      loop.stop();
      input.dispose();
      clearTimeout(showResult);
    };
  }, [round, touch, lang]);

  return (
    <>
      <h1 className="mb-2 text-xl font-bold">폭탄 돌리기 시제품 혼자 플레이</h1>
      <div className="relative mx-auto aspect-[9/16] h-[70vh]">
        {scene && setup && (
          <GameCanvas
            // key는 round가 아니라 setup에서 뽑는다 (M3-13)
            key={`${setup.ctx.seed}-${setup.lang}`}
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
      <TouchControls actions={manifest.input.actions} stage={manifest.stage} state={touch} />
    </>
  );
}

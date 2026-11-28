"use client";

import { games, scenes } from "@hocade/games";
import type { GameScene, GameSceneContext, RankEntry } from "@hocade/shared";
import { useLocale } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { GameCanvas } from "../../../../components/GameCanvas";
import { TouchControls } from "../../../../components/TouchControls";
import { createGameInput } from "../../../../lib/input/game";
import { createTouchState } from "../../../../lib/input/touch";
import { createLocalLoop, type LocalLoop } from "../../../../lib/localLoop";
import type { Locale } from "../../../../lib/i18n/locale";
import { gameT } from "../../../../lib/lobby";

// M1-9 데모: 서버 없이 혼자 여의봉 게임 (허수아비 3개 상대)
const { manifest, rules } = games["poke-out"];
const ME = "p0";
/** 경기가 끝난 뒤 결과를 띄우기까지 (낙사 연출 시간) */
const RESULT_DELAY_MS = 900;

export default function PokeOutDemoPage() {
  const lang = useLocale() as Locale;
  const [scene, setScene] = useState<GameScene | null>(null);
  const [round, setRound] = useState(0);
  const [result, setResult] = useState<RankEntry | null>(null);
  const touch = useRef(createTouchState()).current;
  const [setup, setSetup] = useState<{ loop: LocalLoop; ctx: GameSceneContext } | null>(null);

  // 씬 모듈은 Phaser를 포함하므로 브라우저에서만 불러온다
  useEffect(() => {
    void scenes["poke-out"]().then((m) => setScene(m.scene));
  }, []);

  useEffect(() => {
    let resultTimer: ReturnType<typeof setTimeout> | undefined;
    const input = createGameInput(manifest.input.actions, touch);
    const loop = createLocalLoop({
      manifest,
      rules,
      players: [{ id: ME, index: 0 }],
      me: ME,
      seed: round + 1,
      // 낙사 연출(약 0.6초)이 보이도록 결과는 조금 늦게 띄운다
      onEnd: (ranking) => {
        resultTimer = setTimeout(
          () => setResult(ranking.find((r) => r.playerId === ME) ?? null),
          RESULT_DELAY_MS,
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
        // 손가락이 주 입력인 기기 → 터치 버튼에 쿨타임 표시, 아니면 씬이 캐릭터 발밑에 그린다
        touch: window.matchMedia("(pointer: coarse)").matches,
        setCooldown: (action, remaining) => {
          touch.cooldown[action] = remaining;
        },
      },
      net: loop.net,
      events: { emit: () => {} },
      t: gameT(manifest.id, lang),
    };
    window.__hocade = { ...window.__hocade, pokeOut: loop.peek };
    // 라운드마다 루프를 새로 만든다
    setSetup({ loop, ctx });
    setResult(null);
    loop.start();
    return () => {
      clearTimeout(resultTimer);
      loop.stop();
      input.dispose();
    };
  }, [round, touch]);

  return (
    <>
      <h1 className="mb-2 text-xl font-bold">여의봉 게임 혼자 플레이</h1>
      <p className="mb-4 text-sm text-slate-600">
        방향키·WASD 이동, Space·J 여의봉. 허수아비를 무대 밖으로 밀어내 보세요.
      </p>
      <div className="relative">
        {scene && setup && (
          <GameCanvas
            // key는 round가 아니라 setup에서 뽑는다. state가 먼저 바뀌면 캔버스가
            // 아직 예전 ctx를 들고 리마운트돼, 화면 속 씬이 이미 멈춘 루프에 붙어 버린다 (M3-13)
            key={setup.ctx.seed}
            width={640}
            height={480}
            className="aspect-[4/3] w-full overflow-hidden rounded"
            scenes={() => [scene.create(setup.ctx)]}
          />
        )}
        {result && (
          <div
            data-testid="result"
            className="absolute inset-0 flex flex-col items-center justify-center gap-3 rounded bg-slate-900/70 text-white"
          >
            <p className="text-2xl font-bold">결과</p>
            <p>생존 {(result.value / 1000).toFixed(1)}초</p>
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

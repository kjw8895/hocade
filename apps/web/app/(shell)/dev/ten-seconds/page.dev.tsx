"use client";

import { games, scenes } from "@hocade/games";
import type { GameScene, GameSceneContext, RankEntry } from "@hocade/shared";
import { useLocale } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { GameCanvas } from "../../../../components/GameCanvas";
import { TouchControls } from "../../../../components/TouchControls";
import type { Locale } from "../../../../lib/i18n/locale";
import { useValueText } from "../../../../lib/i18n/useValueText";
import { formatEntry } from "../../../../lib/resultText";
import { createGameInput } from "../../../../lib/input/game";
import { gameT, touchLabels } from "../../../../lib/lobby";
import { createTouchState } from "../../../../lib/input/touch";
import { createLocalParallelLoop, type LocalParallelLoop } from "../../../../lib/localParallelLoop";
import { playBed, playSound } from "../../../../lib/sound";

// M5-11 데모: 서버 없이 혼자 10초세기. 스페이스(또는 A 버튼)로 한 번 멈춘다.
// 남은 시간은 M3-6에서 React가 맡을 몫이라, 여기서는 확인용으로만 띄운다.
// 실제 화면(GameStage)과 같게 숫자 없이 게이지만 줄인다 — 남은 초를 보면 경과 10초를 역산할 수 있다
// (manifest.hideTimerSeconds).
const { manifest, rules } = games["ten-seconds"];
const ME = "p0";
const SEED = 5000;

/** 씬이 events.emit으로 알린 일 (E2E가 캔버스 글자 대신 이걸 본다) */
interface SceneEvents {
  stopped: number | null;
  /** 멈춘 숫자가 10초를 넘어 빨갛게 보이는지 (M5-73). 멈추기 전에는 null */
  stoppedOver: boolean | null;
  hidden: boolean;
  /** 씬이 낸 소리 (M10-20: 멈춤 "stop") */
  sounds: string[];
  /** 배경 소리 (M10-21: 두근두근). 깐 이름과 길이(초), 멈춘 횟수 */
  bed: { name: string; seconds: number } | null;
  bedStopped: number;
}

export default function TenSecondsDemoPage() {
  const tValue = useValueText();
  const lang = useLocale() as Locale;
  const [scene, setScene] = useState<GameScene | null>(null);
  const [round, setRound] = useState(0);
  const [difficulty, setDifficulty] = useState<string>(manifest.defaultDifficulty);
  const [result, setResult] = useState<RankEntry | null>(null);
  const [leftMs, setLeftMs] = useState<number>(manifest.durationSec * 1000);
  const touch = useRef(createTouchState()).current;
  const [setup, setSetup] = useState<{
    loop: LocalParallelLoop;
    ctx: GameSceneContext;
    lang: Locale;
  } | null>(null);

  // 씬 모듈은 Phaser를 포함하므로 브라우저에서만 불러온다
  useEffect(() => {
    void scenes["ten-seconds"]().then((m) => setScene(m.scene));
  }, []);

  useEffect(() => {
    const seed = SEED + round;
    const input = createGameInput(manifest.input.actions, touch);
    const loop = createLocalParallelLoop({
      manifest,
      rules,
      difficulty,
      seed,
      me: ME,
      onEnd: (ranking) => setResult(ranking.find((r) => r.playerId === ME) ?? null),
    });
    const events: SceneEvents = {
      stopped: null,
      stoppedOver: null,
      hidden: false,
      sounds: [],
      bed: null,
      bedStopped: 0,
    };
    // 로컬 루프는 start()한 순간이 플레이 시작이다. 씬은 같은 순간부터 잰다
    loop.start();
    const ctx: GameSceneContext = {
      me: ME,
      players: [{ id: ME, index: 0, nickname: "나" }],
      difficulty,
      seed,
      startedAt: performance.now(),
      input: { read: () => input.read() },
      hud: {
        touch: window.matchMedia("(pointer: coarse)").matches,
        setCooldown: () => {},
      },
      net: loop.net,
      events: {
        emit: (type, payload) => {
          if (type === "stopped") {
            const { record, over } = payload as { record: number; over: boolean };
            events.stopped = record;
            events.stoppedOver = over;
          }
          if (type === "hidden") events.hidden = true;
        },
      },
      sound: {
        play: (name) => {
          events.sounds.push(name);
          playSound(name);
        },
        bed: (name, seconds) => {
          events.bed = { name, seconds };
          const stop = playBed(name, seconds);
          return () => {
            events.bedStopped += 1;
            stop();
          };
        },
      },
      t: gameT(manifest.id, lang),
    };
    window.__hocade = { ...window.__hocade, tenSeconds: () => ({ ...loop.peek(), ...events }) };
    setSetup({ loop, ctx, lang });
    setResult(null);
    setLeftMs(manifest.durationSec * 1000);

    const tick = setInterval(() => {
      const endsAt = loop.peek().endsAt;
      if (endsAt !== null) setLeftMs(Math.max(0, endsAt - Date.now()));
    }, 200);

    return () => {
      clearInterval(tick);
      loop.stop();
      input.dispose();
    };
  }, [round, difficulty, touch, lang]);

  return (
    <>
      <h1 className="mb-2 text-xl font-bold">10초세기 혼자 플레이</h1>
      <p className="mb-2 text-sm text-slate-600">
        스톱워치가 10.00초가 되는 순간 스페이스(터치는 A 버튼)를 누르세요. 기회는 한 번입니다.
        어려움은 3초부터 숫자가 가려지고, 10초를 넘기면 탈락입니다.
      </p>
      <div className="mb-3 flex items-center gap-3 text-sm">
        <span
          className="h-3 w-40 overflow-hidden rounded-full bg-slate-200"
          data-testid="time-left"
        >
          <span
            className="block h-full bg-slate-900"
            style={{ width: `${(leftMs / (manifest.durationSec * 1000)) * 100}%` }}
          />
        </span>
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
            // key는 setup에서 뽑는다 (left-right 데모와 같은 이유, M3-13)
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
      <TouchControls
        actions={manifest.input.actions}
        stage={manifest.stage}
        state={touch}
        labels={touchLabels(manifest.id, lang)}
      />
    </>
  );
}

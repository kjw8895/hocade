"use client";

import { games, scenes } from "@hocade/games";
import type { GameScene, GameSceneContext, RankEntry } from "@hocade/shared";
import { useLocale } from "next-intl";
import { useEffect, useState } from "react";
import { GameCanvas } from "../../../../components/GameCanvas";
import { createKeyboardInput } from "../../../../lib/input/keyboard";
import type { Locale } from "../../../../lib/i18n/locale";
import { gameT } from "../../../../lib/lobby";
import { playSound } from "../../../../lib/sound";
import { createLocalParallelLoop, type LocalParallelLoop } from "../../../../lib/localParallelLoop";

// M5-2 데모: 서버 없이 혼자 큐브세기. 답을 내면 정답 여부를 바로 보여 주고, 점수는 경기 중에 보여 주지 않는다 (구구단과 같다, M10-6).
// 남은 시간은 M3-6에서 React가 맡을 몫이라, 여기서는 확인용으로만 띄운다.
const { manifest, rules } = games["cube-count"];
const ME = "p0";
/** E2E가 같은 시드로 정답을 계산할 수 있게 고정한다 (라운드마다 +1) */
const BASE_SEED = 2000;

export default function CubeCountDemoPage() {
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
    void scenes["cube-count"]().then((m) => setScene(m.scene));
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
    // 씬이 보여 준 정답 여부 (M10-6). E2E가 채점 결과와 맞는지 본다
    const feedback: boolean[] = [];
    const ctx: GameSceneContext = {
      me: ME,
      players: [{ id: ME, index: 0, nickname: "나" }],
      difficulty,
      seed,
      input: { read: () => keyboard.read() },
      net: loop.net,
      events: {
        emit: (type, payload) => {
          if (type === "feedback") feedback.push((payload as { correct: boolean }).correct);
        },
      },
      sound: { play: playSound },
      t: gameT(manifest.id, lang),
    };
    window.__hocade = { ...window.__hocade, cubeCount: loop.peek, feedback: () => feedback };
    setSetup({ loop, ctx, lang });
    setResult(null);
    setLeft(manifest.durationSec);
    loop.start();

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
      <h1 className="mb-2 text-xl font-bold">큐브세기 혼자 플레이</h1>
      <p className="mb-2 text-sm text-slate-600">
        돌아가는 큐브가 모두 몇 개인지 숫자 키로 입력하고 Enter로 제출하세요. 화면 숫자패드도
        씁니다. 답을 내면 정답 여부가 바로 뜨고, 점수는 경기 중에 보여 주지 않습니다.
      </p>
      <div className="mb-3 flex items-center gap-3 text-sm">
        <span data-testid="time-left">남은 시간 {left}초</span>
        {manifest.difficulties.map((d) => (
          <button
            key={d}
            type="button"
            data-testid={`difficulty-${d}`}
            className={`rounded px-3 py-1 ${
              difficulty === d ? "bg-slate-900 text-white" : "bg-slate-200 text-slate-900"
            }`}
            onClick={() => setDifficulty(d)}
          >
            {d === "normal" ? "보통" : "어려움"}
          </button>
        ))}
      </div>
      {/* 세로 캔버스를 화면 높이에 맞춘다: 데스크톱에서 숫자패드가 아래로 잘리지 않게 */}
      <div className="relative mx-auto aspect-[9/16] h-[70vh]">
        {scene && setup && (
          <GameCanvas
            // key는 round·difficulty가 아니라 setup에서 뽑는다. state가 먼저 바뀌면 캔버스가
            // 아직 예전 ctx를 들고 리마운트돼, 화면 속 씬이 이미 멈춘 루프에 붙어 버린다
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
            <p data-testid="result-score">{result.value}점</p>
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

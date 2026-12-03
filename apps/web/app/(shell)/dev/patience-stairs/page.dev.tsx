"use client";

import { games, scenes } from "@hocade/games";
import { createRng } from "@hocade/shared";
import type {
  GameScene,
  GameSceneContext,
  LaneRules,
  RankEntry,
  StandardInput,
} from "@hocade/shared";
import { useLocale } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { DevTouchLog, type DevLogHandle } from "../../../../components/DevTouchLog";
import { GameCanvas } from "../../../../components/GameCanvas";
import { TouchControls } from "../../../../components/TouchControls";
import { createGameInput } from "../../../../lib/input/game";
import { gameT, touchLabels } from "../../../../lib/lobby";
import { createTouchState } from "../../../../lib/input/touch";
import { createLocalLaneLoop, type LocalLaneLoop } from "../../../../lib/localLaneLoop";
import type { Locale } from "../../../../lib/i18n/locale";
import { useValueText } from "../../../../lib/i18n/useValueText";
import { formatEntry } from "../../../../lib/resultText";

// patience-stairs 데모: 서버 없이 혼자 플레이 (pnpm new:game으로 만든 뼈대)
const { manifest, rules } = games["patience-stairs"];
const ME = "p0";

/** 진단 기록(M5-53)에 적을 몸 상태 */
interface DiagBody {
  on: number | null;
  vy: number;
  coyote: number;
  t: number;
}
const placeOf = (b: DiagBody) =>
  b.on === -1 ? "바닥" : b.on !== null ? `발판 ${b.on}` : `공중(유예 ${Math.round(b.coyote)}ms)`;

/** 이 시드에 돌·기둥이 몇 개씩인지 (어느 시드에 기둥이 있는지 보고 고르려고) */
function obstacleMix(seed: number) {
  const { obstacles } = rules.world(createRng(seed), rules.config(manifest.defaultDifficulty));
  const riser = obstacles.filter((o) => o.kind === "riser").length;
  return { riser, roller: obstacles.length - riser };
}

export default function PatienceStairsDemoPage() {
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
  const log = useRef<DevLogHandle | null>(null);
  const [diag, setDiag] = useState(false);

  // 진단 기록은 ?diag=1일 때만 (SPEC M5-53). 평소 데모·E2E 화면은 그대로 둔다
  useEffect(() => {
    setDiag(new URLSearchParams(window.location.search).has("diag"));
  }, []);

  // 씬 모듈은 Phaser를 포함하므로 브라우저에서만 불러온다
  useEffect(() => {
    void scenes["patience-stairs"]().then((m) => setScene(m.scene));
  }, []);

  useEffect(() => {
    const input = createGameInput(manifest.input.actions, touch);
    // 진단: A가 들어온 걸음마다(누름의 첫 걸음만) 그때 몸이 어디였고 실제로 뛰었는지 적는다. 기록이 꺼져 있으면 아무것도 안 한다
    const base = rules as unknown as LaneRules;
    let lastStepA = false;
    const diagRules: LaneRules = {
      ...base,
      step(world, body, stepInput, dtMs) {
        const out = base.step(world, body, stepInput, dtMs);
        const a = (stepInput as StandardInput | undefined)?.action1 === true;
        if (a && !lastStepA && log.current) {
          const b = body as DiagBody;
          const o = out as DiagBody;
          const jumped = o.vy > 0 && b.vy <= 0;
          log.current.write(`  [걸음 ${o.t}] A 들어옴: ${placeOf(b)} → ${jumped ? "뜀" : "안 뜀"}`);
        }
        lastStepA = a;
        return out;
      },
    };
    let lastReadA = false;
    const loop = createLocalLaneLoop({
      manifest,
      rules: diagRules,
      me: { id: ME, index: 0 },
      seed: round + 1,
      onEnd: (ranking) => setResult(ranking.find((r) => r.playerId === ME) ?? null),
    });
    const ctx: GameSceneContext = {
      me: ME,
      players: [{ id: ME, index: 0, nickname: "나" }],
      difficulty: manifest.defaultDifficulty,
      seed: round + 1,
      input: {
        read: () => {
          const v = input.read();
          const a = v.action1 === true;
          if (a !== lastReadA) log.current?.write(`  [프레임 읽기] action1=${a}`);
          lastReadA = a;
          return v;
        },
      },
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
    window.__hocade = { ...window.__hocade, patienceStairs: loop.peek };
    setSetup({ loop, ctx, lang });
    setResult(null);
    loop.start();
    return () => {
      loop.stop();
      input.dispose();
    };
  }, [round, touch, lang]);

  return (
    <>
      <div className="mb-2 flex items-center gap-3">
        <h1 className="text-xl font-bold">인내의 계단 혼자 플레이</h1>
        {/* 시드마다 발판·장애물 배치가 다르다. 기둥은 계단이 꺾이지 않는 발판에만 서므로 시드를 넘겨 가며 본다 */}
        <span className="text-sm" data-testid="dev-seed">
          시드 {round + 1} · 돌 {obstacleMix(round + 1).roller} 기둥 {obstacleMix(round + 1).riser}
        </span>
        {[-1, 1].map((d) => (
          <button
            key={d}
            type="button"
            data-testid={d < 0 ? "seed-prev" : "seed-next"}
            className="rounded bg-slate-700 px-2 py-1 text-sm font-bold text-white"
            onClick={() => setRound((r) => Math.max(0, r + d))}
          >
            {d < 0 ? "◀ 이전 시드" : "다음 시드 ▶"}
          </button>
        ))}
      </div>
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
      <TouchControls
        actions={manifest.input.actions}
        stage={manifest.stage}
        state={touch}
        labels={touchLabels(manifest.id, lang)}
      />
      {diag && <DevTouchLog handle={log} floating />}
    </>
  );
}

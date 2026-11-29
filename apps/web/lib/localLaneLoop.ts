// 혼자 플레이용 사람마다 진행 루프 (M5-30). 브라우저 안에서 서버(laneRound) 역할을 한다:
// 틱마다 최신 입력으로 내 몸을 한 걸음 진행하고 LaneSnapshot을 보낸다 (타이머가 늦게 불렸으면 시계만큼 따라잡는다 — laneNet과 같은 규칙). 씬은 GameSceneContext.net으로만 만나므로
// 멀티(laneNet)와 씬 코드가 같다. 끝나거나(finished) 제한시간이 되면 순위를 알린다
import type {
  GameManifest,
  GameSceneContext,
  LaneRules,
  LaneSnapshot,
  PlayerSlot,
  RankEntry,
} from "@hocade/shared";
import { DEFAULT_TICK_RATE, LANE_MAX_BEHIND_TICKS, createRng } from "@hocade/shared";
import { latchButtons } from "./netcode";

export interface LocalLaneLoop {
  net: GameSceneContext["net"];
  start(): void;
  stop(): void;
  /** 디버그·테스트용: 내 몸 (decode 결과)과 걸음 수 */
  peek(): { body: unknown; steps: number; finishedStep?: number };
}

export interface LocalLaneLoopOptions {
  manifest: GameManifest;
  rules: LaneRules;
  me: PlayerSlot;
  seed: number;
  difficulty?: string;
  onEnd(ranking: RankEntry[]): void;
}

export function createLocalLaneLoop(opts: LocalLaneLoopOptions): LocalLaneLoop {
  const { manifest, rules, me } = opts;
  const cfg = rules.config(opts.difficulty ?? manifest.defaultDifficulty);
  const world = rules.world(createRng(opts.seed), cfg);
  const tickRate = manifest.tickRate ?? DEFAULT_TICK_RATE;
  const dtMs = 1000 / tickRate;
  const maxSteps = manifest.durationSec * tickRate;
  let body = rules.start(world, me, cfg);
  let steps = 0;
  let finishedStep: number | undefined;
  let current: unknown = {};
  const pressed = new Set<string>();
  let timer: ReturnType<typeof setInterval> | undefined;
  /** 시계로 본 걸음 0의 시각 (start에서 정한다) */
  let clockStart = 0;
  const listeners = new Set<(s: unknown) => void>();

  const snapshot = (): LaneSnapshot => ({
    bodies: { [me.id]: rules.encode(body) },
    ...(finishedStep === undefined ? {} : { done: { [me.id]: finishedStep } }),
  });

  const stop = () => {
    if (timer !== undefined) clearInterval(timer);
    timer = undefined;
  };

  const tick = () => {
    // 이번 틱에 진행할 걸음 수: 시계보다 뒤처진 만큼 (최소 1, 최대 LANE_MAX_BEHIND_TICKS, laneNet과 같다)
    const due = Math.floor((performance.now() - clockStart) / dtMs);
    const n = Math.min(LANE_MAX_BEHIND_TICKS, Math.max(1, due - steps));
    for (let k = 0; k < n && finishedStep === undefined && steps < maxSteps; k++) {
      // 누른 순간(latch)은 첫 걸음에만, 밀린 걸음은 지금 누르고 있는 그대로
      const input = k === 0 ? latchButtons(current, pressed) : current;
      body = rules.step(world, body, input, dtMs);
      steps += 1;
      if (rules.finished(world, body)) finishedStep = steps;
    }
    pressed.clear();
    const snap = snapshot();
    for (const cb of listeners) cb(snap);
    if (finishedStep === undefined && steps < maxSteps) return;
    stop();
    opts.onEnd(
      rules.ranking(
        [{ playerId: me.id, body, ...(finishedStep === undefined ? {} : { finishedStep }) }],
        cfg,
      ),
    );
  };

  return {
    net: {
      send(input) {
        current = input ?? {};
        if (input && typeof input === "object") {
          for (const [k, v] of Object.entries(input)) if (v === true) pressed.add(k);
        }
      },
      onSnapshot(cb) {
        listeners.add(cb);
        cb(snapshot());
        return () => listeners.delete(cb);
      },
    },
    start() {
      if (timer === undefined && finishedStep === undefined && steps < maxSteps) {
        clockStart = performance.now() - steps * dtMs;
        timer = setInterval(tick, dtMs);
      }
    },
    stop,
    peek: () => ({ body, steps, ...(finishedStep === undefined ? {} : { finishedStep }) }),
  };
}

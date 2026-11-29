// 혼자 플레이용 사람마다 진행 루프 (M5-30). 브라우저 안에서 서버(laneRound) 역할을 한다:
// 틱마다 최신 입력으로 내 몸을 한 걸음 진행하고 LaneSnapshot을 보낸다. 씬은 GameSceneContext.net으로만 만나므로
// 멀티(laneNet)와 씬 코드가 같다. 끝나거나(finished) 제한시간이 되면 순위를 알린다
import type {
  GameManifest,
  GameSceneContext,
  LaneRules,
  LaneSnapshot,
  PlayerSlot,
  RankEntry,
} from "@hocade/shared";
import { DEFAULT_TICK_RATE, createRng } from "@hocade/shared";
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
    const input = latchButtons(current, pressed);
    pressed.clear();
    body = rules.step(world, body, input, dtMs);
    steps += 1;
    if (rules.finished(world, body)) finishedStep = steps;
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
        timer = setInterval(tick, dtMs);
      }
    },
    stop,
    peek: () => ({ body, steps, ...(finishedStep === undefined ? {} : { finishedStep }) }),
  };
}

// 혼자 플레이용 각자 진행형 루프 (M5-30). 브라우저 안에서 서버(laneRound) 역할을 한다:
// 걸음 시계(시작 시각 + n × stepMs)보다 뒤처진 만큼 최신 입력으로 내 몸을 진행하고 LaneSnapshot을 보낸다. 진행은 씬이 매 프레임
// 부르는 frame()에서 하고, 타이머(snapMs)는 프레임이 멈출 때를 위한 예비다 — laneNet과 같은 규칙 (SPEC M5-52, ADR-35).
// 씬은 GameSceneContext.net으로만 만나므로 멀티(laneNet)와 씬 코드가 같다. 끝나거나(finished) 제한시간이 되면 순위를 알린다.
// 공유 사건(emit·apply, SPEC M5-50)은 내 걸음이 낸 것을 바로 무대에 반영하고 스냅샷 events에 싣는다 (서버와 같다)
import type {
  GameManifest,
  GameSceneContext,
  LaneEvent,
  LaneFrame,
  LaneRules,
  LaneSnapshot,
  PlayerSlot,
  RankEntry,
} from "@hocade/shared";
import {
  applyLaneEvents,
  createRng,
  emitLaneEvent,
  laneArriveStep,
  laneTiming,
} from "@hocade/shared";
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
  /** 무대 = 시드 world + events */
  let world = rules.world(createRng(opts.seed), cfg, [me.id]);
  const events: LaneEvent[] = [];
  const timing = laneTiming(manifest);
  const { stepMs, snapMs, maxSteps, behindSteps } = timing;
  let body = rules.start(world, me, cfg);
  /** 직전 걸음의 몸 (그리기 보간용) */
  let prevBody = body;
  let steps = 0;
  let finishedStep: number | undefined;
  let current: unknown = {};
  const pressed = new Set<string>();
  let timer: ReturnType<typeof setInterval> | undefined;
  /** 걸음 시계: 걸음 0의 시각 (start에서 정한다) */
  let clockStart = 0;
  let running = false;
  const listeners = new Set<(s: unknown) => void>();

  const snapshot = (): LaneSnapshot => ({
    bodies: { [me.id]: rules.encode(body) },
    ...(finishedStep === undefined ? {} : { done: { [me.id]: finishedStep } }),
    ...(events.length === 0 ? {} : { events: events.slice() }),
  });

  const stop = () => {
    if (timer !== undefined) clearInterval(timer);
    timer = undefined;
    running = false;
  };

  /** 걸음 시계로 본 지금 (걸음 단위, 소수) */
  const stepClock = () => (performance.now() - clockStart) / stepMs;

  /** 걸음 시계보다 뒤처진 만큼 진행한다 (한 번에 behindSteps까지, laneNet과 같다) */
  const pump = () => {
    if (!running) return;
    const due = Math.min(maxSteps, Math.floor(stepClock()));
    const n = Math.min(behindSteps, due - steps);
    if (n <= 0) return;
    for (let k = 0; k < n && finishedStep === undefined; k++) {
      // 누른 순간(latch)은 첫 걸음에만, 밀린 걸음은 지금 누르고 있는 그대로
      const input = k === 0 ? latchButtons(current, pressed) : current;
      prevBody = body;
      body = rules.step(world, body, input, stepMs);
      steps += 1;
      const e = emitLaneEvent(rules, world, prevBody, body, laneArriveStep(steps, timing));
      if (e !== undefined) {
        world = applyLaneEvents(rules, world, [{ e }]);
        events.push({ e, at: { [me.id]: steps } });
      }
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
      frame(): LaneFrame {
        pump();
        // 걸음 steps−1 → steps 사이를 걸음 시계의 소수 부분으로 (한 걸음 늦게 그린다). 멈췄거나 따라잡는 중이면 지금 걸음
        const t = stepClock();
        const alpha = !running || Math.floor(t) > steps ? 1 : Math.max(0, Math.min(1, t - steps));
        return { me: { prev: rules.encode(prevBody), curr: rules.encode(body), alpha } };
      },
    },
    start() {
      if (!running && finishedStep === undefined && steps < maxSteps) {
        clockStart = performance.now() - steps * stepMs;
        running = true;
        timer = setInterval(pump, snapMs);
      }
    },
    stop,
    peek: () => ({ body, steps, ...(finishedStep === undefined ? {} : { finishedStep }) }),
  };
}

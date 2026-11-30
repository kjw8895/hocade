// 사람마다 진행 연결 (ARCHITECTURE §7, M5-30, ADR-31). 씬은 GameSceneContext.net만 본다 (realtimeNet·로컬 루프와 같은 모양).
//   씬 입력 → 첫 스냅샷을 받은 뒤부터 틱마다 입력 하나를 만들어(가만히 있어도, SPEC Q71) 번호(seq = 내 걸음)를 붙여 보내고,
//             내 몸에 바로 한 걸음 적용한다(예측). 타이머가 늦게 불려(느린 기기, 부하) 시계보다 뒤처졌으면 그 틱에
//             밀린 걸음을 한꺼번에 진행해 보낸다 (LANE_MAX_BEHIND_TICKS까지, INPUT_MAX_PER_MESSAGE개씩). 그러지 않으면
//             1초 넘게 뒤처져 서버가 입력 없음으로 채우고 늦게 온 진짜 입력을 버린다
//   서버 snap → 내 몸 = 서버 몸 + ack 이후 내 입력을 다시 적용. 서버도 같은 입력을 같은 순서로 한 걸음씩 쓰므로 결과가 같다 —
//              네트워크가 늦어도 내 캐릭터는 고쳐지지 않는다 (서버가 뒤처진 나를 입력 없음으로 채웠을 때만 바뀐다)
//              상대는 받은 스냅샷을 INTERP_TICKS틱 늦게 한 틱씩 따라간다 (realtimeNet과 같은 규칙)
// 씬이 받는 snapshot·confirmed·past는 모두 LaneSnapshot 모양 (encode한 몸들). snapshot의 내 몸만 예측이다
import {
  DEFAULT_TICK_RATE,
  INPUT_MAX_PER_MESSAGE,
  LANE_MAX_BEHIND_TICKS,
  createRng,
} from "@hocade/shared";
import type { GameManifest, GameSceneContext, LaneRules, LaneSnapshot } from "@hocade/shared";
import { latchButtons } from "./predict";
import { INTERP_TICKS, type SnapIn } from "./realtimeNet";

/** ack 안 된 입력을 이만큼만 들고 있는다 (서버가 오래 안 쓰면 오래된 것부터 버린다, 6초) */
const MAX_UNACKED = 120;
/** 과거 스냅샷을 몇 틱까지 들고 있는가 */
const PAST_KEEP = 40;
/** 과거 시점이 목표보다 이만큼 넘게 뒤처지면 따라잡지 않고 바로 목표로 간다 */
const PAST_JUMP = 10;

export interface LaneNetOptions {
  rules: LaneRules;
  manifest: GameManifest;
  me: string;
  /** 라운드 시드·난이도: 서버와 같은 무대를 만든다 */
  seed: number;
  difficulty: string;
  send(msg: { t: "input"; seq: number; i: unknown[] }): unknown;
  /** 틱 타이머를 건다 (기본 true). false면 테스트가 tick을 직접 부른다 */
  autoTick?: boolean;
  /** 밀린 걸음을 재는 시계 (ms, 기본 performance.now). 테스트가 바꿔 끼운다 */
  now?: () => number;
}

export interface LaneNet {
  net: GameSceneContext["net"];
  receive(snap: SnapIn): void;
  tick(): void;
  /** 마지막으로 씬에 넘긴 스냅샷 (E2E·디버그용) */
  lastSnapshot(): unknown;
  dispose(): void;
}

export function createLaneNet(opts: LaneNetOptions): LaneNet {
  const { rules, manifest, me, send } = opts;
  const tickRate = manifest.tickRate ?? DEFAULT_TICK_RATE;
  const dtMs = 1000 / tickRate;
  const maxSteps = manifest.durationSec * tickRate;
  const cfg = rules.config(opts.difficulty);
  const world = rules.world(createRng(opts.seed), cfg);
  const listeners = new Set<(s: unknown, confirmed?: unknown, past?: unknown) => void>();
  const now = opts.now ?? (() => performance.now());
  /** 시계로 본 걸음 0의 시각 (스냅샷마다 다시 재어 앞으로만 당긴다) */
  let clockStart: number | undefined;

  let current: unknown = {};
  const pressed = new Set<string>();
  /** 내가 만든 마지막 걸음 번호 */
  let seq = 0;
  /** 보냈지만 서버가 아직 쓰지 않은 입력 */
  let unacked: { seq: number; input: unknown }[] = [];
  /** 가장 최근 서버 스냅샷 */
  let base: { tick: number; raw: LaneSnapshot; ack: number } | null = null;
  /** 내 몸 예측 (서버 몸 + unacked) */
  let mine: unknown;
  const past = new Map<number, LaneSnapshot>();
  let pastTick: number | undefined;
  let last: unknown;
  let timer: ReturnType<typeof setInterval> | undefined;

  const done = () => mine !== undefined && rules.finished(world, mine);

  /** 서버 몸에서 ack 이후 내 입력을 다시 적용한다 */
  const repredict = () => {
    const raw = base?.raw.bodies[me];
    if (raw === undefined) {
      mine = undefined;
      return;
    }
    let body = rules.decode(raw);
    for (const e of unacked) {
      if (rules.finished(world, body)) break;
      body = rules.step(world, body, e.input, dtMs);
    }
    mine = body;
  };

  const pastSnap = (): LaneSnapshot | undefined => {
    if (pastTick === undefined || past.size === 0) return undefined;
    let best: number | undefined;
    let oldest = Infinity;
    for (const t of past.keys()) {
      if (t <= pastTick && (best === undefined || t > best)) best = t;
      if (t < oldest) oldest = t;
    }
    return past.get(best ?? oldest);
  };

  /** 과거 시점을 한 틱 나아간다 (realtimeNet advancePast와 같은 규칙) */
  const advancePast = () => {
    if (pastTick === undefined || !base) return;
    const target = base.tick - INTERP_TICKS;
    const behind = target - pastTick;
    if (behind > PAST_JUMP) pastTick = target;
    else pastTick += behind > 1 ? 2 : behind < -1 ? 0 : 1;
    pastTick = Math.min(pastTick, base.tick);
  };

  const emit = () => {
    if (!base) return;
    const snapshot: LaneSnapshot = { ...base.raw, bodies: { ...base.raw.bodies } };
    if (mine !== undefined) snapshot.bodies[me] = rules.encode(mine);
    last = snapshot;
    const p = pastSnap();
    for (const cb of listeners) cb(snapshot, base.raw, p);
  };

  const receive = (snap: SnapIn) => {
    if (base && snap.tick <= base.tick) return;
    const raw = snap.s as LaneSnapshot;
    const ack = snap.ack?.[me] ?? 0;
    unacked = unacked.filter((e) => e.seq > ack);
    // 시계는 앞으로만 당긴다: 스냅샷 틱만큼은 서버가 이미 흘렀다 (첫 스냅샷 처리가 늦었으면 그만큼 늦게 시작한 셈이라
    // 1초 넘게 뒤처진 채로 서버가 계속 입력 없음으로 채우고 진짜 입력을 버린다 — 부하 E2E에서 찾음, M5-34)
    const serverAt = now() - snap.tick * dtMs;
    clockStart = clockStart === undefined ? serverAt : Math.min(clockStart, serverAt);
    // 서버가 뒤처진 나를 채웠다 (탭이 멈췄던 등): 서버 걸음에서 이어 간다. 서버는 흐른 걸음 − LANE_MAX_BEHIND_TICKS까지만
    // 채우므로 흐른 걸음은 적어도 ack + 그만큼이다 → 시계도 거기까지 당긴다
    if (ack > seq) {
      seq = ack;
      clockStart = Math.min(clockStart, now() - (ack + LANE_MAX_BEHIND_TICKS) * dtMs);
    }
    base = { tick: snap.tick, raw, ack };
    past.set(snap.tick, raw);
    for (const t of past.keys()) if (t < snap.tick - PAST_KEEP) past.delete(t);
    pastTick ??= Math.max(0, snap.tick - INTERP_TICKS);
    repredict();
    emit();
  };

  /** 이번 틱에 진행할 걸음 수: 시계보다 뒤처진 만큼 (최소 1, 최대 LANE_MAX_BEHIND_TICKS) */
  const stepsDue = () => {
    const due = Math.floor((now() - (clockStart ?? now())) / dtMs);
    return Math.min(LANE_MAX_BEHIND_TICKS, Math.max(1, due - seq));
  };

  const tick = () => {
    if (!base) return; // 첫 스냅샷(플레이 시작)을 받은 뒤부터 걷는다
    advancePast();
    const n = stepsDue();
    const batch: unknown[] = [];
    let first = seq + 1;
    const flush = () => {
      if (batch.length > 0) send({ t: "input", seq: first, i: batch.splice(0) });
      first = seq + 1;
    };
    for (let k = 0; k < n && mine !== undefined && !done() && seq < maxSteps; k++) {
      // 누른 순간(latch)은 첫 걸음에만, 밀린 걸음은 지금 누르고 있는 그대로
      const input = k === 0 ? latchButtons(current, pressed) : current;
      seq += 1;
      unacked.push({ seq, input });
      batch.push(input);
      mine = rules.step(world, mine, input, dtMs);
      if (batch.length === INPUT_MAX_PER_MESSAGE) flush();
    }
    flush();
    pressed.clear();
    if (unacked.length > MAX_UNACKED) unacked = unacked.slice(-MAX_UNACKED);
    emit();
  };

  if (opts.autoTick !== false) timer = setInterval(tick, dtMs);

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
        if (last !== undefined) cb(last, base?.raw, pastSnap());
        return () => listeners.delete(cb);
      },
    },
    receive,
    tick,
    lastSnapshot: () => last,
    dispose() {
      if (timer !== undefined) clearInterval(timer);
      timer = undefined;
      listeners.clear();
      unacked = [];
      base = null;
      past.clear();
      pastTick = undefined;
      clockStart = undefined;
    },
  };
}

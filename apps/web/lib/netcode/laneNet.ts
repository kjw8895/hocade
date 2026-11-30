// 사람마다 진행 연결 (ARCHITECTURE §7.1, M5-30, ADR-31·ADR-35). 씬은 GameSceneContext.net만 본다 (realtimeNet·로컬 루프와 같은 모양).
//   걸음 진행 → **걸음 시계**(걸음 0의 시각 + n × stepMs)를 기준으로, 씬이 매 프레임 부르는 frame()에서 밀린 걸음만큼
//              진행한다. 걸음마다 입력 하나를 만들어(가만히 있어도, SPEC Q71) 번호(seq = 내 걸음)를 붙이고 내 몸에 바로
//              적용한다(예측). 메시지는 걸음 stepsPerMessage개(= tickRate / snapshotRate, 인내의 계단 3개)를 묶어 보낸다.
//              화면 프레임과 따로 도는 타이머로 걸음을 진행하면 타이머가 흔들릴 때(모바일 30~95ms) 그림이 멈췄다 튄다 —
//              SPEC M5-52 측정: 이동 프레임의 30~47%. 타이머(snapMs)는 프레임이 멈출 때(탭이 가려짐)를 위한 예비로만 둔다.
//              한 번에 behindSteps(1초)까지만 따라잡는다 — 그보다 늦으면 서버가 입력 없음으로 채운 걸음에서 이어 간다
//   서버 snap → 내 몸 = 서버 몸 + ack 이후 내 입력을 다시 적용. 서버도 같은 입력을 같은 순서로 한 걸음씩 쓰므로 결과가 같다 —
//              네트워크가 늦어도 내 캐릭터는 고쳐지지 않는다 (서버가 뒤처진 나를 입력 없음으로 채웠을 때만 바뀐다)
//   그리기   → frame()이 내 몸의 직전·지금 걸음과 걸음 시계로 잰 비율을, 상대는 시계로 잰 과거 시점(INTERP_TICKS 스냅샷 전)의
//              앞뒤 스냅샷과 비율을 돌려준다 (LaneFrame). 받은 시각 기준 보간이 아니라 시계 기준이라 도착 간격이 흔들려도 고르다
//   공유 사건 → (emit·apply가 있는 게임, SPEC M5-50·ADR-36) 무대 = 시드 world + 서버 사건 전부 + 내 예측 사건. 서버 사건은 모두
//              ack 이전에 적용된 것이라(at[나] ≤ ack) 다시 적용하기 전에 먼저 반영하고, ack 이후 내 걸음이 낸 사건은 걸음마다 바로
//              반영한다 — 내가 부순 벽은 내 화면에서 바로 사라진다. 남의 사건이 이미 예측한 내 걸음 사이에 끼어들었을 때만
//              내 몸이 고쳐질 수 있다 (그 사건 자리에 붙어 있던 순간뿐)
// 씬이 받는 snapshot·confirmed·past는 모두 LaneSnapshot 모양 (encode한 몸들). snapshot의 내 몸과 events의 내 예측 사건만 예측이다
import {
  INPUT_MAX_PER_MESSAGE,
  applyLaneEvents,
  createRng,
  emitLaneEvent,
  laneTiming,
} from "@hocade/shared";
import type {
  GameManifest,
  GameSceneContext,
  LaneEvent,
  LaneFrame,
  LaneRules,
  LaneSnapshot,
} from "@hocade/shared";
import { latchButtons } from "./predict";
import { INTERP_TICKS, type SnapIn } from "./realtimeNet";

/** ack 안 된 입력을 이만큼만 들고 있는다 (서버가 오래 안 쓰면 오래된 것부터 버린다) — 6초 */
const MAX_UNACKED_MS = 6000;
/** 과거 스냅샷을 몇 개까지 들고 있는가 */
const PAST_KEEP = 40;

export interface LaneNetOptions {
  rules: LaneRules;
  manifest: GameManifest;
  me: string;
  /** 라운드 시드·난이도: 서버와 같은 무대를 만든다 */
  seed: number;
  difficulty: string;
  send(msg: { t: "input"; seq: number; i: unknown[] }): unknown;
  /** 예비 타이머를 건다 (기본 true). false면 테스트가 tick·frame을 직접 부른다 */
  autoTick?: boolean;
  /** 걸음 시계 (ms, 기본 performance.now). 테스트가 바꿔 끼운다 */
  now?: () => number;
}

export interface LaneNet {
  net: GameSceneContext["net"];
  receive(snap: SnapIn): void;
  /** 시계상 밀린 걸음을 진행한다 (frame()이 부르는 것과 같다. 예비 타이머·테스트용) */
  tick(): void;
  /** 마지막으로 씬에 넘긴 스냅샷 (E2E·디버그용) */
  lastSnapshot(): unknown;
  dispose(): void;
}

const clamp01 = (v: number) => (v > 1 ? 1 : v > 0 ? v : 0);

export function createLaneNet(opts: LaneNetOptions): LaneNet {
  const { rules, manifest, me, send } = opts;
  const { stepMs, snapMs, stepsPerMessage, maxSteps, behindSteps } = laneTiming(manifest);
  const maxUnacked = Math.ceil(MAX_UNACKED_MS / stepMs);
  const cfg = rules.config(opts.difficulty);
  const seedWorld = rules.world(createRng(opts.seed), cfg);
  /** 내 예측에 쓰는 무대 = 시드 world + serverEvents + myEvents */
  let world = seedWorld;
  /** 마지막 스냅샷의 공유 사건 (서버가 적용한 것 전부) */
  let serverEvents: LaneEvent[] = [];
  /** ack 이후 내 걸음이 낸 사건 (예측). at에는 내 걸음 번호만 적는다 */
  let myEvents: LaneEvent[] = [];
  const listeners = new Set<(s: unknown, confirmed?: unknown, past?: unknown) => void>();
  const now = opts.now ?? (() => performance.now());
  /** 걸음 시계: 걸음 0(= 스냅샷 틱 0)의 시각. 스냅샷마다 다시 재어 앞으로만 당긴다 */
  let clockStart: number | undefined;

  let current: unknown = {};
  const pressed = new Set<string>();
  /** 내가 만든 마지막 걸음 번호 */
  let seq = 0;
  /** 보냈거나 보낼 입력 중 서버가 아직 쓰지 않은 것 */
  let unacked: { seq: number; input: unknown }[] = [];
  /** 아직 보내지 않은 걸음 (stepsPerMessage개가 차면 보낸다) */
  let pending: unknown[] = [];
  let pendingFirst = 0;
  /** 가장 최근 서버 스냅샷 */
  let base: { tick: number; raw: LaneSnapshot; ack: number } | null = null;
  /** 내 몸 예측 (서버 몸 + unacked)과 그 직전 걸음의 몸 (그리기 보간용) */
  let mine: unknown;
  let minePrev: unknown;
  const past = new Map<number, LaneSnapshot>();
  let last: unknown;
  let timer: ReturnType<typeof setInterval> | undefined;

  const done = () => mine !== undefined && rules.finished(world, mine);
  /** 걸음 시계로 본 지금 (걸음 단위, 소수) */
  const stepClock = () => (clockStart === undefined ? 0 : (now() - clockStart) / stepMs);
  const same = (a: unknown, b: unknown) =>
    JSON.stringify(rules.encode(a)) === JSON.stringify(rules.encode(b));

  /**
   * 서버 몸에서 ack 이후 내 입력을 다시 적용한다. 결과가 지금 예측과 같으면(평소) 그대로 둔다 — 그리기 보간을 끊지 않는다
   */
  const repredict = () => {
    serverEvents = base?.raw.events ?? [];
    let w = applyLaneEvents(rules, seedWorld, serverEvents);
    const raw = base?.raw.bodies[me];
    if (raw === undefined) {
      world = w;
      myEvents = [];
      mine = minePrev = undefined;
      return;
    }
    let body = rules.decode(raw);
    let prev = body;
    const predicted: LaneEvent[] = [];
    for (const e of unacked) {
      if (rules.finished(w, body)) break;
      prev = body;
      body = rules.step(w, body, e.input, stepMs);
      const ev = emitLaneEvent(rules, w, prev, body);
      if (ev !== undefined) {
        w = applyLaneEvents(rules, w, [{ e: ev }]);
        predicted.push({ e: ev, at: { [me]: e.seq } });
      }
    }
    world = w;
    myEvents = predicted;
    if (mine !== undefined && same(body, mine)) return;
    mine = body;
    minePrev = prev;
  };

  /** 상대를 그릴 과거 시점 (스냅샷 틱 단위, 소수): 걸음 시계로 잰 지금 − INTERP_TICKS. 가장 최근 스냅샷을 넘지 않는다 */
  const pastFrame = (): LaneFrame["past"] => {
    if (!base || past.size === 0) return undefined;
    const ticks = [...past.keys()].sort((a, b) => a - b);
    const at = Math.min(
      base.tick,
      Math.max(ticks[0]!, (stepClock() * stepMs) / snapMs - INTERP_TICKS),
    );
    let from = ticks[0]!;
    let to = from;
    for (const t of ticks) {
      if (t <= at) from = t;
      if (t >= at) {
        to = t;
        break;
      }
    }
    const alpha = to === from ? 0 : clamp01((at - from) / (to - from));
    return { from: past.get(from)!, to: past.get(to)!, alpha };
  };

  const emit = () => {
    if (!base) return;
    const snapshot: LaneSnapshot = { ...base.raw, bodies: { ...base.raw.bodies } };
    if (mine !== undefined) snapshot.bodies[me] = rules.encode(mine);
    if (myEvents.length > 0) snapshot.events = [...serverEvents, ...myEvents];
    last = snapshot;
    const p = pastFrame();
    const shown = p ? (p.alpha < 0.5 ? p.from : p.to) : undefined;
    for (const cb of listeners) cb(snapshot, base.raw, shown);
  };

  const flush = () => {
    if (pending.length === 0) return;
    send({ t: "input", seq: pendingFirst, i: pending });
    pending = [];
  };

  /** 걸음 시계보다 뒤처진 만큼 진행한다 (한 번에 behindSteps까지). 걸음 stepsPerMessage개마다 보낸다 */
  const pump = () => {
    if (!base || mine === undefined) return;
    const due = Math.min(maxSteps, Math.floor(stepClock()));
    const n = Math.min(behindSteps, due - seq);
    let stepped = false;
    for (let k = 0; k < n && !done(); k++) {
      // 누른 순간(latch)은 첫 걸음에만, 밀린 걸음은 지금 누르고 있는 그대로
      const input = k === 0 ? latchButtons(current, pressed) : current;
      seq += 1;
      unacked.push({ seq, input });
      if (pending.length === 0) pendingFirst = seq;
      pending.push(input);
      minePrev = mine;
      mine = rules.step(world, mine, input, stepMs);
      const ev = emitLaneEvent(rules, world, minePrev, mine);
      if (ev !== undefined) {
        world = applyLaneEvents(rules, world, [{ e: ev }]);
        myEvents.push({ e: ev, at: { [me]: seq } });
      }
      if (pending.length === INPUT_MAX_PER_MESSAGE) flush();
      stepped = true;
    }
    if (!stepped) return;
    pressed.clear();
    // 평소에는 stepsPerMessage개가 차면 보낸다. 끝났거나 제한시간이면 남은 것을 바로 보낸다
    if (pending.length >= stepsPerMessage || done() || seq >= maxSteps) flush();
    if (unacked.length > maxUnacked) unacked = unacked.slice(-maxUnacked);
    emit();
  };

  const receive = (snap: SnapIn) => {
    if (base && snap.tick <= base.tick) return;
    const raw = snap.s as LaneSnapshot;
    const ack = snap.ack?.[me] ?? 0;
    unacked = unacked.filter((e) => e.seq > ack);
    // 시계는 앞으로만 당긴다: 스냅샷 틱만큼은 서버가 이미 흘렀다 (첫 스냅샷 처리가 늦었으면 그만큼 늦게 시작한 셈이라
    // 1초 넘게 뒤처진 채로 서버가 계속 입력 없음으로 채우고 진짜 입력을 버린다 — 부하 E2E에서 찾음, M5-34)
    const serverAt = now() - snap.tick * snapMs;
    clockStart = clockStart === undefined ? serverAt : Math.min(clockStart, serverAt);
    // 서버가 뒤처진 나를 채웠다 (탭이 멈췄던 등): 서버 걸음에서 이어 간다. 서버는 흐른 걸음 − behindSteps까지만
    // 채우므로 흐른 걸음은 적어도 ack + 그만큼이다 → 시계도 거기까지 당긴다
    if (ack > seq) {
      seq = ack;
      pending = [];
      clockStart = Math.min(clockStart, now() - (ack + behindSteps) * stepMs);
    }
    base = { tick: snap.tick, raw, ack };
    past.set(snap.tick, raw);
    for (const t of past.keys()) if (t < snap.tick - PAST_KEEP) past.delete(t);
    repredict();
    emit();
  };

  const frame = (): LaneFrame | undefined => {
    pump();
    if (!base) return undefined;
    const out: LaneFrame = {};
    if (mine !== undefined) {
      // 걸음 seq−1 → seq 사이를 걸음 시계의 소수 부분으로 (한 걸음 늦게 그린다). 따라잡는 중이거나 끝났으면 지금 걸음
      const behind = Math.floor(stepClock()) > seq;
      const alpha = done() || seq >= maxSteps || behind ? 1 : clamp01(stepClock() - seq);
      out.me = { prev: rules.encode(minePrev ?? mine), curr: rules.encode(mine), alpha };
    }
    const p = pastFrame();
    if (p) out.past = p;
    return out;
  };

  if (opts.autoTick !== false) timer = setInterval(pump, snapMs);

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
        if (last !== undefined) cb(last, base?.raw, pastFrame()?.from);
        return () => listeners.delete(cb);
      },
      frame,
    },
    receive,
    tick: pump,
    lastSnapshot: () => last,
    dispose() {
      if (timer !== undefined) clearInterval(timer);
      timer = undefined;
      listeners.clear();
      unacked = [];
      pending = [];
      base = null;
      past.clear();
      clockStart = undefined;
      world = seedWorld;
      serverEvents = [];
      myEvents = [];
    },
  };
}

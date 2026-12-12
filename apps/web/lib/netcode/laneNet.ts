// 각자 진행형 연결 (ARCHITECTURE §7.1, M5-30, ADR-31·ADR-35). 씬은 GameSceneContext.net만 본다 (realtimeNet·로컬 루프와 같은 모양).
//   걸음 진행 → **걸음 시계**(걸음 0의 시각 + n × stepMs)를 기준으로, 씬이 매 프레임 부르는 frame()에서 밀린 걸음만큼
//              진행한다. 걸음마다 입력 하나를 만들어(가만히 있어도, SPEC Q71) 번호(seq = 내 걸음)를 붙이고 내 몸에 바로
//              적용한다(예측). 메시지는 걸음 stepsPerMessage개(= tickRate / snapshotRate, 인내의 계단 3개)를 묶어 보낸다.
//              화면 프레임과 따로 도는 타이머로 걸음을 진행하면 타이머가 흔들릴 때(모바일 30~95ms) 그림이 멈췄다 튄다 —
//              SPEC M5-52 측정: 이동 프레임의 30~47%. 타이머(snapMs)는 프레임이 멈출 때(탭이 가려짐)를 위한 예비로만 둔다.
//              한 번에 behindSteps(1초)까지만 따라잡는다 — 그보다 늦으면 서버가 입력 없음으로 채운 걸음에서 이어 간다
//   서버 snap → 내 몸 = 서버 몸 + ack 이후 내 입력을 다시 적용. 서버도 같은 입력을 같은 순서로 한 걸음씩 쓰므로 결과가 같다 —
//              네트워크가 늦어도 내 캐릭터는 고쳐지지 않는다 (서버가 뒤처진 나를 입력 없음으로 채웠을 때만 바뀐다)
//   그리기   → frame()이 내 몸의 직전·지금 걸음과 걸음 시계로 잰 비율을 돌려준다 (LaneFrame.me). 상대도 같은 걸음 시계의
//              **걸음 번호 축**에서 그린다 (LaneFrame.others, SPEC M5-76·ADR-46): 스냅샷마다 사람별로 (ack, 몸)을 쌓고,
//              재생 걸음(걸음 시계 − 그 사람의 지연 D) 앞뒤 기록을 보간한다. 스냅샷의 상대 몸은 그 시각의 몸이 아니라 서버가
//              그때까지 받은 걸음의 몸이라, 스냅샷 tick 축으로 보간하면 상대 업로드 흔들림이 0걸음·6걸음으로 그림에 섞였다.
//              D는 도착 흔들림을 재서 자동으로 맞춘다 (LANE_DRAW)
//   공유 사건 → (emit·apply가 있는 게임, SPEC M5-50·ADR-36) 무대 = 시드 world + 서버 사건 전부 + 내 예측 사건. 서버 사건은 모두
//              ack 이전에 적용된 것이라(at[나] ≤ ack) 다시 적용하기 전에 먼저 반영하고, ack 이후 내 걸음이 낸 사건은 걸음마다 바로
//              반영한다 — 내가 부순 벽은 내 화면에서 바로 사라진다. 남의 사건이 이미 예측한 내 걸음 사이에 끼어들었을 때만
//              내 몸이 고쳐질 수 있다 (그 사건 자리에 붙어 있던 순간뿐)
//   닿음 판정 → (touch가 있는 게임, SPEC M5-104·ADR-53) 걸음마다 내 몸과 **지금 그리는 상대 기록**(재생 걸음 앞뒤의 서버 몸)으로
//              touch를 돌린다. 닿으면 그 사건을 내 예측 사건으로 바로 반영하고(넘긴 폭탄이 내 화면에서 바로 떠난다), 주장(c:
//              그 걸음, 상대, 상대 기록의 걸음 m)을 입력과 함께 보낸다. 서버는 같은 두 몸으로 다시 판정한다. 주장은 ack될 때까지
//              입력과 함께 들고 있다가 다시 적용할 때도 같은 몸으로 판정한다. 서버가 거절했으면 ack 뒤 서버 사건에 없어 되돌아간다
//              (그 사이 무대가 바뀐 다툼일 때뿐)
//   참가자   → world에 넘기는 참가자 목록은 첫 스냅샷의 bodies로 만든다 (서버가 플레이 시작 때 자리에 있던 사람마다 싣는다)
// 씬이 받는 snapshot·confirmed·past는 모두 LaneSnapshot 모양 (encode한 몸들). snapshot의 내 몸과 events의 내 예측 사건만 예측이다
import {
  INPUT_MAX_PER_MESSAGE,
  applyLaneEvents,
  createRng,
  emitLaneEvent,
  laneArriveStep,
  laneParticipants,
  laneTiming,
  touchLaneEvent,
} from "@hocade/shared";
import type {
  GameManifest,
  GameSceneContext,
  LaneDraw,
  LaneEvent,
  LaneFrame,
  LaneRules,
  LaneSnapshot,
  LaneTouchClaim,
  PlayerId,
} from "@hocade/shared";
import { latchButtons } from "./predict";
import type { SnapIn } from "./realtimeNet";

/** ack 안 된 입력을 이만큼만 들고 있는다 (서버가 오래 안 쓰면 오래된 것부터 버린다) — 6초 */
const MAX_UNACKED_MS = 6000;
/** 상대마다 (걸음, 몸) 기록을 이만큼만 들고 있는다 (스냅샷 20Hz에서 6초) */
const TRACK_KEEP = 120;

/**
 * 상대 재생 지연 D의 자동 조절 (SPEC Q105, ADR-46). 매 프레임 "필요한 D"(걸음 시계 − 받은 최신 걸음 + 한 묶음)를 재서
 * 최근 windowMs 동안의 pct 백분위 + marginMs를 목표로 옮긴다. 갑자기 옮기면 상대가 튀므로 재생 속도로만 바꾼다:
 * 늘릴 때는 1 − rateUp배(0.9배)까지 느리게, 줄일 때는 1 + rateDown배(1.05배)까지 빠르게. 늘리기를 더 빠르게 둔 것은
 * 도착이 갑자기 늦어질 때 버퍼가 바닥나 멈추는 것을 줄이기 위해서다 (2026-12-03 실측 재생: 둘 다 0.05면 고르게 오던
 * 상대가 이전보다 나빠지는 경우가 있었고, 0.1이면 모든 기록에서 멈춤 1% 이하, 평균 D는 약 10ms 늘었다).
 * 하한 minMs, 상한은 뒤처짐 한도(LANE_MAX_BEHIND_MS: 그보다 늦은 사람은 서버가 입력 없음으로 채운다). 처음은 startMs
 */
export const LANE_DRAW = {
  startMs: 150,
  minMs: 50,
  windowMs: 3000,
  pct: 0.98,
  marginMs: 10,
  rateUp: 0.1,
  rateDown: 0.05,
} as const;

/** 상대 한 사람의 기록과 재생 지연 */
interface Track {
  /** 걸음 번호 순 (ack, encode한 몸). 같은 걸음은 한 번만 */
  samples: { step: number; body: unknown }[];
  /** 결승 걸음 (스냅샷 done) */
  finish?: number;
  delayMs: number;
  /** 최근 windowMs 동안 프레임마다 잰 필요한 D */
  need: { at: number; ms: number }[];
  /** D를 마지막으로 옮긴 시각 */
  movedAt?: number;
}

export interface LaneNetOptions {
  rules: LaneRules;
  manifest: GameManifest;
  me: string;
  /** 라운드 시드·난이도: 서버와 같은 무대를 만든다 */
  seed: number;
  difficulty: string;
  send(msg: { t: "input"; seq: number; i: unknown[]; c?: LaneTouchClaim[] }): unknown;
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
  /** 상대마다 지금 재생 지연 D (ms, 테스트·디버그용) */
  delays(): Record<PlayerId, number>;
  dispose(): void;
}

const clamp01 = (v: number) => (v > 1 ? 1 : v > 0 ? v : 0);

/** 내 걸음 하나에서 내가 주장한 닿음: 상대, 그 상대 기록의 걸음 m과 그 몸 (다시 적용할 때 같은 몸으로 판정한다) */
interface Touch {
  to: PlayerId;
  m: number;
  body: unknown;
}

export function createLaneNet(opts: LaneNetOptions): LaneNet {
  const { rules, manifest, me, send } = opts;
  const timing = laneTiming(manifest);
  const { stepMs, snapMs, stepsPerMessage, maxSteps, behindSteps } = timing;
  const maxDelayMs = behindSteps * stepMs;
  const maxUnacked = Math.ceil(MAX_UNACKED_MS / stepMs);
  const cfg = rules.config(opts.difficulty);
  /** 시드 world. 참가자 목록이 필요해 첫 스냅샷을 받을 때 만든다 */
  let seedWorld: unknown;
  /** 내 예측에 쓰는 무대 = 시드 world + serverEvents + myEvents */
  let world: unknown;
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
  /** 보냈거나 보낼 입력 중 서버가 아직 쓰지 않은 것 (그 걸음에서 주장한 닿음과 함께) */
  let unacked: { seq: number; input: unknown; touches?: Touch[] }[] = [];
  /** 아직 보내지 않은 걸음 (stepsPerMessage개가 차면 보낸다)과 그 걸음들의 닿음 주장 (k = pending 안 순서) */
  let pending: unknown[] = [];
  let pendingClaims: LaneTouchClaim[] = [];
  let pendingFirst = 0;
  /** 가장 최근 서버 스냅샷 */
  let base: { tick: number; raw: LaneSnapshot; ack: number } | null = null;
  /** 내 몸 예측 (서버 몸 + unacked)과 그 직전 걸음의 몸 (그리기 보간용) */
  let mine: unknown;
  let minePrev: unknown;
  const tracks = new Map<PlayerId, Track>();
  let last: unknown;
  let timer: ReturnType<typeof setInterval> | undefined;

  const done = () => mine !== undefined && rules.finished(world, mine);
  /** 걸음 시계로 본 지금 (걸음 단위, 소수) */
  const stepClock = () => (clockStart === undefined ? 0 : (now() - clockStart) / stepMs);
  const same = (a: unknown, b: unknown) =>
    JSON.stringify(rules.encode(a)) === JSON.stringify(rules.encode(b));

  /** 내 걸음 step의 몸으로 상대 몸 하나를 판정한다 (주장 만들기·다시 적용 공용) */
  const touchEvent = (w: unknown, body: unknown, step: number, t: Touch) =>
    touchLaneEvent(
      rules,
      w,
      { id: me, body, step },
      { id: t.to, body: t.body, step: t.m },
      laneArriveStep(step, timing),
      timing,
    );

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
      const ev = emitLaneEvent(rules, w, prev, body, laneArriveStep(e.seq, timing));
      if (ev !== undefined) {
        w = applyLaneEvents(rules, w, [{ e: ev }]);
        predicted.push({ e: ev, at: { [me]: e.seq } });
      }
      for (const t of e.touches ?? []) {
        const te = touchEvent(w, body, e.seq, t);
        if (te === undefined) continue;
        w = applyLaneEvents(rules, w, [{ e: te }]);
        predicted.push({ e: te, at: { [me]: e.seq } });
      }
    }
    world = w;
    myEvents = predicted;
    if (mine !== undefined && same(body, mine)) return;
    mine = body;
    minePrev = prev;
  };

  /** 필요한 D를 재서 목표로 옮긴다 (프레임마다) */
  const adjust = (t: Track, at: number, clockMs: number) => {
    const latest = t.samples.at(-1)!.step;
    t.need.push({ at, ms: clockMs - latest * stepMs + stepsPerMessage * stepMs });
    while (t.need.length > 0 && t.need[0]!.at < at - LANE_DRAW.windowMs) t.need.shift();
    const sorted = t.need.map((x) => x.ms).sort((a, b) => a - b);
    const target = Math.min(
      maxDelayMs,
      Math.max(
        LANE_DRAW.minMs,
        sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * LANE_DRAW.pct))]! +
          LANE_DRAW.marginMs,
      ),
    );
    const dt = t.movedAt === undefined ? 0 : Math.max(0, at - t.movedAt);
    const diff = target - t.delayMs;
    t.delayMs +=
      diff > 0 ? Math.min(diff, dt * LANE_DRAW.rateUp) : Math.max(diff, -dt * LANE_DRAW.rateDown);
    t.movedAt = at;
  };

  /** 상대마다 재생 걸음(걸음 시계 − D)의 앞뒤 기록과 비율. adjust면 D도 옮긴다 (frame만) */
  const othersAt = (adjustDelay: boolean): NonNullable<LaneFrame["others"]> | undefined => {
    if (clockStart === undefined || tracks.size === 0) return undefined;
    const at = now();
    const clockMs = at - clockStart;
    const out: NonNullable<LaneFrame["others"]> = {};
    for (const [id, t] of tracks) {
      if (adjustDelay) adjust(t, at, clockMs);
      const s = (clockMs - t.delayMs) / stepMs;
      const done = t.finish !== undefined && s >= t.finish;
      const { samples } = t;
      const lastSample = samples.at(-1)!;
      // 받은 최신 걸음을 넘으면 거기서 멈춘다 (외삽하지 않는다). 가장 오래된 기록보다 앞이면 그 기록
      if (s >= lastSample.step) {
        out[id] = { prev: lastSample.body, curr: lastSample.body, alpha: 1, done };
        continue;
      }
      let k = samples.length - 1;
      while (k > 0 && samples[k - 1]!.step > s) k -= 1;
      const a = samples[Math.max(0, k - 1)]!;
      const b = samples[k]!;
      const draw: LaneDraw =
        a === b || s <= a.step
          ? { prev: a.body, curr: a.body, alpha: 1 }
          : { prev: a.body, curr: b.body, alpha: clamp01((s - a.step) / (b.step - a.step)) };
      out[id] = { ...draw, done };
    }
    return out;
  };

  /**
   * 내 걸음 step의 몸(mine)이 지금 그리는 상대에 닿는지 (touch가 있는 게임만). 상대마다 재생 걸음 앞뒤 기록 중 가까운 쪽부터
   * 판정해, 닿으면 무대에 반영하고 주장을 돌려준다. 그리는 몸은 두 기록 사이 보간이지만 판정은 서버도 가진 기록 몸으로 한다
   */
  const touchOthers = (step: number): Touch[] => {
    if (!rules.touch || clockStart === undefined || tracks.size === 0) return [];
    const clockMs = now() - clockStart;
    const out: Touch[] = [];
    for (const [id, t] of tracks) {
      const s = (clockMs - t.delayMs) / stepMs;
      const { samples } = t;
      let k = samples.length - 1;
      while (k > 0 && samples[k - 1]!.step > s) k -= 1;
      const b = samples[k]!;
      const a = samples[Math.max(0, k - 1)]!;
      const order = s >= b.step || b.step - s < s - a.step ? [b, a] : [a, b];
      for (const sample of order) {
        const touch = { to: id, m: sample.step, body: rules.decode(sample.body) };
        const ev = touchEvent(world, mine, step, touch);
        if (ev === undefined) continue;
        world = applyLaneEvents(rules, world, [{ e: ev }]);
        myEvents.push({ e: ev, at: { [me]: step } });
        out.push(touch);
        break;
      }
    }
    return out;
  };

  /** onSnapshot의 세 번째 인자: 상대를 지금 그리는 모습 (카운트다운 미리보기·결승 표시용) */
  const shown = (): LaneSnapshot | undefined => {
    const o = othersAt(false);
    if (!o) return undefined;
    const bodies: LaneSnapshot["bodies"] = {};
    const done: Record<PlayerId, number> = {};
    for (const [id, d] of Object.entries(o)) {
      bodies[id] = d.alpha < 0.5 ? d.prev : d.curr;
      if (d.done) done[id] = tracks.get(id)!.finish!;
    }
    return Object.keys(done).length > 0 ? { bodies, done } : { bodies };
  };

  /** 스냅샷의 상대 몸을 사람별 걸음 번호 기록에 쌓는다 */
  const record = (raw: LaneSnapshot, ack: Record<PlayerId, number> | undefined) => {
    for (const [id, body] of Object.entries(raw.bodies)) {
      const step = ack?.[id];
      if (id === me || step === undefined) continue;
      let t = tracks.get(id);
      if (!t) {
        t = { samples: [], delayMs: LANE_DRAW.startMs, need: [] };
        tracks.set(id, t);
      }
      const finish = raw.done?.[id];
      if (finish !== undefined) t.finish = finish;
      const lastStep = t.samples.at(-1)?.step;
      if (lastStep !== undefined && step <= lastStep) continue;
      t.samples.push({ step, body });
      if (t.samples.length > TRACK_KEEP) t.samples.shift();
    }
  };

  const emit = () => {
    if (!base) return;
    const snapshot: LaneSnapshot = { ...base.raw, bodies: { ...base.raw.bodies } };
    if (mine !== undefined) snapshot.bodies[me] = rules.encode(mine);
    if (myEvents.length > 0) snapshot.events = [...serverEvents, ...myEvents];
    last = snapshot;
    const past = shown();
    for (const cb of listeners) cb(snapshot, base.raw, past);
  };

  const flush = () => {
    if (pending.length === 0) return;
    send(
      pendingClaims.length > 0
        ? { t: "input", seq: pendingFirst, i: pending, c: pendingClaims }
        : { t: "input", seq: pendingFirst, i: pending },
    );
    pending = [];
    pendingClaims = [];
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
      if (pending.length === 0) pendingFirst = seq;
      pending.push(input);
      minePrev = mine;
      mine = rules.step(world, mine, input, stepMs);
      const ev = emitLaneEvent(rules, world, minePrev, mine, laneArriveStep(seq, timing));
      if (ev !== undefined) {
        world = applyLaneEvents(rules, world, [{ e: ev }]);
        myEvents.push({ e: ev, at: { [me]: seq } });
      }
      const touches = touchOthers(seq);
      unacked.push(touches.length > 0 ? { seq, input, touches } : { seq, input });
      for (const t of touches) pendingClaims.push({ k: pending.length - 1, to: t.to, m: t.m });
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
      pendingClaims = [];
      clockStart = Math.min(clockStart, now() - (ack + behindSteps) * stepMs);
    }
    if (seedWorld === undefined) {
      seedWorld = rules.world(createRng(opts.seed), cfg, laneParticipants(Object.keys(raw.bodies)));
      world = seedWorld;
    }
    base = { tick: snap.tick, raw, ack };
    record(raw, snap.ack);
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
    const others = othersAt(true);
    if (others) out.others = others;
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
        if (last !== undefined) cb(last, base?.raw, shown());
        return () => listeners.delete(cb);
      },
      frame,
    },
    receive,
    tick: pump,
    lastSnapshot: () => last,
    delays: () => Object.fromEntries([...tracks].map(([id, t]) => [id, t.delayMs])),
    dispose() {
      if (timer !== undefined) clearInterval(timer);
      timer = undefined;
      listeners.clear();
      unacked = [];
      pending = [];
      pendingClaims = [];
      base = null;
      tracks.clear();
      clockStart = undefined;
      world = seedWorld;
      serverEvents = [];
      myEvents = [];
    },
  };
}

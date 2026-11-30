// B형 멀티플레이 연결 (ARCHITECTURE §7, M4-2·M4-3·M4-4·M4-16·M4-21, ADR-23·ADR-26·ADR-27).
// 씬은 GameSceneContext.net만 본다 — 혼자 플레이의 로컬 루프(lib/localLoop.ts)와 모양이 같아 씬 코드는 그대로다.
//   서버 snap → ① 예측: 가장 최근 것에서 내 입력(ack 이후)으로 지금 시점까지 rules.step. 나와 입력 없는 것(허수아비)을 그린다
//              ② 확인: 받은 그대로 (되돌릴 수 없는 연출, M4-19)
//              ③ 과거: 받은 스냅샷을 INTERP_TICKS틱 늦게 한 틱씩 따라간다. **상대**를 그린다 — 외삽하지 않으므로
//                 상대가 방향을 바꾸거나 멈춰도 튀지 않는다 (M4-21, ADR-26)
//   씬 입력    → 지금 입력으로 들고 있다가 틱마다 하나씩 만들어 전송 (가만히 있으면 안 만든다).
//              입력마다 그때 화면에 상대를 그리던 서버 틱(view)을 실어 서버가 내 판정을 내 화면대로 되감는다 (M4-22, ADR-28).
//              예측도 같은 view와 스냅샷의 상대 lag로 되감아, 화면에서 맞은 것과 서버 판정이 같다
//
// "지금 시점"은 서버 틱 번호로 잡는다: 지금 만든 내 입력을 서버가 쓸 틱 = 브라우저 틱 + offset.
// offset은 내 입력이 실제로 몇 틱 뒤에 쓰였는지(snap.ack가 바뀐 스냅샷의 틱 − 그 입력을 만든 브라우저 틱)를 재서
// 최근 LEAD_WINDOW개 중 가장 큰 값을 쓴다. 서버 시계를 추정하지 않는다
import { DEFAULT_TICK_RATE, INPUT_BATCH, isIdle } from "@hocade/shared";
import type { GameManifest, GameSceneContext, RealtimeRules } from "@hocade/shared";
import { latchButtons, predictWorld, type Rewind, type TickInput } from "./predict";

/** ack 안 된 입력을 이만큼만 들고 있는다 (서버가 오래 안 쓰면 오래된 것부터 버린다, 6초) */
const MAX_UNACKED = 120;
/** offset을 고를 때 보는 최근 측정 수 (SPEC Q60 임시값) */
export const LEAD_WINDOW = 10;
/**
 * 서버 상태에서 최대 몇 틱 앞까지 미리 계산하는가 (SPEC Q60 임시값, 20Hz면 0.6초).
 * 스냅샷이 끊기면(라운드 끝, 연결 끊김) 더 나아가지 않고 멈춘다
 */
export const MAX_AHEAD_TICKS = 12;
/**
 * 상대를 마지막으로 받은 스냅샷보다 몇 틱 과거로 그리려 하는가 (SPEC Q66 임시값, 20Hz면 0.1초).
 * 목표와 1틱 이내로 차이 나면 한 틱씩 나아가므로(advancePast) 실제로 그리는 시점은 0~2틱 과거 사이를 오가고,
 * 0틱에 붙으면 스냅샷이 조금만 늦어도 상대가 멈칫한다 — SPEC M4-24에서 실측 후 다시 정한다
 * (2026-11-28 staging 스냅샷 간격 p99 61ms·최대 80ms, 방 DBWH p90 60ms·최대 88ms)
 */
export const INTERP_TICKS = 2;
/** 과거 스냅샷을 몇 틱까지 들고 있는가 */
const PAST_KEEP = 40;
/** 과거 시점이 목표보다 이만큼 넘게 뒤처지면 따라잡지 않고 바로 목표로 간다 (탭이 잠깐 백그라운드였을 때) */
const PAST_JUMP = 10;

/** 서버 snap 메시지 중 넷코드가 쓰는 것 */
export interface SnapIn {
  tick: number;
  s: unknown;
  /** 참가자별로 서버가 쓴 마지막 입력 seq */
  ack?: Readonly<Record<string, number>>;
  /** 참가자별로 서버가 지금 되감는 틱 수 (M4-22) */
  lag?: Readonly<Record<string, number>>;
}

export interface RealtimeNetOptions {
  rules: RealtimeRules;
  manifest: GameManifest;
  me: string;
  /** 서버로 input 메시지 보내기. 연결이 없으면 false를 돌려줘도 된다 */
  send(msg: { t: "input"; seq: number; i: unknown[]; view?: number }): unknown;
  /** 틱 타이머를 건다 (기본 true). false면 테스트가 tick을 직접 부른다 */
  autoTick?: boolean;
}

export interface RealtimeNet {
  /** 씬에 넘기는 net */
  net: GameSceneContext["net"];
  /** 서버 snap 메시지를 넣는다 (React state를 거치지 않는다 — ARCHITECTURE §11.2). 예측해 바로 씬에 보낸다 */
  receive(snap: SnapIn): void;
  /** 틱 하나: 지금 입력으로 입력 하나를 만들고 묶음이 차면 보낸 뒤, 한 틱 나아간 예측을 씬에 보낸다 */
  tick(): void;
  /** 마지막으로 씬에 넘긴 스냅샷(예측) (E2E·디버그용) */
  lastSnapshot(): unknown;
  dispose(): void;
}

export function createRealtimeNet(opts: RealtimeNetOptions): RealtimeNet {
  const { rules, manifest, me, send } = opts;
  const tickMs = 1000 / (manifest.tickRate ?? DEFAULT_TICK_RATE);
  const listeners = new Set<(s: unknown, confirmed?: unknown, past?: unknown) => void>();

  /** 씬이 마지막으로 알려 준 입력 */
  let current: unknown = {};
  /** 지난 틱 이후 한 번이라도 눌린 버튼 */
  const pressed = new Set<string>();
  /** 브라우저 틱 번호 (tick()마다 1) */
  let localTick = 0;
  let seq = 0;
  /** 아직 보내지 않은 입력 */
  let outbox: TickInput[] = [];
  /** 보냈지만 서버가 아직 쓰지 않은(ack 전) 입력 */
  let unacked: TickInput[] = [];
  /** 직전 틱 입력이 가만히 있는 것이었나 (처음은 가만히) */
  let lastIdle = true;
  /** 예측의 바탕: 가장 최근 서버 스냅샷. at은 받은 브라우저 틱, raw는 서버가 보낸 그대로(씬의 confirmed) */
  let base: {
    tick: number;
    state: unknown;
    raw: unknown;
    ack: number | undefined;
    lags: Readonly<Record<string, number>>;
    at: number;
  } | null = null;
  /** 받은 스냅샷 (틱 → 서버가 보낸 그대로). 상대를 그리는 과거 상태 */
  const past = new Map<number, unknown>();
  /** past를 decode한 것 (예측의 되감기용, 필요할 때만 만든다) */
  const decoded = new Map<number, unknown>();
  /** 상대를 그리는 서버 틱. 브라우저 틱마다 하나씩 나아가고, 받은 가장 최근 틱을 넘지 않는다 */
  let pastTick: number | undefined;
  /** 내 입력이 몇 틱 뒤에 쓰였는지 (서버 틱 − 만든 브라우저 틱), 최근 것들 */
  let leads: number[] = [];
  let last: unknown;
  let timer: ReturnType<typeof setInterval> | undefined;

  const sendOutbox = () => {
    if (outbox.length === 0) return;
    // 서버는 한 메시지의 입력에 같은 view를 쓴다 → 예측도 맞춘다 (INPUT_BATCH 1이면 하나뿐)
    const view = outbox[0]!.view;
    for (const e of outbox) e.view = view;
    send({
      t: "input",
      seq: outbox[0]!.seq,
      i: outbox.map((e) => e.input),
      ...(view === undefined ? {} : { view }),
    });
    outbox = [];
  };

  /**
   * 지금 시점의 서버 틱. 아래 셋 중 가장 큰 값:
   * - 잰 offset: 지금 만든 입력을 서버가 쓸 틱
   * - 아직 안 쓰인 가장 오래된 내 입력: 서버는 base.tick까지 그것을 쓰지 않았으므로 적어도 그다음 틱 이후다
   * - 스냅샷을 받은 뒤 흐른 틱 (아직 잰 값이 없을 때)
   */
  const presentTick = (b: NonNullable<typeof base>) => {
    let offset = b.tick - b.at;
    if (leads.length > 0) offset = Math.max(offset, ...leads);
    const oldest = unacked[0];
    if (oldest) offset = Math.max(offset, b.tick + 1 - oldest.at);
    return localTick + offset;
  };

  /** 화면에 그리는 내 틱: 예측이 바탕에서 나아간 만큼 (emit과 같은 계산) */
  const aheadOf = (b: NonNullable<typeof base>) =>
    Math.min(MAX_AHEAD_TICKS, Math.max(0, presentTick(b) - b.tick));

  /** 되감기용 서버 상태: tick 이하에서 가장 최근 받은 것 (decode해 둔다) */
  const stateAt = (tick: number): unknown => {
    let best: number | undefined;
    for (const t of past.keys()) if (t <= tick && (best === undefined || t > best)) best = t;
    if (best === undefined) return undefined;
    if (!decoded.has(best)) decoded.set(best, rules.decode(past.get(best)));
    return decoded.get(best);
  };

  /** 상대를 그릴 과거 상태: pastTick 이하에서 가장 최근 것 (아직 없으면 가장 오래된 것) */
  const pastState = (): unknown => {
    if (pastTick === undefined || past.size === 0) return undefined;
    let best: number | undefined;
    let oldest = Infinity;
    for (const t of past.keys()) {
      if (t <= pastTick && (best === undefined || t > best)) best = t;
      if (t < oldest) oldest = t;
    }
    return past.get(best ?? oldest);
  };

  /**
   * 과거 시점을 한 틱 나아간다. 목표(가장 최근 틱 − INTERP_TICKS)보다 뒤처졌으면 두 틱씩 따라잡고,
   * 앞섰으면(스냅샷이 늦게 오는 중) 한 틱 쉰다. 가장 최근 틱은 넘지 않는다 — 외삽하지 않는다
   */
  const advancePast = () => {
    if (pastTick === undefined || !base) return;
    const target = base.tick - INTERP_TICKS;
    const behind = target - pastTick;
    if (behind > PAST_JUMP) pastTick = target;
    else pastTick += behind > 1 ? 2 : behind < -1 ? 0 : 1;
    pastTick = Math.min(pastTick, base.tick);
  };

  /** 서버 상태에서 나를 지금 시점까지 진행해(예측) 확인된 상태·과거 상태와 함께 씬에 보낸다 */
  const emit = () => {
    if (!base) return;
    const rewind: Rewind = { baseTick: base.tick, lags: base.lags, at: stateAt };
    const predicted = predictWorld(
      rules,
      base.state,
      me,
      unacked,
      aheadOf(base),
      !lastIdle,
      tickMs,
      rewind,
    );
    last = rules.encode(predicted);
    const p = pastState();
    for (const cb of listeners) cb(last, base.raw, p);
  };

  const receive = (snap: SnapIn) => {
    if (base && snap.tick <= base.tick) return; // 늦게 도착했거나 중복
    const ack = snap.ack?.[me];
    // 이 스냅샷에서 처음 쓰인 내 입력: 만든 뒤 몇 틱 뒤에 쓰였는지 잰다
    if (ack !== undefined && ack !== base?.ack) {
      const used = unacked.find((e) => e.seq === ack);
      if (used) leads = [...leads, snap.tick - used.at].slice(-LEAD_WINDOW);
    }
    // 서버가 쓴 입력은 더 들고 있을 필요가 없다
    if (ack !== undefined) unacked = unacked.filter((e) => e.seq > ack);
    base = {
      tick: snap.tick,
      state: rules.decode(snap.s),
      raw: snap.s,
      ack,
      lags: snap.lag ?? {},
      at: localTick,
    };
    past.set(snap.tick, snap.s);
    for (const t of past.keys()) {
      if (t >= snap.tick - PAST_KEEP) continue;
      past.delete(t);
      decoded.delete(t);
    }
    pastTick ??= Math.max(0, snap.tick - INTERP_TICKS);
    emit();
  };

  const tick = () => {
    localTick += 1;
    const input = latchButtons(current, pressed);
    pressed.clear();
    const idle = isIdle(input);
    advancePast(); // 이번 틱 화면에 상대를 그리는 틱 = 이번 입력의 view
    if (idle && lastIdle) {
      sendOutbox(); // 남은 묶음은 바로
    } else {
      lastIdle = idle;
      const entry: TickInput = { seq: ++seq, input, at: localTick, view: pastTick };
      outbox.push(entry);
      unacked.push(entry);
      if (unacked.length > MAX_UNACKED) unacked = unacked.slice(-MAX_UNACKED);
      // 묶음이 찼거나 멈췄으면 보낸다 (멈춘 입력을 오래 들고 있지 않게)
      if (outbox.length >= INPUT_BATCH || idle) sendOutbox();
    }
    emit(); // 판은 틱마다 한 틱 나아간다
  };

  if (opts.autoTick !== false) timer = setInterval(tick, tickMs);

  return {
    net: {
      /** 씬은 입력이 바뀔 때 알려 준다. 보내는 것은 틱마다 (tick) */
      send(input) {
        current = input ?? {};
        if (input && typeof input === "object") {
          for (const [k, v] of Object.entries(input)) if (v === true) pressed.add(k);
        }
      },
      onSnapshot(cb) {
        listeners.add(cb);
        if (last !== undefined) cb(last, base?.raw, pastState()); // 구독 즉시 지금 상태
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
      outbox = [];
      unacked = [];
      base = null;
      past.clear();
      decoded.clear();
      pastTick = undefined;
    },
  };
}

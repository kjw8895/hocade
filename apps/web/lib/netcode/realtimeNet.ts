// B형 멀티플레이 연결 (ARCHITECTURE §7, M4-2·M4-3·M4-4·M4-16, ADR-23·ADR-24).
// 씬은 GameSceneContext.net만 본다 — 혼자 플레이의 로컬 루프(lib/localLoop.ts)와 모양이 같아 씬 코드는 그대로다.
//   서버 snap → 가장 최근 것에서 판 전체를 지금 시점까지 rules.step으로 진행(예측) → 씬 (서버 상태도 같이, M4-19)
//   씬 입력    → 지금 입력으로 들고 있다가 틱마다 하나씩 만들어 2개씩 묶어 전송 (가만히 있으면 안 만든다)
//
// "지금 시점"은 서버 틱 번호로 잡는다: 지금 만든 내 입력을 서버가 쓸 틱 = 브라우저 틱 + offset.
// offset은 내 입력이 실제로 몇 틱 뒤에 쓰였는지(snap.ack가 바뀐 스냅샷의 틱 − 그 입력을 만든 브라우저 틱)를 재서
// 최근 LEAD_WINDOW개 중 가장 큰 값을 쓴다. 서버 시계를 추정하지 않는다
import { DEFAULT_TICK_RATE, INPUT_BATCH, isIdle } from "@hocade/shared";
import type { GameManifest, GameSceneContext, RealtimeRules } from "@hocade/shared";
import { latchButtons, predictWorld, type TickInput } from "./predict";

/** ack 안 된 입력을 이만큼만 들고 있는다 (서버가 오래 안 쓰면 오래된 것부터 버린다, 6초) */
const MAX_UNACKED = 120;
/** offset을 고를 때 보는 최근 측정 수 (SPEC Q60 임시값) */
export const LEAD_WINDOW = 10;
/**
 * 서버 상태에서 최대 몇 틱 앞까지 미리 계산하는가 (SPEC Q60 임시값, 20Hz면 0.6초).
 * 스냅샷이 끊기면(라운드 끝, 연결 끊김) 더 나아가지 않고 멈춘다
 */
export const MAX_AHEAD_TICKS = 12;

/** 서버 snap 메시지 중 넷코드가 쓰는 것 */
export interface SnapIn {
  tick: number;
  s: unknown;
  /** 참가자별로 서버가 쓴 마지막 입력 seq */
  ack?: Readonly<Record<string, number>>;
  /** 참가자별로 서버가 마지막으로 쓴 입력 (가만히 있는 사람은 없다) */
  in?: Readonly<Record<string, unknown>>;
}

export interface RealtimeNetOptions {
  rules: RealtimeRules;
  manifest: GameManifest;
  me: string;
  /** 서버로 input 메시지 보내기. 연결이 없으면 false를 돌려줘도 된다 */
  send(msg: { t: "input"; seq: number; i: unknown[] }): unknown;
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
  const listeners = new Set<(s: unknown, confirmed?: unknown) => void>();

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
    held: Readonly<Record<string, unknown>>;
    at: number;
  } | null = null;
  /** 내 입력이 몇 틱 뒤에 쓰였는지 (서버 틱 − 만든 브라우저 틱), 최근 것들 */
  let leads: number[] = [];
  let last: unknown;
  let timer: ReturnType<typeof setInterval> | undefined;

  const sendOutbox = () => {
    if (outbox.length === 0) return;
    send({ t: "input", seq: outbox[0]!.seq, i: outbox.map((e) => e.input) });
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

  /** 서버 상태에서 판 전체를 지금 시점까지 진행해 씬에 보낸다 */
  const emit = () => {
    if (!base) return;
    const ahead = Math.min(MAX_AHEAD_TICKS, Math.max(0, presentTick(base) - base.tick));
    const mine = unacked.map((e) => e.input);
    const predicted = predictWorld(
      rules,
      base.state,
      base.held,
      me,
      mine,
      ahead,
      !lastIdle,
      tickMs,
    );
    last = rules.encode(predicted);
    for (const cb of listeners) cb(last, base.raw);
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
      held: snap.in ?? {},
      at: localTick,
    };
    emit();
  };

  const tick = () => {
    localTick += 1;
    const input = latchButtons(current, pressed);
    pressed.clear();
    const idle = isIdle(input);
    if (idle && lastIdle) {
      sendOutbox(); // 남은 묶음은 바로
    } else {
      lastIdle = idle;
      const entry = { seq: ++seq, input, at: localTick };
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
        if (last !== undefined) cb(last, base?.raw); // 구독 즉시 지금 상태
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
    },
  };
}

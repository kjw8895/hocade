// B형 멀티플레이 연결 (ARCHITECTURE §7, M4-2·M4-3·M4-4, ADR-23).
// 씬은 GameSceneContext.net만 본다 — 혼자 플레이의 로컬 루프(lib/localLoop.ts)와 모양이 같아 씬 코드는 그대로다.
//   서버 snap → 버퍼(100ms 지연) → ack 이후 내 입력을 한 틱씩 재적용(예측) → 씬
//   씬 입력    → 지금 입력으로 들고 있다가 틱마다 하나씩 만들어 2개씩 묶어 전송 (가만히 있으면 안 만든다)
import { DEFAULT_TICK_RATE, INPUT_BATCH, RENDER_DELAY_MS } from "@hocade/shared";
import type { GameManifest, GameSceneContext, RealtimeRules } from "@hocade/shared";
import { createSnapshotBuffer, type SnapshotBuffer } from "./interpolate";
import { isIdle, latchButtons, replayUnacked, type TickInput } from "./predict";

/** ack 안 된 입력을 이만큼만 들고 있는다 (서버가 오래 안 쓰면 오래된 것부터 버린다, 6초) */
const MAX_UNACKED = 120;

export interface RealtimeNetOptions {
  rules: RealtimeRules;
  manifest: GameManifest;
  me: string;
  /** 서버로 input 메시지 보내기. 연결이 없으면 false를 돌려줘도 된다 */
  send(msg: { t: "input"; seq: number; i: unknown[] }): unknown;
  now?: () => number;
  /** 타이머(버퍼 꺼내기·틱마다 입력 만들기)를 건다. null이면 걸지 않는다 — 테스트는 flush·tick을 직접 부른다 */
  autoFlushMs?: number | null;
  renderDelayMs?: number;
}

export interface RealtimeNet {
  /** 씬에 넘기는 net */
  net: GameSceneContext["net"];
  /** 서버 snap 메시지를 넣는다 (React state를 거치지 않는다 — ARCHITECTURE §11.2). ack는 snap.ack */
  receive(tick: number, s: unknown, ack?: Readonly<Record<string, number>>): void;
  /** 버퍼에서 지금 내보낼 것을 꺼내 씬에 전달한다 (autoFlushMs가 null이면 직접 부른다) */
  flush(): void;
  /** 틱 하나: 지금 입력으로 입력 하나를 만들고 묶음이 차면 보낸다 (autoFlushMs가 null이면 직접 부른다) */
  tick(): void;
  /** 마지막으로 씬에 넘긴 스냅샷 (E2E·디버그용) */
  lastSnapshot(): unknown;
  dispose(): void;
}

export function createRealtimeNet(opts: RealtimeNetOptions): RealtimeNet {
  const { rules, manifest, me, send } = opts;
  const now = opts.now ?? (() => Date.now());
  const tickMs = 1000 / (manifest.tickRate ?? DEFAULT_TICK_RATE);
  // 틱 간격을 넘겨 스냅샷이 만들어진 시각을 틱 번호로 잡는다 (상대 보간이 도착 흔들림에 덜 흔들리게)
  const buffer: SnapshotBuffer = createSnapshotBuffer(
    opts.renderDelayMs ?? RENDER_DELAY_MS,
    undefined,
    tickMs,
  );
  const listeners = new Set<(s: unknown) => void>();

  /** 씬이 마지막으로 알려 준 입력 */
  let current: unknown = {};
  /** 지난 틱 이후 한 번이라도 눌린 버튼 */
  const pressed = new Set<string>();
  let seq = 0;
  /** 아직 보내지 않은 입력 */
  let outbox: TickInput[] = [];
  /** 보냈지만 서버가 아직 쓰지 않은(ack 전) 입력 */
  let unacked: TickInput[] = [];
  /** 직전 틱 입력이 가만히 있는 것이었나 (처음은 가만히) */
  let lastIdle = true;
  /** 예측의 바탕: 마지막으로 꺼낸 서버 스냅샷과 그 ack */
  let base: { state: unknown; ack: number | undefined } | null = null;
  let last: unknown;
  let timers: ReturnType<typeof setInterval>[] = [];

  const sendOutbox = () => {
    if (outbox.length === 0) return;
    send({ t: "input", seq: outbox[0]!.seq, i: outbox.map((e) => e.input) });
    outbox = [];
  };

  /** 서버 상태 위에 ack 이후 내 입력을 한 틱씩 다시 적용해 씬에 보낸다 */
  const emit = () => {
    if (!base) return;
    const predicted = replayUnacked(rules, base.state, me, unacked, base.ack, tickMs);
    last = rules.encode(predicted);
    for (const cb of listeners) cb(last);
  };

  const flush = () => {
    const due = buffer.due(now());
    const latest = due.at(-1);
    if (!latest) return;
    const ack = latest.ack?.[me];
    base = { state: rules.decode(latest.s), ack };
    // 서버가 쓴 입력은 더 들고 있을 필요가 없다
    if (ack !== undefined) unacked = unacked.filter((e) => e.seq > ack);
    emit();
  };

  const tick = () => {
    const input = latchButtons(current, pressed);
    pressed.clear();
    const idle = isIdle(input);
    if (idle && lastIdle) {
      sendOutbox(); // 남은 묶음은 바로
      return;
    }
    lastIdle = idle;
    const entry = { seq: ++seq, input };
    outbox.push(entry);
    unacked.push(entry);
    if (unacked.length > MAX_UNACKED) unacked = unacked.slice(-MAX_UNACKED);
    // 묶음이 찼거나 멈췄으면 보낸다 (멈춘 입력을 오래 들고 있지 않게)
    if (outbox.length >= INPUT_BATCH || idle) sendOutbox();
    emit(); // 내 캐릭터는 입력 틱마다 움직인다
  };

  if (opts.autoFlushMs !== null) {
    timers = [
      setInterval(flush, opts.autoFlushMs ?? Math.round(tickMs / 2)),
      setInterval(tick, tickMs),
    ];
  }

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
        if (last !== undefined) cb(last); // 구독 즉시 지금 상태
        return () => listeners.delete(cb);
      },
    },
    receive: (tick, s, ack) => buffer.push(tick, s, now(), ack),
    flush,
    tick,
    lastSnapshot: () => last,
    dispose() {
      for (const t of timers) clearInterval(t);
      timers = [];
      listeners.clear();
      buffer.clear();
      outbox = [];
      unacked = [];
      base = null;
    },
  };
}

// B형 멀티플레이 연결 (ARCHITECTURE §7, M4-2·M4-3·M4-4).
// 씬은 GameSceneContext.net만 본다 — 혼자 플레이의 로컬 루프(lib/localLoop.ts)와 모양이 같아 씬 코드는 그대로다.
//   서버 snap → 버퍼(100ms 지연) → 내 입력 재적용(예측) → 씬
//   씬 입력    → 바뀌었을 때만 {seq, input} 전송
import { DEFAULT_TICK_RATE, MAX_LATE_TICKS, RENDER_DELAY_MS } from "@hocade/shared";
import type { GameManifest, GameSceneContext, RealtimeRules } from "@hocade/shared";
import { createSnapshotBuffer, type SnapshotBuffer } from "./interpolate";
import { createInputLog, replayInput } from "./predict";

export interface RealtimeNetOptions {
  rules: RealtimeRules;
  manifest: GameManifest;
  me: string;
  /** 서버로 input 메시지 보내기. 연결이 없으면 false를 돌려줘도 된다 */
  send(msg: { t: "input"; seq: number; i: unknown; tick?: number }): unknown;
  now?: () => number;
  /** 버퍼에서 꺼낼 때마다 부르는 타이머 걸기 (기본 setInterval). 테스트는 수동으로 flush한다 */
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
  /** 마지막으로 씬에 넘긴 스냅샷 (E2E·디버그용) */
  lastSnapshot(): unknown;
  dispose(): void;
}

export function createRealtimeNet(opts: RealtimeNetOptions): RealtimeNet {
  const { rules, manifest, me, send } = opts;
  const now = opts.now ?? (() => Date.now());
  const tickMs = 1000 / (manifest.tickRate ?? DEFAULT_TICK_RATE);
  // 틱 간격을 넘겨 스냅샷이 만들어진 시각을 틱 번호로 잡는다 (도착 흔들림이 예측에 섞이지 않게)
  const buffer: SnapshotBuffer = createSnapshotBuffer(
    opts.renderDelayMs ?? RENDER_DELAY_MS,
    undefined,
    tickMs,
  );
  const log = createInputLog();
  const listeners = new Set<(s: unknown) => void>();

  let seq = 0;
  let lastSentKey: string | null = null;
  let last: unknown;
  let timer: ReturnType<typeof setInterval> | undefined;

  const flush = () => {
    const at = now();
    for (const pending of buffer.due(at)) {
      // 이 스냅샷이 서버에서 만들어진 시각(틱 번호로 잡음)부터 내보낼 예정 시각(dueAt)까지 내 입력을 다시 적용한다.
      // flush가 도는 순간(at)까지 예측하면 flush 타이머의 들쭉날쭉함만큼 예측량이 흔들리므로,
      // 틱 간격으로 고르게 놓인 dueAt까지만 한다 (늦어도 flush 간격 한 번)
      const madeAt = pending.madeAt;
      const entries = log.entries();
      const predicted = replayInput(
        rules,
        compensateUnacked(pending.tick, rules.decode(pending.s), pending.ack?.[me], entries),
        me,
        entries,
        madeAt,
        pending.dueAt,
        tickMs,
        pending.tick,
      );
      // 서버가 아직 반영하지 않은 입력과 반영된 마지막 입력은 남긴다: 다음 스냅샷의 보정에서
      // "아직 반영 안 된 입력"과 "그때까지 쓰던 입력"으로 쓴다. 시각만 보고 버리면 늦게 반영될 입력을 잃는다
      const ack = pending.ack?.[me];
      const acked = ack === undefined ? undefined : entries.findLast((e) => (e.seq ?? 0) <= ack);
      const unacked = ack === undefined ? undefined : entries.find((e) => (e.seq ?? 0) > ack);
      log.prune(Math.min(madeAt, acked?.at ?? madeAt, unacked?.at ?? madeAt));
      last = rules.encode(predicted);
      for (const cb of listeners) cb(last);
    }
  };

  /**
   * 서버가 아직 받지 못한(seq > ack) 내 입력을 이 스냅샷에 미리 반영한다. 서버는 그 입력이 도착하면
   * 정해 둔 첫 틱(from)부터 적용한 것처럼 이동을 되감아 맞추므로(room/realtimeRound.ts), 같은 보정을 해 두면
   * 나중에 온 스냅샷과 어긋나지 않는다 — 방향을 바꿀 때 "이전 방향으로 가다가 꺾이는" 모양이 없어진다 (ADR-22).
   * ack를 모르거나 게임에 compensate가 없으면 그대로
   */
  const compensateUnacked = (
    tick: number,
    state: unknown,
    ack: number | undefined,
    entries: readonly { input: unknown; seq?: number; from?: number }[],
  ): unknown => {
    if (ack === undefined || !rules.compensate) return state;
    let s = state;
    let before = entries.findLast((e) => (e.seq ?? 0) <= ack)?.input;
    for (const e of entries) {
      if (e.seq === undefined || e.seq <= ack) continue;
      if (e.from !== undefined && e.from <= tick) {
        const late = Math.min(tick - e.from + 1, MAX_LATE_TICKS);
        s = rules.compensate(s, me, before, e.input, late * tickMs);
      }
      before = e.input;
    }
    return s;
  };

  if (opts.autoFlushMs !== null) {
    timer = setInterval(flush, opts.autoFlushMs ?? Math.round(tickMs / 2));
  }

  return {
    net: {
      /** 입력은 **바뀌었을 때만** 보낸다 (ARCHITECTURE §7, 비용: 수신 메시지가 요청으로 과금된다) */
      send(input) {
        const key = JSON.stringify(input ?? null);
        if (key === lastSentKey) return;
        lastSentKey = key;
        const at = now();
        // 이 입력이 적용돼야 하는 첫 틱: 서버가 늦게 받아도 그 틱부터 적용한 것처럼 맞춘다 (ADR-22)
        const from = buffer.tickAfter(at);
        log.add(at, input, ++seq, from);
        send({ t: "input", seq, i: input, ...(from === undefined ? {} : { tick: from }) });
      },
      onSnapshot(cb) {
        listeners.add(cb);
        if (last !== undefined) cb(last); // 구독 즉시 지금 상태
        return () => listeners.delete(cb);
      },
    },
    receive: (tick, s, ack) => buffer.push(tick, s, now(), ack),
    flush,
    lastSnapshot: () => last,
    dispose() {
      if (timer !== undefined) clearInterval(timer);
      timer = undefined;
      listeners.clear();
      buffer.clear();
      log.clear();
    },
  };
}

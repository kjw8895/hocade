// B형 멀티플레이 연결 (ARCHITECTURE §7, M4-2·M4-3·M4-4).
// 씬은 GameSceneContext.net만 본다 — 혼자 플레이의 로컬 루프(lib/localLoop.ts)와 모양이 같아 씬 코드는 그대로다.
//   서버 snap → 버퍼(100ms 지연) → 내 입력 재적용(예측) → 씬
//   씬 입력    → 바뀌었을 때만 {seq, input} 전송
import { DEFAULT_TICK_RATE, RENDER_DELAY_MS } from "@hocade/shared";
import type { GameManifest, GameSceneContext, RealtimeRules } from "@hocade/shared";
import { createSnapshotBuffer, type SnapshotBuffer } from "./interpolate";
import { createInputLog, replayInput } from "./predict";

export interface RealtimeNetOptions {
  rules: RealtimeRules;
  manifest: GameManifest;
  me: string;
  /** 서버로 input 메시지 보내기. 연결이 없으면 false를 돌려줘도 된다 */
  send(msg: { t: "input"; seq: number; i: unknown }): unknown;
  now?: () => number;
  /** 버퍼에서 꺼낼 때마다 부르는 타이머 걸기 (기본 setInterval). 테스트는 수동으로 flush한다 */
  autoFlushMs?: number | null;
  renderDelayMs?: number;
}

export interface RealtimeNet {
  /** 씬에 넘기는 net */
  net: GameSceneContext["net"];
  /** 서버 snap 메시지를 넣는다 (React state를 거치지 않는다 — ARCHITECTURE §11.2) */
  receive(tick: number, s: unknown): void;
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
      const predicted = replayInput(
        rules,
        rules.decode(pending.s),
        me,
        log.entries(),
        madeAt,
        pending.dueAt,
        tickMs,
      );
      log.prune(madeAt);
      last = rules.encode(predicted);
      for (const cb of listeners) cb(last);
    }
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
        log.add(now(), input);
        send({ t: "input", seq: ++seq, i: input });
      },
      onSnapshot(cb) {
        listeners.add(cb);
        if (last !== undefined) cb(last); // 구독 즉시 지금 상태
        return () => listeners.delete(cb);
      },
    },
    receive: (tick, s) => buffer.push(tick, s, now()),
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

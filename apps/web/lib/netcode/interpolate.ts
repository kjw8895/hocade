// 스냅샷 버퍼와 보간 (ARCHITECTURE §7, M4-2).
// 서버는 틱마다 스냅샷을 보내지만 도착 간격은 고르지 않다. 그래서 받은 스냅샷을 바로 그리지 않고
// RENDER_DELAY_MS만큼 늦춰 내보낸다 — 씬은 늘 "두 스냅샷 사이"를 그리게 되어 끊기지 않는다.
// 게임 상태의 모양은 게임마다 다르므로 여기서는 값을 건드리지 않는다 (씬이 두 스냅샷을 보간한다)
//
// 스냅샷이 "언제 만들어졌는가"는 받은 시각이 아니라 **서버 틱 번호**로 잡는다. 서버 틱 타이머와 WebSocket 전달은
// 매번 수십 ms씩 흔들려서, 받은 시각을 기준으로 내 입력을 다시 적용(예측)하면 그만큼 위치가 멈칫하거나 튄다.
// 틱 번호 × 틱 간격을 내 시계로 옮기는 차이(offset)는 최근 받은 것들 중 가장 이른 값(= 가장 덜 늦게 온 것)으로 잡는다.
// 최근 것만 보므로 서버 틱이 조금씩 밀려도 따라간다
import { RENDER_DELAY_MS } from "@hocade/shared";

// 보간 계수(lerpFactor)와 지연 값은 씬도 같이 쓰므로 packages/shared/netcode.ts에 있다

export interface Pending {
  tick: number;
  s: unknown;
  /** 이 스냅샷이 서버에서 만들어진 시각 (내 시계 기준). 틱 번호로 잡아 도착 시각의 흔들림이 섞이지 않는다 */
  madeAt: number;
  /** 씬에 내보낼 시각 = madeAt + delayMs */
  dueAt: number;
  /** 참가자별로 이 스냅샷에 반영된 마지막 입력 seq (서버 snap.ack). 없으면 모름 */
  ack?: Readonly<Record<string, number>>;
}

export interface SnapshotBuffer {
  /** 서버 스냅샷 한 건. 이미 지나간 tick(재정렬·중복)은 버린다 */
  push(tick: number, s: unknown, now: number, ack?: Readonly<Record<string, number>>): void;
  /**
   * 내 시계로 local에 보낸 입력이 적용돼야 하는 첫 틱 = 만들어진 시각이 local보다 뒤인 첫 틱.
   * 브라우저 예측(replayInput: 걸음이 끝나기 직전의 입력)과 같은 기준이다. 아직 스냅샷이 없으면 undefined
   */
  tickAfter(local: number): number | undefined;
  /** now까지 내보낼 것들을 순서대로 꺼낸다 (꺼낸 것은 버퍼에서 사라진다) */
  due(now: number): Pending[];
  /** 쌓여 있는 개수 (테스트·디버그용) */
  size(): number;
  clear(): void;
}

/**
 * offset을 고를 때 보는 최근 스냅샷 수 (20Hz면 0.5초). 길면 도착 흔들림에 강하지만 서버 틱이 조금씩 밀릴 때
 * 그만큼 늦게 따라간다 (밀림 × 창 길이만큼 틱 시각을 이르게 잡아 입력에 적는 틱이 어긋난다)
 */
export const CLOCK_WINDOW = 10;

/**
 * maxQueued: 탭이 백그라운드로 갔다 오면 스냅샷이 잔뜩 밀려 있다. 그만큼 과거를 재생하면
 * 화면이 한참 뒤처지므로, 넘치면 오래된 것을 버리고 최신으로 건너뛴다.
 * tickMs: 서버 틱 간격. 주면 만들어진 시각을 틱 번호로 잡고, 없으면 받은 시각으로 본다
 */
export function createSnapshotBuffer(
  delayMs = RENDER_DELAY_MS,
  maxQueued = 20,
  tickMs?: number,
): SnapshotBuffer {
  let queue: Pending[] = [];
  let lastPushed = -1;
  let lastEmitted = -1;
  /** 최근 스냅샷마다 (받은 시각 - 틱 × 틱 간격). 가장 작은 값이 offset */
  let samples: number[] = [];

  /** 틱 번호로 잡은 만들어진 시각. 흔들림 없이 틱마다 tickMs씩 늘고, 받은 시각보다 늦지 않다 */
  const madeAtOf = (tick: number, now: number) => {
    if (!tickMs) return now;
    samples.push(now - tick * tickMs);
    if (samples.length > CLOCK_WINDOW) samples = samples.slice(-CLOCK_WINDOW);
    return Math.min(...samples) + tick * tickMs;
  };

  return {
    push(tick, s, now, ack) {
      if (tick <= lastPushed || tick <= lastEmitted) return; // 늦게 도착했거나 중복
      lastPushed = tick;
      const madeAt = madeAtOf(tick, now);
      queue.push({ tick, s, madeAt, dueAt: madeAt + delayMs, ...(ack ? { ack } : {}) });
      if (queue.length > maxQueued) queue = queue.slice(-1);
    },
    due(now) {
      const ready = queue.filter((p) => p.dueAt <= now);
      if (ready.length === 0) return [];
      queue = queue.filter((p) => p.dueAt > now);
      lastEmitted = ready[ready.length - 1]!.tick;
      return ready;
    },
    tickAfter(local) {
      if (!tickMs || samples.length === 0) return undefined;
      return Math.max(0, Math.floor((local - Math.min(...samples)) / tickMs) + 1);
    },
    size: () => queue.length,
    clear() {
      queue = [];
      lastPushed = -1;
      lastEmitted = -1;
      samples = []; // 라운드가 바뀌면 틱이 0부터 다시 시작한다
    },
  };
}

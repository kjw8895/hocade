// 스냅샷 버퍼와 보간 (ARCHITECTURE §7, M4-2).
// 서버는 틱마다 스냅샷을 보내지만 도착 간격은 고르지 않다. 그래서 받은 스냅샷을 바로 그리지 않고
// RENDER_DELAY_MS만큼 늦춰 내보낸다 — 씬은 늘 "두 스냅샷 사이"를 그리게 되어 끊기지 않는다.
// 게임 상태의 모양은 게임마다 다르므로 여기서는 값을 건드리지 않는다 (씬이 두 스냅샷을 보간한다)
import { RENDER_DELAY_MS } from "@hocade/shared";

// 보간 계수(lerpFactor)와 지연 값은 씬도 같이 쓰므로 packages/shared/netcode.ts에 있다

export interface Pending {
  tick: number;
  s: unknown;
  /** 씬에 내보낼 시각 = 받은 시각 + delayMs */
  dueAt: number;
}

export interface SnapshotBuffer {
  /** 서버 스냅샷 한 건. 이미 지나간 tick(재정렬·중복)은 버린다 */
  push(tick: number, s: unknown, now: number): void;
  /** now까지 내보낼 것들을 순서대로 꺼낸다 (꺼낸 것은 버퍼에서 사라진다) */
  due(now: number): Pending[];
  /** 쌓여 있는 개수 (테스트·디버그용) */
  size(): number;
  clear(): void;
}

/**
 * maxQueued: 탭이 백그라운드로 갔다 오면 스냅샷이 잔뜩 밀려 있다. 그만큼 과거를 재생하면
 * 화면이 한참 뒤처지므로, 넘치면 오래된 것을 버리고 최신으로 건너뛴다
 */
export function createSnapshotBuffer(delayMs = RENDER_DELAY_MS, maxQueued = 20): SnapshotBuffer {
  let queue: Pending[] = [];
  let lastPushed = -1;
  let lastEmitted = -1;

  return {
    push(tick, s, now) {
      if (tick <= lastPushed || tick <= lastEmitted) return; // 늦게 도착했거나 중복
      lastPushed = tick;
      queue.push({ tick, s, dueAt: now + delayMs });
      if (queue.length > maxQueued) queue = queue.slice(-1);
    },
    due(now) {
      const ready = queue.filter((p) => p.dueAt <= now);
      if (ready.length === 0) return [];
      queue = queue.filter((p) => p.dueAt > now);
      lastEmitted = ready[ready.length - 1]!.tick;
      return ready;
    },
    size: () => queue.length,
    clear() {
      queue = [];
      lastPushed = -1;
      lastEmitted = -1;
    },
  };
}

// 달리기 = 이동 2연타 (ARCHITECTURE §11.3). 키보드·터치를 합친 이동 값에 적용하므로 둘 다 같은 규칙이다.
// 서버는 틱(50ms)마다 최신 입력만 보므로 2연타를 놓치기 쉽다 → 프레임마다 입력을 보는 브라우저에서 판단한다.

/** 이동을 멈춘 뒤 이 시간 안에 다시 움직이면 2연타 (SPEC Q27) */
export const DOUBLE_TAP_MS = 250;
/** 2연타로 인정하는 두 방향 사이 최대 각도 (같은 방향만) */
export const DOUBLE_TAP_DEG = 45;
/** 달리던 중 이동이 이 시간 안에만 끊겼다 이어지면 방향과 상관없이 계속 달린다 (방향 전환 중 끊김 방지, SPEC Q27) */
export const RUN_GRACE_MS = 100;

export interface RunDetector {
  /** 이번 프레임의 이동 값과 시각(ms) → 달리기 중인지 */
  update(move: { x: number; y: number } | undefined, nowMs: number): boolean;
}

/**
 * 이동이 멈췄다가 DOUBLE_TAP_MS 안에 같은 방향(DOUBLE_TAP_DEG 이내)으로 다시 움직이면 달리기 시작.
 * 이동 중에는 방향을 바꿔도 계속 달린다. 이동이 멈추면(키를 모두 떼면, 조이스틱을 놓으면) 그 동안은 false이고,
 * RUN_GRACE_MS 안에 다시 움직이면(키를 바꿔 누르는 사이, 조이스틱이 중심을 지나는 사이) 어느 방향이든 다시 달린다.
 */
export function createRunDetector(): RunDetector {
  // 키보드 정방향 ↔ 대각선이 정확히 45°라 부동소수 오차로 빠지지 않게 조금 여유를 둔다
  const minCos = Math.cos((DOUBLE_TAP_DEG * Math.PI) / 180) - 1e-9;
  let lastDir: { x: number; y: number } | null = null;
  let stoppedAt: number | null = null;
  let moving = false;
  let running = false;
  /** 멈추기 직전에 달리고 있었는지 (유예 시간 안에 다시 움직이면 이어서 달림) */
  let wasRunning = false;

  return {
    update(move, nowMs) {
      const len = move ? Math.hypot(move.x, move.y) : 0;
      if (len === 0) {
        if (moving) {
          stoppedAt = nowMs;
          wasRunning = running;
        }
        moving = false;
        running = false;
        return false;
      }
      const dir = { x: move!.x / len, y: move!.y / len };
      if (!moving) {
        const since = stoppedAt === null ? Infinity : nowMs - stoppedAt;
        const resume = wasRunning && since <= RUN_GRACE_MS;
        const same = lastDir !== null && dir.x * lastDir.x + dir.y * lastDir.y >= minCos;
        running = resume || (since <= DOUBLE_TAP_MS && same);
      }
      moving = true;
      lastDir = dir;
      return running;
    },
  };
}

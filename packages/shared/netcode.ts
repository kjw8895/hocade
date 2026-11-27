// 넷코드 공용 계산 (ARCHITECTURE §7). 서버 스냅샷을 그리는 쪽이 모두 같은 규칙을 쓰도록 한 곳에 둔다:
// 게임 씬(packages/games/*/scene.ts), 웹 넷코드(apps/web/lib/netcode), 혼자 플레이 로컬 루프.
// Phaser·React·Cloudflare·DOM을 쓰지 않는 순수 함수만 둔다

/** 상대 캐릭터를 몇 ms 과거 시점으로 그릴지 (ARCHITECTURE §7) */
export const RENDER_DELAY_MS = 100;

/** 매니페스트에 tickRate가 없는 B형 게임의 기본 틱 (ARCHITECTURE §7) */
export const DEFAULT_TICK_RATE = 20;

/**
 * 늦게 도착한 입력을 되감아 맞출 수 있는 최대 틱 수 (ARCHITECTURE §7, ADR-22, SPEC Q58 임시값: 20Hz에서 150ms).
 * 서버(room/realtimeRound.ts)와 브라우저 예측(lib/netcode)이 같은 값을 쓴다. 이보다 늦으면 넘친 만큼은 이전 입력으로 움직인 채 남는다
 */
export const MAX_LATE_TICKS = 3;

/**
 * 두 스냅샷 사이 보간 계수 0~1.
 * `받은값 + (다음값 - 받은값) × lerpFactor(...)`로 프레임마다 부드럽게 그린다.
 *
 * - `emittedAt`: 지금 그리는 스냅샷을 받은 시각
 * - `tickMs`: 서버 틱 간격 (1000 / tickRate)
 *
 * 다음 스냅샷이 늦으면 1에서 멈춘다 (앞질러 가지 않는다). 시계가 뒤로 가도 0 아래로 내려가지 않는다
 */
export function lerpFactor(emittedAt: number, now: number, tickMs: number): number {
  if (!(tickMs > 0)) return 1;
  return Math.max(0, Math.min(1, (now - emittedAt) / tickMs));
}

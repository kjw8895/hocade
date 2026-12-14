// 넷코드 공용 계산 (ARCHITECTURE §7). 서버 스냅샷을 그리는 쪽이 모두 같은 규칙을 쓰도록 한 곳에 둔다:
// 게임 씬(packages/games/*/scene.ts), 웹 넷코드(apps/web/lib/netcode), 혼자 플레이 로컬 루프.
// Phaser·React·Cloudflare·DOM을 쓰지 않는 순수 함수만 둔다
import type {
  BoardRules,
  GameManifest,
  LaneActor,
  LaneEvent,
  LaneRules,
  PlayerId,
  PlayerSlot,
} from "./game";

/**
 * 공유 사건을 차례로 반영한 world (SPEC M5-50). 게임에 apply가 없거나 사건이 없으면 받은 world 그대로다.
 * 서버(laneRound)·브라우저 예측(laneNet·로컬 루프)·씬이 같은 함수로 무대를 맞춘다
 */
export function applyLaneEvents<World>(
  rules: Pick<LaneRules<unknown, World>, "apply">,
  world: World,
  events: readonly Pick<LaneEvent, "e">[] | undefined,
): World {
  if (!rules.apply || !events) return world;
  let w = world;
  for (const ev of events) w = rules.apply(w, ev.e);
  return w;
}

/**
 * 한 걸음(before → after)이 낸 공유 사건. 게임에 emit·apply가 둘 다 있을 때만 (없으면 undefined).
 * arriveStep은 남에게 효과가 생기는 첫 걸음 (`laneArriveStep`, SPEC M5-104)
 */
export function emitLaneEvent<World, Body>(
  rules: Pick<LaneRules<unknown, World, Body>, "emit" | "apply">,
  world: World,
  before: Body,
  after: Body,
  arriveStep: number,
): object | undefined {
  if (!rules.emit || !rules.apply) return undefined;
  return rules.emit(world, before, after, arriveStep);
}

/** lane world에 넘기는 참가자: 플레이 시작 때 자리에 있던 id를 정렬한 것. 서버와 브라우저가 같은 순서를 쓴다 (SPEC M5-104) */
export function laneParticipants(ids: Iterable<PlayerId>): PlayerId[] {
  return [...ids].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/**
 * 닿음 판정 사건 (SPEC M5-104, ADR-53). actor의 걸음 n 몸과 target의 걸음 m 몸으로 게임 touch를 돌린다.
 * 서버(주장 확정)·브라우저(주장 만들기·예측)·로컬 루프가 같은 함수를 쓴다. 아래면 사건이 없다 (undefined):
 * - 게임에 touch·apply가 없다, 자기 자신이다
 * - |n − m|이 검증 시간 상한(touchSteps, LANE_TOUCH_MAX_MS)을 넘는다 — 그보다 오래된 화면으로 넘기지 못한다
 * - touch가 던진다 (모양을 믿을 수 없는 몸)
 */
export function touchLaneEvent<World, Body>(
  rules: Pick<LaneRules<unknown, World, Body>, "touch" | "apply">,
  world: World,
  actor: LaneActor<Body> & { step: number },
  target: LaneActor<Body> & { step: number },
  arriveStep: number,
  timing: Pick<LaneTiming, "touchSteps">,
): object | undefined {
  if (!rules.touch || !rules.apply || actor.id === target.id) return undefined;
  if (!Number.isInteger(target.step) || Math.abs(actor.step - target.step) > timing.touchSteps) {
    return undefined;
  }
  try {
    return (
      rules.touch(
        world,
        { id: actor.id, body: actor.body },
        { id: target.id, body: target.body },
        arriveStep,
      ) ?? undefined
    );
  } catch {
    return undefined;
  }
}

/**
 * 남에게 생기는 효과의 첫 걸음 = 지금 흐른 걸음 + 앞섬 한도 + 1 (제한시간 걸음을 넘지 않는다, SPEC M5-104).
 * 사건을 만든 순간에는 누구도 이 걸음을 보냈을 수 없다 (흐른 걸음 + 앞섬 한도를 넘는 걸음은 서버가 버린다).
 * 브라우저 걸음 시계는 서버의 흐른 걸음을 내려받는 지연만큼 늦게 따라가므로, 사건이 브라우저에 닿기까지의 흔들림이
 * 앞섬 한도(0.5초)보다 작으면 받는 사람의 예측도 이 걸음에 닿기 전에 사건을 받는다 → 몸이 고쳐지지 않는다.
 * 서버는 흐른 걸음(시계)으로, 브라우저 예측은 내 걸음으로 잰다 (예측 사건의 이 값은 그리기에만 쓰고 서버 사건이 오면 바뀐다)
 */
export function laneArriveStep(
  elapsedSteps: number,
  timing: Pick<LaneTiming, "aheadSteps" | "maxSteps">,
): number {
  return Math.min(timing.maxSteps, elapsedSteps + timing.aheadSteps + 1);
}

/**
 * 판형 공유 판 (SPEC M5-85, ADR-48). 서버 boardRound는 공유 판이 바뀌면 모아 두었다가 이 간격으로 모두에게 보낸다
 * (바뀔 때만, 초당 20회 이하 — SPEC Q123). 보내는 메시지는 요청으로 과금되지 않는다 (INFRA §5)
 */
export const BOARD_SEND_MS = 50;

/** 공유 판을 쓰는 판형 규칙인가: shared·share가 둘 다 있을 때만 (둘 중 하나만 있으면 계약 위반, checkBoardContract) */
export function hasSharedBoard<Cfg, Board, Play, Shared>(
  rules: BoardRules<Cfg, Board, Play, Shared>,
): rules is BoardRules<Cfg, Board, Play, Shared> &
  Required<Pick<BoardRules<Cfg, Board, Play, Shared>, "shared" | "share">> {
  return typeof rules.shared === "function" && typeof rules.share === "function";
}

/**
 * 수 하나를 공유 판에 반영한다. 서버(boardRound)·브라우저 예측(boardNet)·혼자 플레이(localBoardLoop)가 같은 함수를 쓴다.
 * 게임 share가 던지면(모양을 믿을 수 없는 수) 공유 판을 그대로 둔다
 */
export function shareMove<Cfg, Board, Play, Shared>(
  rules: BoardRules<Cfg, Board, Play, Shared>,
  board: Board,
  shared: Shared,
  who: PlayerSlot,
  move: unknown,
  atMs: number,
  cfg: Cfg,
): Shared {
  if (!rules.share) return shared;
  try {
    return rules.share(board, shared, who, move, atMs, cfg);
  } catch {
    return shared;
  }
}

/** 매니페스트에 tickRate가 없는 실시간형 게임의 기본 틱 (ARCHITECTURE §7) */
export const DEFAULT_TICK_RATE = 20;

/**
 * 한 무대형 입력 흐름 (ARCHITECTURE §7, ADR-23·ADR-27, SPEC Q65).
 * 브라우저는 틱마다 입력 하나를 만들어 INPUT_BATCH개씩 묶어 보낸다(1이면 틱마다, 20Hz 틱이면 초당 20회).
 * 서버는 사람마다 줄에 쌓아 틱마다 하나씩 쓰고, 줄이 마르면 JITTER_TARGET개가 쌓일 때까지 기다렸다 다시 쓴다
 * (1이면 오는 대로 바로 쓴다. 네트워크가 흔들려 한 번 마르면 그만큼 줄에 여유가 생겨 다음 흔들림을 흡수한다).
 * 줄이 MAX_QUEUE를 넘으면 오래된 것부터 버린다 (빨리 보내도 빨라지지 않는다).
 * 2026-11-28 staging 측정에서 묶음 2·기다림 2는 입력이 서버에 쓰이기까지 왕복 외에 약 75ms를 더했다 (M4-20)
 */
export const INPUT_BATCH = 1;
export const JITTER_TARGET = 1;
export const MAX_QUEUE = 6;

/**
 * 찌르기 같은 판정을 몇 틱까지 되감는가 (lag compensation, SPEC Q67 임시값, 20Hz면 0.4초, M4-22).
 * 브라우저는 입력마다 그때 화면에 상대를 그리던 서버 틱(view)을 싣고, 서버는 그 입력을 쓰는 틱에서
 * lag = (틱 − view)를 구해 그 사람의 판정에서 상대를 lag틱 과거 상태로 본다 (RealtimeRules.step의 views).
 * 입력이 없는 틱은 마지막 lag를 그대로 쓴다. lag는 0~MAX_REWIND_TICKS로 자른다 — 크면 지연이 큰 상대에게
 * "피했는데 맞음"이 커진다
 */
export const MAX_REWIND_TICKS = 8;

/** lane 매니페스트에 snapshotRate가 없을 때의 스냅샷·입력 메시지 주기 (SPEC M5-52) */
export const DEFAULT_SNAPSHOT_RATE = 20;

/**
 * 각자 진행형(lane) 입력 한도 (SPEC Q71 임시값, ADR-31). 입력 하나 = 그 사람의 한 걸음이고, 가만히 있어도 걸음마다 만든다.
 * 걸음 주기와 상관없이 같은 뜻이 되도록 **시간**으로 둔다 (SPEC M5-52 — 처음에는 20Hz 기준 걸음 10·20이었다).
 * - LANE_MAX_AHEAD_MS: 실제 흐른 시간보다 이만큼 넘게 앞선 걸음은 버린다 (속도 조작 방지)
 * - LANE_MAX_BEHIND_MS: 이만큼 넘게 뒤처지면 서버가 입력 없음으로 채운다 (끊긴 사람).
 *   멈춰서 벌 수 있는 시간도 이것이 상한이다
 */
export const LANE_MAX_AHEAD_MS = 500;
export const LANE_MAX_BEHIND_MS = 1000;

/**
 * 닿음 판정의 검증 시간 상한 (SPEC Q138 임시값, M5-104, ADR-53). 넘긴 사람의 걸음 n과 그 화면에 보이던 받는 사람의 걸음 m이
 * 이보다 멀면 서버가 거절한다 — 받는 사람의 "피했는데 받음"이 이 안으로 묶인다. lane 상대 그리기 지연 D(대개 0.25~0.45초,
 * SPEC Q105)보다 길어야 보통 망에서 거절되지 않는다
 */
export const LANE_TOUCH_MAX_MS = 500;

/** lane 라운드의 시간 값. 서버(laneRound)·브라우저(laneNet·로컬 루프)가 같은 계산을 쓴다 */
export interface LaneTiming {
  /** 한 걸음 (ms) = 1000 / tickRate */
  stepMs: number;
  /** 스냅샷 간격 (ms) = 1000 / snapshotRate */
  snapMs: number;
  /** 메시지 하나에 평소 묶는 걸음 수 = tickRate / snapshotRate (최소 1) */
  stepsPerMessage: number;
  /** 제한시간의 걸음 수 */
  maxSteps: number;
  /** LANE_MAX_AHEAD_MS를 걸음으로 */
  aheadSteps: number;
  /** LANE_MAX_BEHIND_MS를 걸음으로 */
  behindSteps: number;
  /** LANE_TOUCH_MAX_MS를 걸음으로 */
  touchSteps: number;
}

export function laneTiming(
  manifest: Pick<GameManifest, "tickRate" | "snapshotRate" | "durationSec">,
): LaneTiming {
  const tickRate = manifest.tickRate ?? DEFAULT_TICK_RATE;
  const snapshotRate = Math.min(tickRate, manifest.snapshotRate ?? DEFAULT_SNAPSHOT_RATE);
  const stepMs = 1000 / tickRate;
  return {
    stepMs,
    snapMs: 1000 / snapshotRate,
    stepsPerMessage: Math.max(1, Math.round(tickRate / snapshotRate)),
    maxSteps: Math.round(manifest.durationSec * tickRate),
    aheadSteps: Math.round(LANE_MAX_AHEAD_MS / stepMs),
    behindSteps: Math.round(LANE_MAX_BEHIND_MS / stepMs),
    touchSteps: Math.round(LANE_TOUCH_MAX_MS / stepMs),
  };
}

/** 입력을 쓰는 틱(tick)과 그 입력의 view로 되감을 틱 수. view가 없으면 0 (서버·브라우저 예측 공용) */
export function rewindLag(tick: number, view: number | undefined): number {
  if (view === undefined || !Number.isFinite(view)) return 0;
  return Math.max(0, Math.min(MAX_REWIND_TICKS, Math.round(tick - view)));
}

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

/**
 * 가만히 있는 입력인지: 움직임(move·dirs·keys)도 눌린 버튼(값이 true인 키)도 없다.
 * 가만히 있는 동안에는 입력을 만들지 않는다 — 서버는 입력이 없으면 제자리라 결과가 같고 메시지가 0이다
 */
export function isIdle(input: unknown): boolean {
  if (input === null || typeof input !== "object") return true;
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (value === true) return false;
    if (key === "move") {
      const m = value as { x?: unknown; y?: unknown } | undefined;
      if ((typeof m?.x === "number" && m.x !== 0) || (typeof m?.y === "number" && m.y !== 0)) {
        return false;
      }
    }
    if (Array.isArray(value) && value.length > 0) return false;
  }
  return true;
}

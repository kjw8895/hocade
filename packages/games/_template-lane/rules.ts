// template-lane 규칙 (docs/GAMES.md). 결정적 순수 함수: 난수는 world의 Rng만, 시간은 dtMs만 쓴다.
// Math.random·Date.now·crypto 금지, Phaser·DOM import 금지 (ARCHITECTURE §4).
//
// 사람마다 진행 (ARCHITECTURE §5.3b, ADR-31): 모두 같은 무대를 받고 몸끼리 부딪히지 않는다.
// 서버는 사람마다 그 사람 입력 순서대로 step을 한 걸음씩 적용하고, 브라우저도 같은 step으로 내 몸을 예측한다.
//
// 뼈대 규칙: 위로 올라가 결승선(시드로 정한 높이)에 먼저 닿는 사람이 이긴다. 좌우는 무대 폭 안으로 자른다.
// World·Body·step·finished를 이 게임에 맞게 바꾼다. encode·decode는 스냅샷 왕복이 같아야 한다 (계약 테스트).
//
// 공유 사건 (선택, SPEC M5-50, ADR-36): 한 사람의 걸음이 **모두의 무대**를 바꾸는 게임(미로찾기의 벽 부수기)만
// `emit(world, before, after)`과 `apply(world, event)`을 둘 다 둔다. step은 무대를 바꾸지 않고 몸에 표시만 남기고
// (예: broke), emit이 그 표시를 사건으로 내면 서버가 모두의 무대에 apply한다. apply는 새 world를 돌려주고, 모양이
// 맞지 않는 사건은 무시한다. 씬은 스냅샷 events를 시드 world에 차례로 apply해 그린다 (applyLaneEvents). 예: packages/games/maze
import {
  rankByFinish,
  type LaneEntry,
  type LaneRules,
  type PlayerSlot,
  type RankEntry,
  type Rng,
  type StandardInput,
} from "@hocade/shared";
import { manifest } from "./manifest";

export interface TemplateLaneConfig {
  /** 무대 폭 (무대 단위, 가운데 0) */
  width: number;
  /** 결승선 높이 범위 */
  goal: { min: number; max: number };
  /** 초당 이동 거리 */
  speed: number;
}

export const CONFIGS = {
  normal: { width: 8, goal: { min: 20, max: 30 }, speed: 4 },
} as const satisfies Record<(typeof manifest.difficulties)[number], TemplateLaneConfig>;

export interface TemplateLaneWorld {
  width: number;
  goal: number;
}

export interface TemplateLaneBody {
  /** 색 (PlayerSlot.index) */
  index: number;
  x: number;
  y: number;
}

/** 클라이언트가 보낸 이동 값은 믿지 않는다: 숫자가 아니면 0, -1~1로 자른다 */
function axis(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0;
}

const TICK_MS = 1000 / (manifest.tickRate ?? 20);

export const rules = {
  config(difficulty: string): TemplateLaneConfig {
    return CONFIGS[difficulty as keyof typeof CONFIGS] ?? CONFIGS[manifest.defaultDifficulty];
  },

  world(rng: Rng, cfg: TemplateLaneConfig): TemplateLaneWorld {
    return { width: cfg.width, goal: rng.int(cfg.goal.min, cfg.goal.max) };
  },

  /** 모두 바닥(y 0)에서, 자리 순서대로 좌우로 벌려 선다 (부딪히지 않으므로 겹쳐도 된다) */
  start(world: TemplateLaneWorld, slot: PlayerSlot): TemplateLaneBody {
    const lanes = 4;
    const x = ((slot.index % lanes) / (lanes - 1) - 0.5) * world.width * 0.5;
    return { index: slot.index, x, y: 0 };
  },

  step(world: TemplateLaneWorld, body: TemplateLaneBody, input, dtMs: number): TemplateLaneBody {
    const m = (input as StandardInput | undefined)?.move;
    const move = (CONFIGS.normal.speed * dtMs) / 1000;
    const half = world.width / 2;
    return {
      index: body.index,
      x: Math.max(-half, Math.min(half, body.x + axis(m?.x) * move)),
      // 화면 아래 방향이 +y인 표준 입력이라 위로 가려면 move.y < 0
      y: Math.max(0, body.y - axis(m?.y) * move),
    };
  },

  finished(world: TemplateLaneWorld, body: TemplateLaneBody): boolean {
    return body.y >= world.goal;
  },

  /** 먼저 끝낸 순. 못 끝낸 사람은 공동 꼴찌 (0점) */
  ranking(entries: readonly LaneEntry<TemplateLaneBody>[]): RankEntry[] {
    return rankByFinish(entries, TICK_MS);
  },

  encode(body: TemplateLaneBody): object {
    return body;
  },

  /** 스냅샷은 네트워크에서 온 값이라 모양을 확인한다 */
  decode(data: unknown): TemplateLaneBody {
    const b = data as TemplateLaneBody;
    if (typeof b?.x !== "number" || typeof b.y !== "number" || typeof b.index !== "number") {
      throw new Error("template-lane: 잘못된 스냅샷");
    }
    return { index: b.index, x: b.x, y: b.y };
  },
} satisfies LaneRules<TemplateLaneConfig, TemplateLaneWorld, TemplateLaneBody, unknown>;

// 인내의 계단 규칙 (docs/GAMES.md "인내의 계단", SPEC Q72). 결정적 순수 함수: 난수는 world의 Rng만, 시간은 dtMs만 쓴다.
// Math.random·Date.now·crypto 금지, Phaser·DOM import 금지 (ARCHITECTURE §4).
//
// 사람마다 진행 (ARCHITECTURE §5.3b, ADR-31): 서버는 사람마다 그 사람 입력 순서대로 step을 한 걸음씩 적용하고,
// 브라우저도 같은 step으로 내 몸을 예측한다 — 같은 입력 순서 → 같은 몸이라 내 화면이 고쳐지지 않는다.
// 좌표는 여의봉 무대 칸, x는 가운데 0·오른쪽 +, y는 바닥 0·위 + (높이).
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

export interface PatienceStairsConfig {
  /** 무대 폭. 양옆은 벽 */
  width: number;
  /** 몸 반지름 (여의봉 캐릭터와 같다). 벽에 이만큼 떨어져 멈춘다 */
  radius: number;
  platforms: number;
  platformWidth: number;
  /** 발판이 놓이는 줄의 x (가운데·좌우) */
  columns: readonly number[];
  /** 바로 위 발판과의 높이 차 */
  gap: { min: number; max: number };
  /** 좌우 이동 (칸/초). 공중에서도 같다 */
  speed: number;
  /** 점프 높이 (칸, 고정) */
  jumpHeight: number;
  /** 중력 (칸/초²) */
  gravity: number;
  /** 낙하 최고 속도 (칸/초) */
  maxFall: number;
}

export const DEFAULT_CONFIG = {
  width: 8,
  radius: 0.4,
  platforms: 30,
  platformWidth: 1.6,
  columns: [-2.5, 0, 2.5],
  gap: { min: 1.4, max: 2.0 },
  speed: 4,
  jumpHeight: 2.6,
  gravity: 30,
  maxFall: 15,
} as const satisfies PatienceStairsConfig;

export const CONFIGS = {
  normal: DEFAULT_CONFIG,
} as const satisfies Record<(typeof manifest.difficulties)[number], PatienceStairsConfig>;

export interface Platform {
  /** 가운데 x */
  x: number;
  /** 윗면 높이 */
  y: number;
  /** 폭 */
  w: number;
}

export interface PatienceStairsWorld {
  width: number;
  /** 아래에서 위 순서. 마지막이 꼭대기 */
  platforms: Platform[];
}

/** 서 있는 곳: -1 바닥, 그 밖은 발판 번호 */
const FLOOR = -1;

export interface PatienceStairsBody {
  /** 색 (PlayerSlot.index) */
  index: number;
  x: number;
  /** 발 높이 */
  y: number;
  /** 세로 속도 (칸/초, 위 +) */
  vy: number;
  /** 서 있는 곳. 공중이면 null, 바닥 -1, 발판 번호 */
  on: number | null;
  /** 바라보는 방향 (1 오른쪽, -1 왼쪽). 씬이 그림을 뒤집는다 */
  facing: 1 | -1;
  /** 이번 걸음에 좌우로 움직였는지 (걷기 그림) */
  moving: boolean;
}

/** 점프 초속: 정점 높이 = v² / 2g */
export const jumpSpeed = (cfg: PatienceStairsConfig) => Math.sqrt(2 * cfg.gravity * cfg.jumpHeight);

/** 클라이언트가 보낸 이동 값은 믿지 않는다: 숫자가 아니면 0, -1~1로 자른다 */
function axis(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0;
}

const round2 = (v: number) => Math.round(v * 100) / 100;
const TICK_MS = 1000 / (manifest.tickRate ?? 20);
const C = DEFAULT_CONFIG;

/** x가 발판 위인가 (발 가운데가 발판 폭 안) */
const over = (p: Platform, x: number) => Math.abs(x - p.x) <= p.w / 2;

export const rules = {
  config(difficulty: string): PatienceStairsConfig {
    return CONFIGS[difficulty as keyof typeof CONFIGS] ?? CONFIGS[manifest.defaultDifficulty];
  },

  /**
   * 발판: 시드로 세 줄 중 하나에, 바로 위 발판과 높이 차 gap. 줄은 지금 줄이나 **바로 옆 줄**만 고른다 —
   * 양 끝 줄 사이(5칸)는 한 번 점프로 건널 수 없다 (공중 약 2.5칸)
   */
  world(rng: Rng, cfg: PatienceStairsConfig): PatienceStairsWorld {
    const platforms: Platform[] = [];
    let col = rng.int(0, cfg.columns.length - 1);
    let y = 0;
    for (let i = 0; i < cfg.platforms; i++) {
      if (i > 0) {
        const choices = [col - 1, col, col + 1].filter((c) => c >= 0 && c < cfg.columns.length);
        col = rng.pick(choices);
      }
      y = round2(y + cfg.gap.min + rng.next() * (cfg.gap.max - cfg.gap.min));
      platforms.push({ x: cfg.columns[col]!, y, w: cfg.platformWidth });
    }
    return { width: cfg.width, platforms };
  },

  /** 모두 바닥에서, 자리 순서대로 좌우로 벌려 선다 (부딪히지 않으므로 겹쳐도 된다) */
  start(
    world: PatienceStairsWorld,
    slot: PlayerSlot,
    cfg: PatienceStairsConfig,
  ): PatienceStairsBody {
    const half = world.width / 2 - cfg.radius;
    const lanes = 6;
    const x = round2(((slot.index % lanes) / (lanes - 1) - 0.5) * half * 1.6);
    return { index: slot.index, x, y: 0, vy: 0, on: FLOOR, facing: 1, moving: false };
  },

  /**
   * 한 걸음: 좌우 이동(공중에서도 같은 속도) → 점프(서 있고 점프 키가 눌려 있으면. 누르고 있으면 착지할 때마다 다시)
   * → 떨어지기. 발판은 위에서 내려올 때만 선다: 이번 걸음에 발이 지나간 구간 [새 높이, 이전 높이]에 윗면이 있는
   * 발판 중 가장 높은 것 — 빠르게 떨어져도 뚫고 지나가지 않는다. 아래에서는 뚫고 올라간다
   */
  step(
    world: PatienceStairsWorld,
    body: PatienceStairsBody,
    input,
    dtMs: number,
  ): PatienceStairsBody {
    const cfg = C;
    const i = input as StandardInput | undefined;
    const dt = dtMs / 1000;
    const mx = axis(i?.move?.x);
    const half = world.width / 2 - cfg.radius;
    const x = Math.max(-half, Math.min(half, body.x + mx * cfg.speed * dt));
    const facing: 1 | -1 = mx > 0 ? 1 : mx < 0 ? -1 : body.facing;
    const moving = x !== body.x;

    let on = body.on;
    let vy = body.vy;
    // 서 있던 발판 끝을 걸어 나가면 떨어진다
    if (on !== null && on !== FLOOR && !over(world.platforms[on]!, x)) on = null;
    if (on !== null && i?.action1 === true) {
      on = null;
      vy = jumpSpeed(cfg);
    }
    if (on !== null) return { ...body, x, vy: 0, on, facing, moving };

    // 한 걸음 동안의 평균 속도로 옮긴다: 정점이 점프 높이(2.6칸)와 같다 (속도를 먼저 줄이고 옮기면 v·dt/2만큼 낮아진다)
    const next = Math.max(-cfg.maxFall, vy - cfg.gravity * dt);
    const y = body.y + ((vy + next) / 2) * dt;
    vy = next;
    if (vy <= 0) {
      let land: number | null = null;
      world.platforms.forEach((p, k) => {
        if (
          p.y <= body.y &&
          p.y >= y &&
          over(p, x) &&
          (land === null || p.y > world.platforms[land]!.y)
        ) {
          land = k;
        }
      });
      if (land !== null) {
        return { ...body, x, y: world.platforms[land]!.y, vy: 0, on: land, facing, moving };
      }
      if (y <= 0) return { ...body, x, y: 0, vy: 0, on: FLOOR, facing, moving };
    }
    return { ...body, x, y, vy, on: null, facing, moving };
  },

  /** 꼭대기(마지막 발판)에 내려섰다 */
  finished(world: PatienceStairsWorld, body: PatienceStairsBody): boolean {
    return body.on === world.platforms.length - 1;
  },

  /** 꼭대기에 먼저 닿은 순. 못 오른 사람은 공동 꼴찌(0점, 화면은 순위만) — SPEC Q70 */
  ranking(entries: readonly LaneEntry<PatienceStairsBody>[]): RankEntry[] {
    return rankByFinish(entries, TICK_MS);
  },

  encode(body: PatienceStairsBody): object {
    return body;
  },

  /** 스냅샷은 네트워크에서 온 값이라 모양을 확인한다 */
  decode(data: unknown): PatienceStairsBody {
    const b = data as PatienceStairsBody;
    const num = (v: unknown) => typeof v === "number" && Number.isFinite(v);
    if (!num(b?.x) || !num(b.y) || !num(b.vy) || !num(b.index)) {
      throw new Error("patience-stairs: 잘못된 스냅샷");
    }
    return {
      index: b.index,
      x: b.x,
      y: b.y,
      vy: b.vy,
      on: num(b.on) ? b.on : null,
      facing: b.facing === -1 ? -1 : 1,
      moving: b.moving === true,
    };
  },
} satisfies LaneRules<PatienceStairsConfig, PatienceStairsWorld, PatienceStairsBody, unknown>;

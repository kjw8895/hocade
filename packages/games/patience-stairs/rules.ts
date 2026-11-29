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
  /** 발 걸침: 몸 가운데가 발판 폭 + 이만큼 안이면 서 있다 (몸 절반이 걸쳐 있는데 떨어지면 점프가 씹힌 것처럼 보인다) */
  foot: number;
  /** 걸어서 발판 끝을 떠난 뒤 이 걸음 수 동안은 점프할 수 있다 (떠나는 그 걸음 포함) */
  coyoteSteps: number;
  /** 바로 아래 발판과의 높이 차. 연달은 두 발판의 높이 차 합은 rise2Min 이상 (두 칸 건너 똑바로 뛰어 오르는 지름길 막기) */
  rise: { min: number; max: number };
  rise2Min: number;
  /** 끝에서 뛰었을 때 닿는 최대 거리보다 이만큼 가깝게 놓는다 (작을수록 끝에서 뛰어야 한다) */
  slack: { min: number; max: number };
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
  foot: 0.25,
  coyoteSteps: 2,
  rise: { min: 0.5, max: 0.9 },
  rise2Min: 1.4,
  slack: { min: 0.25, max: 0.4 },
  speed: 4,
  jumpHeight: 1.3,
  gravity: 60,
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
  /** 걸어서 발판을 떠난 뒤 남은 점프 가능 걸음 (0이면 못 뛴다) */
  coyote: number;
}

/** 점프 초속: 정점 높이 = v² / 2g */
export const jumpSpeed = (cfg: PatienceStairsConfig) => Math.sqrt(2 * cfg.gravity * cfg.jumpHeight);

/**
 * 뛰어서 rise만큼 높은 곳에 내려앉을 때까지 좌우로 가는 최대 거리 (계속 그쪽으로 누르고 있을 때).
 * 올라갔다 내려오며 그 높이를 지나는 시각 t = (v + √(v² − 2g·rise)) / g
 */
export function reach(cfg: PatienceStairsConfig, rise: number): number {
  const v = jumpSpeed(cfg);
  return (cfg.speed * (v + Math.sqrt(Math.max(0, v * v - 2 * cfg.gravity * rise)))) / cfg.gravity;
}

/** 클라이언트가 보낸 이동 값은 믿지 않는다: 숫자가 아니면 0, -1~1로 자른다 */
function axis(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0;
}

const round2 = (v: number) => Math.round(v * 100) / 100;
/** 발판 가운데가 갈 수 있는 x 한계 (발판이 벽 안에) */
const platformBound = (cfg: PatienceStairsConfig) => cfg.width / 2 - cfg.platformWidth / 2;
const TICK_MS = 1000 / (manifest.tickRate ?? 20);
const C = DEFAULT_CONFIG;

/** x에 서 있으면 발판에 걸치는가 (몸 가운데가 발판 폭 + 발 걸침 안) */
const over = (p: Platform, x: number) => Math.abs(x - p.x) <= p.w / 2 + C.foot;

export const rules = {
  config(difficulty: string): PatienceStairsConfig {
    return CONFIGS[difficulty as keyof typeof CONFIGS] ?? CONFIGS[manifest.defaultDifficulty];
  },

  /**
   * 발판: 바로 아래 발판에서 좌우 한쪽으로, **끝에서 뛰어야 겨우 닿는 거리**에 놓는다 (SPEC Q72, M5-34).
   * 가운데 사이 거리 = 끝에서 뛰어 닿는 최대 거리(reach) + 양쪽 발 걸침 포함 발판 폭 − 여유(slack).
   * 방향은 시드로, 벽에 막히면 반대쪽, 양쪽 다 막히면 넓은 쪽 벽에 붙인다 (그만큼 여유가 커지지만 slack 최대를 넘지 않는다).
   * 높이 차는 rise, 연달은 두 높이 차 합은 rise2Min 이상 — 점프 높이보다 커서 두 칸 위로 똑바로 뛰어 오를 수 없다.
   * 첫 발판은 바닥에서 똑바로 뛰어 오르도록 아무 x에나
   */
  world(rng: Rng, cfg: PatienceStairsConfig): PatienceStairsWorld {
    const platforms: Platform[] = [];
    const bound = platformBound(cfg);
    let prevRise = cfg.rise2Min; // 바닥 다음은 제한 없음
    for (let i = 0; i < cfg.platforms; i++) {
      const lo = Math.max(cfg.rise.min, cfg.rise2Min - prevRise);
      const rise = round2(lo + rng.next() * (cfg.rise.max - lo));
      prevRise = rise;
      const prev = platforms[i - 1];
      if (!prev) {
        platforms.push({ x: round2((rng.next() * 2 - 1) * bound), y: rise, w: cfg.platformWidth });
        continue;
      }
      const slack = cfg.slack.min + rng.next() * (cfg.slack.max - cfg.slack.min);
      const d = reach(cfg, rise) + cfg.platformWidth + 2 * cfg.foot - slack;
      const fits = (dir: number) => Math.abs(prev.x + dir * d) <= bound;
      let dir = rng.next() < 0.5 ? -1 : 1;
      if (!fits(dir)) dir = -dir;
      const x = fits(dir) ? prev.x + dir * d : prev.x > 0 ? -bound : bound;
      platforms.push({ x: round2(x), y: round2(prev.y + rise), w: cfg.platformWidth });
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
    return { index: slot.index, x, y: 0, vy: 0, on: FLOOR, facing: 1, moving: false, coyote: 0 };
  },

  /**
   * 한 걸음: 좌우 이동(공중에서도 같은 속도) → 점프(서 있거나 걸어서 떠난 지 coyoteSteps걸음 안이고 점프 키가
   * 눌려 있으면. 누르고 있으면 착지할 때마다 다시)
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
    let coyote = body.coyote;
    // 서 있던 발판 끝을 걸어 나가면 떨어진다. 떠나는 이 걸음부터 coyoteSteps걸음 동안은 아직 뛸 수 있다
    if (on !== null && on !== FLOOR && !over(world.platforms[on]!, x)) {
      on = null;
      coyote = cfg.coyoteSteps;
    }
    if ((on !== null || coyote > 0) && i?.action1 === true) {
      on = null;
      vy = jumpSpeed(cfg);
      coyote = 0;
    }
    if (on !== null) return { ...body, x, vy: 0, on, facing, moving, coyote: 0 };
    coyote = Math.max(0, coyote - 1);

    // 한 걸음 동안의 평균 속도로 옮긴다: 정점이 점프 높이와 같다 (속도를 먼저 줄이고 옮기면 v·dt/2만큼 낮아진다)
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
        return {
          ...body,
          x,
          y: world.platforms[land]!.y,
          vy: 0,
          on: land,
          facing,
          moving,
          coyote: 0,
        };
      }
      if (y <= 0) return { ...body, x, y: 0, vy: 0, on: FLOOR, facing, moving, coyote: 0 };
    }
    return { ...body, x, y, vy, on: null, facing, moving, coyote };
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
      coyote: num(b.coyote) ? Math.max(0, Math.min(C.coyoteSteps, Math.floor(b.coyote))) : 0,
    };
  },
} satisfies LaneRules<PatienceStairsConfig, PatienceStairsWorld, PatienceStairsBody, unknown>;

// 인내의 계단 규칙 (docs/GAMES.md "인내의 계단", SPEC Q72). 결정적 순수 함수: 난수는 world의 Rng만, 시간은 dtMs만 쓴다.
// Math.random·Date.now·crypto 금지, Phaser·DOM import 금지 (ARCHITECTURE §4).
//
// 사람마다 진행 (ARCHITECTURE §5.3b, ADR-31): 서버는 사람마다 그 사람 입력 순서대로 step을 한 걸음씩 적용하고,
// 브라우저도 같은 step으로 내 몸을 예측한다 — 같은 입력 순서 → 같은 몸이라 내 화면이 고쳐지지 않는다.
// 좌표는 무대 칸(1칸 = 120px, art.ts), x는 가운데 0·오른쪽 +, y는 바닥 0·위 + (높이).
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
  /** 몸 반지름. 벽에 이만큼 떨어져 멈춘다 */
  radius: number;
  platforms: number;
  platformWidth: number;
  /** 발 걸침: 몸 가운데가 발판 폭 + 이만큼 안이면 서 있다 (몸 절반이 걸쳐 있는데 떨어지면 점프가 씹힌 것처럼 보인다) */
  foot: number;
  /**
   * 걸어서 발판 끝을 떠난 뒤 이 시간(ms) 동안은 점프할 수 있다 (떠나는 그 걸음 포함). 걸음 길이와 상관없이 같도록
   * 시간으로 둔다 — 50ms 걸음 때는 2걸음이었다 (SPEC M5-52)
   */
  coyoteMs: number;
  /** 바로 아래 발판과의 높이 차. 연달은 두 발판의 높이 차 합은 rise2Min 이상 (두 칸 건너 똑바로 뛰어 오르는 지름길 막기) */
  rise: { min: number; max: number };
  rise2Min: number;
  /**
   * 끝에서 뛰었을 때 닿는 최대 거리보다 이만큼 가깝게 놓는다. **성공하는 위치의 폭이 곧 이 값이다** —
   * 작을수록 발판 끝에서 정확히 뛰어야 한다 (M5-38에서 0.25~0.4 → 0.6~0.8로 완화, 1~3걸음 → 3~5걸음)
   */
  slack: { min: number; max: number };
  /** 좌우 이동 (칸/초). 공중에서도 같다 */
  speed: number;
  /** 점프 높이 (칸, 고정) */
  jumpHeight: number;
  /** 중력 (칸/초²) */
  gravity: number;
  /** 낙하 최고 속도 (칸/초) */
  maxFall: number;
  /** 장애물 (M5-39, SPEC Q73) */
  obstacles: ObstacleConfig;
}

export interface ObstacleConfig {
  /** 이 발판 번호 구간에만 둔다 (from 이상 to 미만). 앞쪽은 조작을 익히는 구간 */
  from: number;
  to: number;
  /** 몇 발판마다 하나 */
  every: number;
  /** 충돌을 보는 몸 높이 (발 기준). 그림(약 1.2칸)보다 작게 잡아 억울한 피격을 줄인다 */
  hitHeight: number;
  /** 피격 때 밀려나는 힘: 수평 속도(칸/초), 수평 감속(칸/초²), 살짝 떠오르는 속도(칸/초) */
  knock: { speed: number; decay: number; up: number };
  /** 피격 뒤 무적 시간 (ms, 씬이 이 동안 반짝인다). 50ms 걸음 때는 10걸음이었다 (SPEC M5-52) */
  invulnMs: number;
  /**
   * 발판 위를 **끝에서 끝까지** 좌우로 왕복한다. 돌을 피해 반대쪽 끝으로 가거나 제자리 점프로 넘는다.
   * 절반만 돌게 하면 뛰는 자리가 늘 위험해 길이 막힌다 (M5-44 사용자 지적)
   */
  roller: { w: number; h: number; speed: number };
  /**
   * 발판의 **나가는 쪽 끝**에서 솟았다 사라진다. 내려갔을 때 끝으로 나가 뛴다.
   * 발이 발판 높이와 같아 조금만 솟아도 닿으므로 **단번에** 솟고 단번에 사라진다 — 천천히 솟으면 눈에
   * 보이기 전에 맞는다 (M5-41 사용자 지적). 대신 씬이 솟을 자리를 늘 표시하고 솟기 직전에 깜빡인다
   * 발판 위 공중에 두면 아래 발판에서 뛰는 사람까지 맞는다 (발판 간격 0.5~0.9칸 < 점프 1.3칸) — 발판 높이에만 둔다
   */
  riser: { w: number; h: number; period: number };
}

export const DEFAULT_CONFIG = {
  width: 8,
  radius: 0.4,
  platforms: 20,
  platformWidth: 1.6,
  foot: 0.1,
  coyoteMs: 100,
  rise: { min: 0.5, max: 0.9 },
  rise2Min: 1.4,
  slack: { min: 0.6, max: 0.8 },
  speed: 4,
  jumpHeight: 1.3,
  gravity: 60,
  maxFall: 15,
  obstacles: {
    from: 4,
    to: 17,
    every: 6,
    hitHeight: 0.7,
    knock: { speed: 6, decay: 10, up: 7 },
    invulnMs: 500,
    roller: { w: 0.3, h: 0.25, speed: 0.9 },
    riser: { w: 0.25, h: 0.6, period: 3 },
  },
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

/**
 * 장애물 (M5-39). 삼각파로 되풀이한다 — roller는 발판 위를 좌우로 오가고(넘어서 지나간다),
 * riser는 발판 나가는 쪽 끝에서 솟았다 사라진다(내려갈 때까지 기다렸다 나간다).
 * 위치는 **그 사람의 걸음 수**로 정한다 (obstacleBox): 서버 시계로 움직이면 브라우저가 예측하지 못해 내 캐릭터가 튄다
 */
export interface Obstacle {
  kind: "roller" | "riser";
  /** roller: 왕복 가운데 x·y. riser: 솟는 자리 x(발판 끝)와 **발판 높이** y */
  x: number;
  y: number;
  /** 반폭. roller는 반높이 h, riser는 다 솟았을 때 높이 h */
  w: number;
  h: number;
  /** roller의 좌우 왕복 반경 (riser는 0) */
  span: number;

  /** 한 번 오가는 데 걸리는 시간 (초) */
  period: number;
  /** 시작 위상 (0~1) */
  phase: number;
  /** 붙어 있는 발판 번호 (riser는 그 발판과 다음 발판 사이) */
  platform: number;
}

export interface PatienceStairsWorld {
  width: number;
  /** 아래에서 위 순서. 마지막이 꼭대기 */
  platforms: Platform[];
  obstacles: Obstacle[];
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
  /** 걸어서 발판을 떠난 뒤 남은 점프 가능 시간 (ms, 0이면 못 뛴다) */
  coyote: number;
  /** 이 사람의 걸음 수. 장애물 위치를 정한다 (서버·브라우저가 같은 값을 쓴다) */
  t: number;
  /** 피격 뒤 남은 무적 시간 (ms, 0이면 평소) */
  hit: number;
  /** 밀려나는 수평 속도 (칸/초, 오른쪽 +). 걸음마다 줄어든다 */
  kx: number;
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

/**
 * 장애물 놓기 (M5-39): from~to 발판에 every마다 하나씩, 시드로 roller(발판 위 좌우 왕복)와
 * riser(나가는 쪽 끝에서 솟음)를 반반 고른다. 둘 다 **그 발판 높이**에만 있다 — 아래 발판에서 뛰는 사람을
 * 때리지 않게 (발판 간격보다 점프가 높아 발판 위 공중은 아래 사람의 길이다)
 */
function makeObstacles(rng: Rng, cfg: PatienceStairsConfig, platforms: Platform[]): Obstacle[] {
  const c = cfg.obstacles;
  const list: Obstacle[] = [];
  // 발판마다 **피할 수 있는** 장애물을 고른다 (M5-42 사용자 지적): 가로질러 가야 하는 발판에 돌을 두면
  // 길이 막혀 피할 수 없다 → 기둥. 꺾이는 발판은 올라온 끝에서 바로 다시 뛰므로 기둥을 못 두고 → 돌
  for (let k = c.from; k < Math.min(c.to, platforms.length - 1); k += c.every) {
    const p = platforms[k]!;
    const q = platforms[k + 1]!;
    const phase = round2(rng.next());
    const dir = Math.sign(q.x - p.x);
    /** 계단이 이 발판에서 꺾이지 않는다 = 발판을 **가로질러 가야 한다** */
    const straight = dir === Math.sign(p.x - platforms[k - 1]!.x);
    if (!straight) {
      // 꺾이는 발판: 올라온 쪽 끝에 내려서 그 자리에서 다시 뛴다. (기둥을 두면 올라오는 머리에 부딪힌다 — M5-41)
      // 돌은 발판 끝에서 끝까지 왕복한다 — 어느 순간에도 반대쪽 끝이 비어 있어 피하거나 넘을 수 있다
      const span = round2(p.w / 2 - c.roller.w);
      list.push({
        kind: "roller",
        platform: k,
        x: p.x,
        y: round2(p.y + c.roller.h),
        w: c.roller.w,
        h: c.roller.h,
        span,
        period: round2((4 * span) / c.roller.speed),
        phase,
      });
    } else {
      // 가로질러 가야 하는 발판: 돌을 두면 지나갈 길이 막혀 피할 수 없다 (사용자 지적). 기둥은 나가는 쪽
      // 끝에만 있어 가로지르는 길을 막지 않는다 — 끝에서 내려갈 때까지 기다렸다 뛴다
      list.push({
        kind: "riser",
        platform: k,
        // 발판 끝에서 기둥 반폭만큼 안쪽 — 기둥이 발판 위에 온전히 선다 (끝에 걸치면 허공에 뜬 것처럼 보인다)
        x: round2(p.x + dir * (p.w / 2 - c.riser.w)),
        y: p.y,
        w: c.riser.w,
        h: c.riser.h,
        span: 0,
        period: c.riser.period,
        phase,
      });
    }
  }
  return list;
}

/** 왕복 삼각파: 위상 u에서 −1 → 1 → −1 */
function tri(u: number): number {
  const z = (((u % 1) + 1) % 1) * 2;
  return z < 1 ? z * 2 - 1 : 3 - z * 2;
}

/**
 * 걸음 t에서 장애물이 차지하는 칸 (x 가운데·반폭, 아래·위 높이). **그 사람의 걸음 수**로 정하므로
 * 서버 판정과 브라우저 예측이 같다 (ADR-31). 사람마다 걸음 수가 ±1초 안에서 다르므로 상대 화면과는
 * 위상이 조금 어긋날 수 있다 (SPEC Q73)
 */
export function obstacleBox(
  o: Obstacle,
  t: number,
  dtMs: number,
): { x: number; w: number; y0: number; y1: number } {
  const u = o.period > 0 ? o.phase + (t * dtMs) / 1000 / o.period : o.phase;
  const d = tri(u);
  if (o.kind === "roller") {
    return { x: o.x + d * o.span, w: o.w, y0: o.y - o.h, y1: o.y + o.h };
  }
  // 있거나 없거나 둘 중 하나다 (주기의 절반씩). 중간 높이를 두면 눈에 안 보이는 얇은 상태에서 맞는다 (M5-41)
  return { x: o.x, w: o.w, y0: o.y, y1: o.y + (d > 0 ? o.h : 0) };
}

/**
 * 장애물을 그릴 걸음 (씬 전용, 판정에는 쓰지 않는다). 평소에는 몸의 걸음 t 그대로다. 꼭대기에 내려서면 걸음이
 * 더 진행되지 않아(laneNet·로컬 루프는 끝난 몸을 멈춘다) 내 화면의 장애물이 멈추므로, 내려선 뒤 흐른 화면 시간
 * finishedForMs만큼 걸음을 더해 계속 움직이게 한다 (SPEC M5-78). 내려서지 않았으면 finishedForMs는 null
 */
export function obstacleDrawStep(t: number, finishedForMs: number | null, dtMs: number): number {
  return finishedForMs === null ? t : t + Math.max(0, finishedForMs) / dtMs;
}

/** 몸이 장애물에 닿았는가 (몸은 x 반지름 radius, 발에서 hitHeight까지) */
function touches(
  box: { x: number; w: number; y0: number; y1: number },
  body: { x: number; y: number },
  cfg: PatienceStairsConfig,
): boolean {
  // 높이 0인 상자(숨은 기둥)는 없는 것이다. 이 줄이 없으면 발판 밑에서 뛰어 올라와 머리가 그 높이에 닿을 때
  // 기둥이 숨어 있는데도 맞는다 (M5-41 사용자 지적)
  if (box.y1 <= box.y0) return false;
  return (
    Math.abs(body.x - box.x) < box.w + cfg.radius &&
    body.y < box.y1 &&
    body.y + cfg.obstacles.hitHeight > box.y0
  );
}

/** 클라이언트가 보낸 이동 값은 믿지 않는다: 숫자가 아니면 0, -1~1로 자른다 */
function axis(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0;
}

const round2 = (v: number) => Math.round(v * 100) / 100;
/**
 * 발판 가운데가 갈 수 있는 x 한계. **발판 끝까지 설 수 있는** 자리에만 놓는다 — 몸은 벽에서 radius만큼
 * 떨어져 멈추므로, 발판을 벽에 붙이면 바깥쪽에 못 서서 돌을 피할 자리가 사라진다 (M5-42 사용자 지적)
 */
const platformBound = (cfg: PatienceStairsConfig) =>
  cfg.width / 2 - cfg.radius - (cfg.platformWidth / 2 + cfg.foot);
const TICK_MS = 1000 / (manifest.tickRate ?? 20);
const C = DEFAULT_CONFIG;
const K = C.obstacles.knock;

/**
 * 남은 시간(ms)을 한 걸음만큼 줄인다. 소수 걸음(1000/60)을 거듭 빼면 0 대신 1e-14 같은 값이 남아 한 걸음 더 가므로
 * 아주 작은 값은 0으로 본다
 */
const countDown = (left: number, dtMs: number) => (left - dtMs > 1e-6 ? left - dtMs : 0);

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
   * 첫 발판은 바닥에서 똑바로 뛰어 오르도록 아무 x에나.
   * 장애물은 발판을 다 놓은 뒤 makeObstacles가 얹는다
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
    return { width: cfg.width, platforms, obstacles: makeObstacles(rng, cfg, platforms) };
  },

  /**
   * 모두 바닥 가운데에서 똑같이 시작한다 (사용자 결정, M5-36). 첫 발판 x는 시드로 정해지므로 자리마다 벌려 세우면
   * 누구는 발판 아래에서, 누구는 멀리서 시작해 불공평했다. 부딪히지 않는 게임이라 겹쳐 서도 된다
   */
  start(_world: PatienceStairsWorld, slot: PlayerSlot): PatienceStairsBody {
    return {
      index: slot.index,
      x: 0,
      y: 0,
      vy: 0,
      on: FLOOR,
      facing: 1,
      moving: false,
      coyote: 0,
      t: 0,
      hit: 0,
      kx: 0,
    };
  },

  /**
   * 한 걸음: 좌우 이동(공중에서도 같은 속도) → 점프(서 있거나 걸어서 떠난 지 coyoteMs 안이고 점프 키가
   * 눌려 있으면. 누르고 있으면 착지할 때마다 다시)
   * → 떨어지기 → 장애물 판정.
   * 발판은 위에서 내려올 때만 선다: 이번 걸음에 발이 지나간 구간 [새 높이, 이전 높이]에 윗면이 있는
   * 발판 중 가장 높은 것 — 빠르게 떨어져도 뚫고 지나가지 않는다. 아래에서는 뚫고 올라간다.
   * 장애물에 닿으면(무적이 아닐 때) 반대쪽으로 밀리며(kx) 살짝 뜬다 — 밀려서 발판 끝을 벗어나면 그대로
   * 떨어진다. 밀림은 걸음마다 줄고, invulnMs 동안 무적이다 (M5-39, 사용자 결정: 물리대로)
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
    const t = body.t + 1;
    const hitCfg = cfg.obstacles;
    let hit = countDown(body.hit, dtMs);

    const mx = axis(i?.move?.x);
    const half = world.width / 2 - cfg.radius;
    // 밀려나는 속도는 걸음마다 줄어든다 (마찰). 조작과 더해져 옆으로 쓸려 간다
    let kx = body.kx;
    const x = Math.max(-half, Math.min(half, body.x + (mx * cfg.speed + kx) * dt));
    kx = Math.sign(kx) * Math.max(0, Math.abs(kx) - hitCfg.knock.decay * dt);
    const facing: 1 | -1 = mx > 0 ? 1 : mx < 0 ? -1 : body.facing;
    const moving = x !== body.x;

    let on = body.on;
    let vy = body.vy;
    let coyote = body.coyote;
    let y = body.y;

    // 서 있던 발판 끝을 (걸어서든 밀려서든) 벗어나면 떨어진다. 그 걸음부터 coyoteMs 동안은 아직 뛸 수 있다
    if (on !== null && on !== FLOOR && !over(world.platforms[on]!, x)) {
      on = null;
      coyote = cfg.coyoteMs;
    }
    if ((on !== null || coyote > 0) && i?.action1 === true) {
      on = null;
      vy = jumpSpeed(cfg);
      coyote = 0;
    }

    if (on !== null) {
      vy = 0;
      coyote = 0;
    } else {
      coyote = countDown(coyote, dtMs);
      // 한 걸음 동안의 평균 속도로 옮긴다: 정점이 점프 높이와 같다 (속도를 먼저 줄이고 옮기면 v·dt/2만큼 낮아진다)
      const next = Math.max(-cfg.maxFall, vy - cfg.gravity * dt);
      y = body.y + ((vy + next) / 2) * dt;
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
          y = world.platforms[land]!.y;
          vy = 0;
          on = land;
          coyote = 0;
        } else if (y <= 0) {
          y = 0;
          vy = 0;
          on = FLOOR;
          coyote = 0;
        }
      }
    }

    // 장애물에 닿으면(무적이 아닐 때) 닿은 반대쪽으로 밀리며 살짝 뜬다 — 발판 끝 쪽이면 그대로 떨어진다 (M5-39)
    if (hit === 0) {
      for (const o of world.obstacles) {
        const box = obstacleBox(o, t, dtMs);
        if (!touches(box, { x, y }, cfg)) continue;
        hit = hitCfg.invulnMs;
        const away = x === box.x ? (o.kind === "roller" ? 1 : 0) : Math.sign(x - box.x);
        kx = away * hitCfg.knock.speed;
        vy = hitCfg.knock.up;
        on = null;
        coyote = 0;
        break;
      }
    }

    return { index: body.index, x, y, vy, on, facing, moving, coyote, t, hit, kx };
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
      coyote: num(b.coyote) ? Math.max(0, Math.min(C.coyoteMs, b.coyote)) : 0,
      t: num(b.t) ? Math.max(0, Math.floor(b.t)) : 0,
      hit: num(b.hit) ? Math.max(0, Math.min(C.obstacles.invulnMs, b.hit)) : 0,
      kx: num(b.kx) ? Math.max(-K.speed, Math.min(K.speed, b.kx)) : 0,
    };
  },
} satisfies LaneRules<PatienceStairsConfig, PatienceStairsWorld, PatienceStairsBody, unknown>;

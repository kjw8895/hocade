// 폭탄 돌리기 시제품 규칙 (SPEC M5-104, ADR-53. 값은 Q137, 게임 작업 M5-102가 이어받는다).
// 꼴찌를 정하는 게임: 폭탄은 하나뿐이고, 터질 때 든 사람이 꼴찌, 나머지는 공동 1등 (2026-12-12 사용자 결정).
// 결정적 순수 함수: 난수는 world의 Rng만, 시간은 걸음 수만 쓴다. Phaser·DOM import 금지 (ARCHITECTURE §4).
//
// 각자 진행형 (ARCHITECTURE §5.3b): 몸은 사람마다 그 사람 입력 순서대로 걷고 몸끼리 부딪히지 않는다.
// 폭탄은 무대(world)에 있다. 바뀌는 길은 사건 둘뿐이다.
//   넘김(touch) → 폭탄 든 사람이 자기 화면에서 상대 몸에 닿으면 넘긴다. 서버가 같은 두 몸으로 다시 판정한다 (ADR-53).
//                 넘긴 사람은 그다음 걸음부터 폭탄이 없고, 받는 사람은 도착 걸음(arrive)부터 든다 → 받는 사람의 예측이 고쳐지지 않는다.
//                 그 사이가 날아가는 시간이다. 남은 시간은 넘긴 걸음 기준 남은 걸음 − 비행 걸음을 도착 걸음에 이어 붙인다.
//                 폭탄이 하나라 넘길 수 있는 사람도 한 명뿐이어서, 두 넘김이 다투는 일이 없다 (SPEC Q139)
//   폭발(emit)  → 든 사람의 걸음 시계로 남은 걸음이 다 되면 그 걸음에 터지고(body.out) 사건을 낸다.
//                 나머지 사람은 사건의 도착 걸음에 끝난다 (그 전에 끝나면 앞서 예측한 몸이 뒤로 돌아간다, SPEC M5-104 시뮬레이션)
// 몸의 걸음 수 n이 그 사람의 시계다. 폭탄을 드는지는 world.bomb과 n으로 걸음마다 정한다 (holdingAt)
import {
  type LaneActor,
  type LaneEntry,
  type LaneRules,
  type PlayerId,
  type PlayerSlot,
  type RankEntry,
  type Rng,
  type StandardInput,
} from "@hocade/shared";
import { manifest } from "./manifest";

/** 걸음 길이 (ms) */
export const STEP_MS = 1000 / manifest.tickRate;
const steps = (ms: number) => Math.round(ms / STEP_MS);

/** SPEC Q137 */
export const BOMB = {
  /** 폭탄이 터지기까지 (든 사람의 걸음, 30초 고정) */
  fuseSteps: steps(30_000),
  /** 남은 시간이 이만큼 이하면 화면에서 가린다 (10초, 그리기에만 쓴다) */
  hideSteps: steps(10_000),
  /** 받은 뒤 이만큼은 준 사람에게 되넘기지 못한다 */
  noReturnSteps: steps(800),
  /** 날아가는 시간. 남은 시간이 이보다 짧으면 넘기지 못한다 */
  flightSteps: steps(500),
  /** 폭탄 든 사람 속도 배율 */
  holderSpeed: 1.15,
} as const;

export interface BombPassConfig {
  /** 무대 크기 (무대 단위, 가운데 0) */
  width: number;
  height: number;
  /** 초당 이동 거리 */
  speed: number;
}

export const CONFIGS = {
  normal: { width: 9, height: 14, speed: 4 },
} as const satisfies Record<(typeof manifest.difficulties)[number], BombPassConfig>;

/** 몸 반지름과 닿는 거리 (중심 사이). 닿는 거리는 두 몸이 살짝 겹치기 전부터 */
export const BODY_RADIUS = 0.45;
export const TOUCH_DIST = BODY_RADIUS * 2 + 0.1;

export interface Bomb {
  holder: PlayerId;
  /** 넘겨준 사람과 그 사람이 넘긴 걸음 (처음에는 없다) */
  giver?: PlayerId;
  passStep?: number;
  /** holder가 이 걸음부터 든다 (holder의 걸음 시계) */
  since: number;
  /** holder의 이 걸음에 터진다 */
  fuseEnd: number;
}

export interface BombPassWorld {
  width: number;
  height: number;
  speed: number;
  /** 참가자 (id 순서, laneParticipants) */
  players: PlayerId[];
  /** 폭탄 (터지면 null, 참가자가 없으면 처음부터 null) */
  bomb: Bomb | null;
  /** 폭발: 터진 사람, 그 사람의 걸음, 나머지가 끝나는 도착 걸음 */
  boom: { id: PlayerId; step: number; arrive: number } | null;
}

export interface BombPassBody {
  id: PlayerId;
  /** 색 (PlayerSlot.index) */
  index: number;
  x: number;
  y: number;
  /** 걸음 수 (이 사람의 시계) */
  n: number;
  /** 이 걸음에 폭탄을 들었다 */
  hold: boolean;
  /** 터진 걸음 */
  out: number | null;
  /** 바라보는 쪽 (그리기용, 판정에 쓰지 않는다. 미로탈출과 같다) */
  facing: -1 | 1;
  /** 이 걸음에 움직였다 (그리기용: 걷기 그림) */
  moving: boolean;
}

export type BombPassEvent =
  | { t: "pass"; from: PlayerId; to: PlayerId; step: number; arrive: number; fuseEnd: number }
  | { t: "boom"; id: PlayerId; step: number; arrive: number };

/** 클라이언트가 보낸 이동 값은 믿지 않는다: 숫자가 아니면 0, -1~1로 자른다 */
function axis(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0;
}
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isInt = (v: unknown): v is number => Number.isInteger(v);
const isId = (v: unknown): v is string => typeof v === "string" && v.length > 0;

/** id가 걸음 n에 폭탄을 들었으면 그 폭탄 (넘겨받는 중이면 도착 걸음 전에는 없다) */
export function holdingAt(world: BombPassWorld, id: PlayerId, n: number): Bomb | undefined {
  const b = world.bomb;
  return b && b.holder === id && n >= b.since ? b : undefined;
}

const TICK_MS = STEP_MS;

export const rules = {
  config(difficulty: string): BombPassConfig {
    return CONFIGS[difficulty as keyof typeof CONFIGS] ?? CONFIGS[manifest.defaultDifficulty];
  },

  /** 처음 든 사람은 시드로 무작위, 걸음 0부터 든다 */
  world(rng: Rng, cfg: BombPassConfig, players: readonly PlayerId[] = []): BombPassWorld {
    return {
      width: cfg.width,
      height: cfg.height,
      speed: cfg.speed,
      players: [...players],
      bomb:
        players.length > 0
          ? { holder: rng.pick(players), since: 0, fuseEnd: BOMB.fuseSteps }
          : null,
      boom: null,
    };
  },

  /** 참가자 순서대로 무대 가운데 둘레에 선다 */
  start(world: BombPassWorld, slot: PlayerSlot): BombPassBody {
    const i = world.players.indexOf(slot.id);
    const turn = i >= 0 ? i / Math.max(1, world.players.length) : slot.index / 12;
    const r = Math.min(world.width, world.height) * 0.35;
    return {
      id: slot.id,
      index: slot.index,
      x: r * Math.sin(turn * 2 * Math.PI),
      y: -r * Math.cos(turn * 2 * Math.PI),
      n: 0,
      hold: holdingAt(world, slot.id, 0) !== undefined,
      out: null,
      facing: 1,
      moving: false,
    };
  },

  step(world: BombPassWorld, body: BombPassBody, input, dtMs: number): BombPassBody {
    const n = body.n + 1;
    if (body.out !== null) return { ...body, n, hold: false, moving: false };
    const bomb = holdingAt(world, body.id, n);
    const m = (input as StandardInput | undefined)?.move;
    const move = (world.speed * (bomb ? BOMB.holderSpeed : 1) * dtMs) / 1000;
    const hw = world.width / 2 - BODY_RADIUS;
    const hh = world.height / 2 - BODY_RADIUS;
    const mx = axis(m?.x);
    const my = axis(m?.y);
    return {
      id: body.id,
      index: body.index,
      x: Math.max(-hw, Math.min(hw, body.x + mx * move)),
      y: Math.max(-hh, Math.min(hh, body.y + my * move)),
      n,
      hold: bomb !== undefined,
      out: bomb && n >= bomb.fuseEnd ? n : null,
      facing: mx === 0 ? body.facing : mx < 0 ? -1 : 1,
      moving: mx !== 0 || my !== 0,
    };
  },

  /** 터졌거나, 남이 터진 폭발의 도착 걸음에 이르렀다 */
  finished(world: BombPassWorld, body: BombPassBody): boolean {
    return body.out !== null || (world.boom !== null && body.n >= world.boom.arrive);
  },

  /**
   * 터진 사람이 꼴찌, 나머지는 공동 1등. 터지지 않고 제한시간이 끝나면 그때 든 사람이 꼴찌 (Q137).
   * value는 버틴 시간(ms)
   */
  ranking(entries: readonly LaneEntry<BombPassBody>[]): RankEntry[] {
    const boomed = entries.some((e) => e.body.out !== null);
    const last = (b: BombPassBody) => b.out !== null || (!boomed && b.hold);
    return entries
      .map((e) => ({
        playerId: e.playerId,
        rank: last(e.body) ? entries.length : 1,
        value: Math.round((e.body.out ?? e.body.n) * TICK_MS),
      }))
      .sort((a, b) => a.rank - b.rank);
  },

  encode(body: BombPassBody): object {
    return body;
  },

  /** 스냅샷은 네트워크에서 온 값이라 모양을 확인한다 */
  decode(data: unknown): BombPassBody {
    const b = data as BombPassBody;
    if (
      !isId(b?.id) ||
      !isInt(b.index) ||
      !isNum(b.x) ||
      !isNum(b.y) ||
      !isInt(b.n) ||
      typeof b.hold !== "boolean" ||
      !(b.out === null || isInt(b.out)) ||
      (b.facing !== -1 && b.facing !== 1) ||
      typeof b.moving !== "boolean"
    ) {
      throw new Error("bomb-pass: 잘못된 스냅샷");
    }
    return {
      id: b.id,
      index: b.index,
      x: b.x,
      y: b.y,
      n: b.n,
      hold: b.hold,
      out: b.out,
      facing: b.facing,
      moving: b.moving,
    };
  },

  /** 폭발: 이 걸음에 터졌으면 사건으로 낸다 */
  emit(_world, before, after, arriveStep): BombPassEvent | undefined {
    if (before.out !== null || after.out === null) return undefined;
    return { t: "boom", id: after.id, step: after.out, arrive: arriveStep };
  },

  /**
   * 넘김: actor가 폭탄을 들고 target 몸에 닿았는지 (actor 화면 기준, 서버가 같은 두 몸으로 다시 판정한다).
   * target은 클라이언트가 고른 기록이라 모양을 믿지 않는다
   */
  touch(
    world: BombPassWorld,
    actor: LaneActor<BombPassBody>,
    target: LaneActor<BombPassBody>,
    arriveStep: number,
  ): BombPassEvent | undefined {
    const a = actor.body;
    const t = target.body as Partial<BombPassBody> | null | undefined;
    if (world.boom !== null || a.out !== null) return undefined;
    if (!isNum(t?.x) || !isNum(t?.y) || t?.out !== null) return undefined;
    if (!world.players.includes(target.id)) return undefined;
    const bomb = holdingAt(world, actor.id, a.n);
    if (!bomb) return undefined;
    if (bomb.giver === target.id && a.n - bomb.since < BOMB.noReturnSteps) return undefined;
    const left = bomb.fuseEnd - a.n;
    if (left < BOMB.flightSteps) return undefined;
    if (Math.hypot(a.x - t.x, a.y - t.y) > TOUCH_DIST) return undefined;
    return {
      t: "pass",
      from: actor.id,
      to: target.id,
      step: a.n,
      arrive: arriveStep,
      fuseEnd: arriveStep + left - BOMB.flightSteps,
    };
  },

  /** 사건을 무대에 반영한다. 모양이 맞지 않거나 이미 지난 사건(폭탄 주인이 다르다)은 무시한다 */
  apply(world: BombPassWorld, event: unknown): BombPassWorld {
    const e = event as Partial<Record<string, unknown>> | null;
    const bomb = world.bomb;
    if (!e || !bomb || !isInt(e.step) || !isInt(e.arrive)) return world;
    if (e.t === "pass" && isId(e.from) && isId(e.to) && isInt(e.fuseEnd)) {
      if (bomb.holder !== e.from) return world;
      return {
        ...world,
        bomb: {
          holder: e.to,
          giver: e.from,
          passStep: e.step,
          since: e.arrive,
          fuseEnd: e.fuseEnd,
        },
      };
    }
    if (e.t === "boom" && isId(e.id)) {
      if (bomb.holder !== e.id) return world;
      return { ...world, bomb: null, boom: { id: e.id, step: e.step, arrive: e.arrive } };
    }
    return world;
  },
} satisfies LaneRules<BombPassConfig, BombPassWorld, BombPassBody, unknown>;

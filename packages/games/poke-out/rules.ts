// 여의봉 게임 규칙 (docs/GAMES.md). 결정적 순수 함수: 난수·시각은 쓰지 않고 dtMs만 쓴다.
// 길이 단위는 "무대 단위", 시간은 ms.
import type { PlayerSlot, RankEntry, RealtimeRules, StandardInput } from "@hocade/shared";
import { createRng } from "@hocade/shared";
import { manifest } from "./manifest";

/** SPEC Q25 임시값. M4-9에서 4인 테스트로 확정한다 */
export interface PokeOutConfig {
  bodyRadius: number; // 겹침 방지 반지름 (발 위치 기준)
  moveSpeed: number; // 단위/초
  staffLength: number; // 캐릭터 가장자리에서 여의봉 끝까지
  /** 여의봉 판정 반폭. 그림 굵기와 비슷하게 잡는다 */
  staffHalfWidth: number;
  /**
   * 조준 보정 허용 각도(도). 바라보는 방향으로 아무도 안 맞을 때, 이 각도 안에서 맞힐 수 있는 상대 쪽으로 꺾어 찌른다.
   * 키보드는 8방향(45° 간격)뿐이라 그 사이에 선 상대를 맞힐 수 없는 문제를 메운다 (docs/GAMES.md "조준 보정")
   */
  aimAssistDeg: number;
  /**
   * 맞는 범위 = 화면에 보이는 캐릭터 (docs/GAMES.md "맞는 범위").
   * 캐릭터는 서 있는 모습으로 그리므로 화면 위쪽(-y)으로 키가 있다. 여의봉은 손 높이에서 나간다.
   * 씬은 이 값으로 캐릭터 크기를 정한다 (scene.ts) → 그림과 판정이 어긋나지 않는다
   */
  handHeight: number; // 발에서 손까지 높이
  hurtTop: number; // 발에서 머리 꼭대기까지 높이
  hurtBottom: number; // 발 아래로 그림자 끝까지
  hurtHalfWidth: number; // 몸 반폭
  attackMs: number; // 늘었다 줄어드는 전체 시간. 이 동안 공격자는 못 움직인다
  knockbackDistance: number;
  knockbackMs: number;
  stunMs: number;
  cooldownMs: number; // 공격 시작부터 다음 공격 가능까지 (달리기 찌르기는 미끄러진 시간만큼 더 김)
  /** 달리기 속도 = moveSpeed × runSpeedMul. 달리기 신호(input.run)는 lib/input이 이동 2연타로 만든다 */
  runSpeedMul: number;
  /** 달리기 찌르기: 공격 시간(attackMs) 동안 공격 방향으로 감속하며 미끄러지는 거리 (끝까지 미끄러졌을 때) */
  slideDistance: number;
  /** 달리기 찌르기에 맞으면 넉백 거리 × runKnockbackMul */
  runKnockbackMul: number;
  baseRadius: number; // 시작 반지름 = baseRadius + radiusPerBody × 인원(허수아비 포함)
  radiusPerBody: number;
  spawnRatio: number; // 시작 위치 = 시작 반지름 × spawnRatio
  /** 무대 = tileSize 정사각형 타일 (중심이 시작 반지름 안인 칸). 발(중심)이 없는 칸 위면 낙사 */
  tileSize: number;
  /** 타일은 shrinkStartMs부터 바깥쪽부터 하나씩 빨갛게 표시되고 tileWarnMs 뒤 사라진다. 마지막 타일은 shrinkEndMs에 사라진다 */
  shrinkStartMs: number;
  shrinkEndMs: number;
  tileWarnMs: number;
  /** 중심이 이 반지름 안인 타일은 끝까지 남는다 */
  minRadius: number;
  dummies: number; // 혼자일 때 허수아비 수
}

export const DEFAULT_CONFIG: PokeOutConfig = {
  bodyRadius: 0.4,
  moveSpeed: 4,
  staffLength: 3.9,
  staffHalfWidth: 0.1,
  aimAssistDeg: 20,
  handHeight: 1,
  hurtTop: 1.86,
  hurtBottom: 0.2,
  hurtHalfWidth: 0.45,
  attackMs: 300,
  knockbackDistance: 2.25,
  knockbackMs: 200,
  stunMs: 600,
  cooldownMs: 1000,
  runSpeedMul: 1.5,
  slideDistance: 1.2,
  runKnockbackMul: 1.5,
  baseRadius: 4,
  radiusPerBody: 0.5,
  spawnRatio: 0.6,
  tileSize: 1,
  shrinkStartMs: 10_000,
  shrinkEndMs: 50_000,
  tileWarnMs: 1500,
  minRadius: 2.5,
  dummies: 3,
};

export interface Body {
  id: string;
  dummy: boolean;
  x: number;
  y: number;
  /** 바라보는 방향(단위 벡터) = 마지막으로 움직인 방향 */
  fx: number;
  fy: number;
  /** 남은 시간들 (ms, 0이면 없음) */
  stunMs: number;
  cooldownMs: number;
  attackMs: number;
  knockMs: number;
  /** 이번 공격의 방향(조준 보정 후)과 명중 처리 여부 */
  ax: number;
  ay: number;
  attackResolved: boolean;
  /** 넉백 속도 (단위/ms) */
  kvx: number;
  kvy: number;
  /** 지난 틱에 action1을 누르고 있었는지 (누르는 순간에만 공격) */
  held: boolean;
  /** 지금 달리는 중인지 (지난 틱에 달리기 속도로 움직였음) */
  running: boolean;
  /** 달리기 막힘: 달리기 찌르기·피격 뒤에는 run을 한 번 놓아야(다시 2연타해야) 달릴 수 있다 */
  runBlocked: boolean;
  /** 이번 공격이 달리기 찌르기인지, 아직 미끄러지는 중인지 */
  runAttack: boolean;
  sliding: boolean;
  /** 탈락 시각 (ms), 살아 있으면 null */
  outAt: number | null;
}

export interface PokeOutState {
  t: number;
  startRadius: number;
  /** 타일이 사라지는 순서를 정하는 시드. 타일 목록은 스냅샷에 싣지 않고 이 값으로 다시 만든다 (stageTiles) */
  tileSeed: number;
  bodies: Body[];
}

export type PokeOutInput = StandardInput;

/** 무대 타일 한 칸. 칸 (i, j)는 x ∈ [i, i+1) × tileSize, y ∈ [j, j+1) × tileSize */
export interface Tile {
  i: number;
  j: number;
  /** 빨갛게 표시되는 시각, 사라지는 시각 (ms). 끝까지 남는 타일은 Infinity */
  warnAt: number;
  goneAt: number;
}

export interface Stage {
  tiles: readonly Tile[];
  /** `${i},${j}` → 타일 */
  byCell: ReadonlyMap<string, Tile>;
}

const stageCache = new Map<string, Stage>();

/**
 * 무대 타일과 사라지는 시간표. (cfg, startRadius, tileSeed)가 같으면 항상 같은 결과 (서버 판정·브라우저 그림 공용).
 * - 중심이 startRadius 안인 칸만 무대. 중심이 minRadius 안인 칸은 끝까지 남는다
 * - 나머지는 바깥부터: (중심 거리 + 시드 난수 0~tileSize)가 큰 순서. 비슷한 거리끼리는 섞여서 판마다 모양이 다르다
 * - k번째 타일은 shrinkStartMs ~ (shrinkEndMs - tileWarnMs) 사이에 같은 간격으로 빨개지고 tileWarnMs 뒤 사라진다
 */
export function stageTiles(cfg: PokeOutConfig, startRadius: number, tileSeed: number): Stage {
  const key = `${startRadius}:${tileSeed}:${cfg.tileSize}:${cfg.minRadius}:${cfg.shrinkStartMs}:${cfg.shrinkEndMs}:${cfg.tileWarnMs}`;
  const hit = stageCache.get(key);
  if (hit) return hit;

  const size = cfg.tileSize;
  const n = Math.ceil(startRadius / size);
  const rng = createRng(tileSeed);
  const tiles: Tile[] = [];
  const removable: { tile: Tile; order: number }[] = [];
  for (let j = -n; j < n; j++) {
    for (let i = -n; i < n; i++) {
      const d = Math.hypot((i + 0.5) * size, (j + 0.5) * size);
      if (d > startRadius) continue;
      const tile: Tile = { i, j, warnAt: Infinity, goneAt: Infinity };
      tiles.push(tile);
      if (d > cfg.minRadius) removable.push({ tile, order: d + rng.next() * size });
    }
  }
  removable.sort((a, b) => b.order - a.order);
  const span = cfg.shrinkEndMs - cfg.tileWarnMs - cfg.shrinkStartMs;
  removable.forEach(({ tile }, k) => {
    const f = removable.length > 1 ? k / (removable.length - 1) : 1;
    tile.warnAt = Math.round(cfg.shrinkStartMs + span * f);
    tile.goneAt = tile.warnAt + cfg.tileWarnMs;
  });

  const stage: Stage = { tiles, byCell: new Map(tiles.map((t) => [`${t.i},${t.j}`, t])) };
  if (stageCache.size > 16) stageCache.clear();
  stageCache.set(key, stage);
  return stage;
}

/** (x, y)가 시각 t에 서 있을 수 있는 타일 위인가 (무대 밖·사라진 타일이면 false) */
export function onStage(stage: Stage, cfg: PokeOutConfig, x: number, y: number, t: number) {
  const tile = stage.byCell.get(`${Math.floor(x / cfg.tileSize)},${Math.floor(y / cfg.tileSize)}`);
  return tile !== undefined && t < tile.goneAt;
}

const alive = (b: Body) => b.outAt === null;

/**
 * 규칙 만들기. step()은 config를 인자로 받지 않으므로(ARCHITECTURE §5.3) 수치는 여기서 고정한다.
 * 데모 페이지에서 수치를 바꿔 볼 때만 다른 cfg를 넘긴다. 서버·실제 경기는 `rules`(DEFAULT_CONFIG)를 쓴다.
 */
export function createRules(
  cfg: PokeOutConfig = DEFAULT_CONFIG,
): RealtimeRules<PokeOutConfig, PokeOutState, PokeOutInput> {
  return {
    config: () => cfg,

    init(players, rng) {
      const slots: { id: string; dummy: boolean }[] = players.map((p: PlayerSlot) => ({
        id: p.id,
        dummy: false,
      }));
      if (players.length === 1) {
        for (let i = 0; i < cfg.dummies; i++) slots.push({ id: `dummy-${i}`, dummy: true });
      }
      const n = slots.length;
      const startRadius = cfg.baseRadius + cfg.radiusPerBody * n;
      const r = startRadius * cfg.spawnRatio;
      const bodies = slots.map((s, i): Body => {
        // 맨 위(12시)부터 시계 방향으로 같은 간격, 모두 중앙을 바라봄
        const angle = -Math.PI / 2 + (2 * Math.PI * i) / n;
        const x = round(r * Math.cos(angle));
        const y = round(r * Math.sin(angle));
        const len = Math.hypot(x, y) || 1;
        return {
          ...s,
          x,
          y,
          fx: -x / len,
          fy: -y / len,
          stunMs: 0,
          cooldownMs: 0,
          attackMs: 0,
          knockMs: 0,
          ax: 0,
          ay: 0,
          attackResolved: false,
          kvx: 0,
          kvy: 0,
          held: false,
          running: false,
          runBlocked: false,
          runAttack: false,
          sliding: false,
          outAt: null,
        };
      });
      return { t: 0, startRadius, tileSeed: rng.int(0, 0x7fffffff), bodies };
    },

    step(state, inputs, dtMs) {
      const t = state.t + dtMs;
      const bodies = state.bodies.map((b) => ({ ...b }));

      // 1. 타이머 감소
      for (const b of bodies) {
        b.stunMs = Math.max(0, b.stunMs - dtMs);
        b.cooldownMs = Math.max(0, b.cooldownMs - dtMs);
        b.attackMs = Math.max(0, b.attackMs - dtMs);
      }

      // 2. 미끄러짐, 입력: 공격 시작, 이동(걷기·달리기), 방향
      for (const b of bodies) {
        if (!alive(b)) continue;
        if (b.sliding) slide(b, dtMs, cfg);
        if (b.dummy) continue;
        const input = sanitize(inputs[b.id]);
        const pressed = input.action1 && !b.held;
        b.held = input.action1;
        if (!input.run) b.runBlocked = false; // run을 놓았다 → 다시 2연타하면 달릴 수 있다
        const wasRunning = b.running;
        b.running = false;
        const canAct = b.stunMs === 0 && b.knockMs === 0;
        if (!canAct) continue;

        if (pressed && b.cooldownMs === 0 && b.attackMs === 0) {
          b.attackMs = cfg.attackMs;
          // 달리기 찌르기: 다음 틱부터 미끄러진다. 쿨타임은 끝까지 미끄러진다고 보고 잡고,
          // 일찍 멈추면(명중·피격) 남은 미끄러짐 시간만큼 줄인다 (stopSlide) → 쿨타임 = 기본 + 실제로 미끄러진 시간
          b.runAttack = wasRunning;
          b.sliding = wasRunning;
          b.cooldownMs = cfg.cooldownMs + (wasRunning ? cfg.attackMs : 0);
          if (wasRunning) b.runBlocked = true; // 찌른 뒤에는 다시 2연타해야 달린다
          // 대상 위치는 이번 틱에 움직이기 전(state.bodies) 기준 → 처리 순서와 상관없이 같은 결과
          const aim = aimDirection(b, state.bodies, cfg);
          b.ax = aim.x;
          b.ay = aim.y;
          b.attackResolved = false;
          continue;
        }
        if (b.attackMs > 0) continue; // 공격 중에는 못 움직인다

        moveBody(b, input, dtMs, cfg);
      }

      // 3. 명중: 여의봉이 다 늘어난 순간(공격 시간의 절반)에 한 번. 같은 틱의 모든 공격을 먼저 계산하고 한꺼번에 적용
      // 달리기 찌르기에 맞으면 넉백이 runKnockbackMul배. 명중시킨 달리기 찌르기는 그 순간 미끄러짐이 멈춘다
      const hits: { target: Body; dx: number; dy: number; distance: number }[] = [];
      const hitters: Body[] = [];
      const peak = cfg.attackMs / 2;
      for (const a of bodies) {
        if (!alive(a) || a.attackResolved || a.attackMs === 0) continue;
        if (cfg.attackMs - a.attackMs < peak) continue;
        a.attackResolved = true;
        const distance = cfg.knockbackDistance * (a.runAttack ? cfg.runKnockbackMul : 1);
        for (const target of bodies) {
          if (target === a || !alive(target)) continue;
          if (staffHits(a, { x: a.ax, y: a.ay }, target, cfg)) {
            hits.push({ target, dx: a.ax, dy: a.ay, distance });
            if (!hitters.includes(a)) hitters.push(a);
          }
        }
      }
      for (const a of hitters) stopSlide(a);
      for (const { target, dx, dy, distance } of hits) {
        target.stunMs = cfg.stunMs; // 갱신 (더하지 않음)
        target.knockMs = cfg.knockbackMs;
        target.kvx = (dx * distance) / cfg.knockbackMs;
        target.kvy = (dy * distance) / cfg.knockbackMs;
        stopSlide(target);
        target.attackMs = 0; // 맞으면 공격이 끊긴다
        target.running = false; // 맞으면 달리기도 풀리고, 다시 2연타해야 달린다
        target.runBlocked = true;
      }

      // 4. 넉백 이동 (명중한 틱에는 다음 틱부터 밀려남)
      for (const b of bodies) {
        if (!alive(b) || b.knockMs === 0 || hits.some((h) => h.target === b)) continue;
        const dt = Math.min(dtMs, b.knockMs);
        b.x += b.kvx * dt;
        b.y += b.kvy * dt;
        b.knockMs -= dt;
      }

      // 5. 겹침 방지 (미는 효과 없이 서로 반씩 떨어뜨림)
      separate(bodies, cfg.bodyRadius);

      // 6. 낙사: 발(중심)이 무대 밖이나 사라진 타일 위
      const stage = stageTiles(cfg, state.startRadius, state.tileSeed);
      for (const b of bodies) {
        if (alive(b) && !onStage(stage, cfg, b.x, b.y, t)) b.outAt = t;
      }

      return { t, startRadius: state.startRadius, tileSeed: state.tileSeed, bodies };
    },

    isOver(state, elapsedMs) {
      if (elapsedMs >= manifest.durationSec * 1000) return true;
      const players = state.bodies.filter((b) => !b.dummy);
      const left = players.filter(alive).length;
      return players.length === 1 ? left === 0 : left <= 1;
    },

    ranking(state) {
      const players = state.bodies.filter((b) => !b.dummy);
      // value = 생존 시간(ms), 살아남으면 경기 시간. 순위는 살아남은 사람이 항상 위
      // (같은 틱에 떨어진 사람과 생존자의 value가 같아도 생존자가 앞선다)
      const key = (b: Body) => b.outAt ?? Infinity;
      return players.map((b): RankEntry => ({
        playerId: b.id,
        value: b.outAt ?? state.t,
        rank: 1 + players.filter((o) => key(o) > key(b)).length,
      }));
    },

    /**
     * 내 캐릭터 예측 (SPEC Q54, ARCHITECTURE §7): **이동만** 미리 반영한다.
     * 공격·스턴·넉백·낙사는 상대 위치와 같은 틱의 다른 입력에 달려 있어 서버와 어긋나기 쉬우므로
     * 서버 스냅샷을 기다린다. 이동은 step의 2단계와 **같은 함수**(moveBody)를 써서 판정과 어긋나지 않는다.
     * 움직일 수 없는 상태(스턴·넉백·공격 중·탈락)이면 상태를 그대로 돌려준다
     */
    predict(state, me, input, dtMs) {
      const i = state.bodies.findIndex((b) => b.id === me);
      const body = state.bodies[i];
      if (!body || !alive(body) || body.stunMs > 0 || body.knockMs > 0 || body.attackMs > 0) {
        return state;
      }
      const next = { ...body };
      moveBody(next, sanitize(input), dtMs, cfg);
      const bodies = [...state.bodies];
      bodies[i] = next;
      return { ...state, bodies };
    },

    /**
     * 늦게 도착한 입력 보정 (ARCHITECTURE §7, ADR-22): 지난 dtMs 동안 before로 걸은 만큼을 빼고 after로 걸은 만큼을 더한다.
     * 걷기·달리기 한 걸음과 **같은 함수**(moveBody)로 두 이동량을 구해 판정·예측과 어긋나지 않는다.
     * 움직일 수 없는 상태(스턴·넉백·공격 중·미끄러짐·탈락)면 그대로 — 그동안은 입력과 상관없이 움직였기 때문이다.
     * 되감는 동안의 몸끼리 밀어내기·낙사는 다시 계산하지 않는다 (다음 틱의 step이 처리한다)
     */
    compensate(state, me, before, after, dtMs) {
      const i = state.bodies.findIndex((b) => b.id === me);
      const body = state.bodies[i];
      if (
        !body ||
        !alive(body) ||
        body.stunMs > 0 ||
        body.knockMs > 0 ||
        body.attackMs > 0 ||
        body.sliding
      ) {
        return state;
      }
      /** 제자리에서 input으로 dtMs 걸었을 때의 이동량과 그 뒤 방향·달리기 */
      const walk = (input: PokeOutInput | undefined) => {
        const t = { ...body, x: 0, y: 0, running: false };
        moveBody(t, sanitize(input), dtMs, cfg);
        return t;
      };
      const was = walk(before);
      const now = walk(after);
      const next = {
        ...body,
        x: body.x - was.x + now.x,
        y: body.y - was.y + now.y,
        fx: now.fx,
        fy: now.fy,
        running: now.running,
      };
      const bodies = [...state.bodies];
      bodies[i] = next;
      return { ...state, bodies };
    },

    encode: (state) => ({ ...state, bodies: state.bodies.map((b) => ({ ...b })) }),

    decode: (data) => {
      const s = data as PokeOutState;
      return { ...s, bodies: s.bodies.map((b) => ({ ...b })) };
    },
  };
}

export const rules = createRules();

/**
 * 걷기·달리기 한 틱. step(2단계)과 predict가 같이 쓴다 — 서버 판정과 브라우저 예측이 갈라지지 않게 한 곳에 둔다.
 * 이동 입력이 없으면 달리기가 풀리고 위치·방향은 그대로다
 */
function moveBody(
  b: Body,
  input: { move: { x: number; y: number }; run: boolean },
  dtMs: number,
  cfg: PokeOutConfig,
) {
  const { x, y } = input.move;
  const len = Math.hypot(x, y);
  if (len === 0) return;
  b.running = input.run && !b.runBlocked;
  const s = len > 1 ? 1 / len : 1;
  const speed = cfg.moveSpeed * (b.running ? cfg.runSpeedMul : 1);
  const step = (speed * dtMs) / 1000;
  b.x += x * s * step;
  b.y += y * s * step;
  b.fx = x / len;
  b.fy = y / len;
}

/**
 * 공격 방향 정하기 (조준 보정, docs/GAMES.md "조준 보정"):
 * 1. 바라보는 방향(fx, fy)으로 누군가 맞으면 그대로 (일직선 여러 명 명중 유지)
 * 2. 아니면 바라보는 방향과 aimAssistDeg 이내이고, 그쪽으로 찌르면 맞는 상대 중 각도 차가 가장 작은 상대 쪽 (같으면 앞 순서)
 * 3. 그런 상대가 없으면 바라보는 방향
 */
function aimDirection(a: Body, others: Body[], cfg: PokeOutConfig): { x: number; y: number } {
  const facing = { x: a.fx, y: a.fy };
  const targets = others.filter((t) => t.id !== a.id && alive(t));
  if (targets.some((t) => staffHits(a, facing, t, cfg))) return facing;
  const minCos = Math.cos((cfg.aimAssistDeg * Math.PI) / 180);
  let best: { x: number; y: number } | null = null;
  let bestCos = -Infinity;
  for (const t of targets) {
    const dx = t.x - a.x;
    const dy = t.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len === 0) continue;
    const dir = { x: dx / len, y: dy / len };
    const cos = dir.x * facing.x + dir.y * facing.y;
    if (cos < minCos || cos <= bestCos) continue;
    if (!staffHits(a, dir, t, cfg)) continue; // 사거리 밖
    best = dir;
    bestCos = cos;
  }
  return best ?? facing;
}

/**
 * 공격자 a가 dir 방향으로 찌른 여의봉이 대상의 맞는 범위에 닿는가. 화면에 그리는 그대로 비교한다:
 * - 여의봉: 공격자 몸 가장자리에서 staffLength만큼의 선분을 손 높이(handHeight)만큼 위(-y)로 올린 것 (반폭 staffHalfWidth)
 * - 대상: 발 아래 그림자 끝(hurtBottom)부터 머리 꼭대기(hurtTop)까지 세로로 긴 캡슐 (반폭 hurtHalfWidth)
 */
function staffHits(
  a: Body,
  dir: { x: number; y: number },
  target: Body,
  cfg: PokeOutConfig,
): boolean {
  const sx = a.x + dir.x * cfg.bodyRadius;
  const sy = a.y + dir.y * cfg.bodyRadius - cfg.handHeight;
  const ex = sx + dir.x * cfg.staffLength;
  const ey = sy + dir.y * cfg.staffLength;
  const r = cfg.hurtHalfWidth;
  const top = target.y - cfg.hurtTop + r;
  const bottom = target.y + cfg.hurtBottom - r;
  return segmentDistance(sx, sy, ex, ey, target.x, bottom, target.x, top) <= r + cfg.staffHalfWidth;
}

/**
 * 달리기 찌르기 미끄러짐 한 틱. 공격 시간(attackMs) 동안 공격 방향으로 일정하게 감속해 slideDistance를 간다.
 * 속도 v(e) = v0 × (1 - e / attackMs), v0 = 2 × slideDistance / attackMs (e = 공격 시작 후 경과 ms)
 */
function slide(b: Body, dtMs: number, cfg: PokeOutConfig) {
  const T = cfg.attackMs;
  const e2 = T - b.attackMs;
  const e1 = Math.max(0, e2 - dtMs);
  const v0 = (2 * cfg.slideDistance) / T;
  const d = v0 * (e2 - e1) - (v0 * (e2 * e2 - e1 * e1)) / (2 * T);
  b.x += b.ax * d;
  b.y += b.ay * d;
  if (b.attackMs === 0) b.sliding = false; // 끝까지 미끄러짐
}

/** 미끄러짐을 지금 멈춘다. 쿨타임에서 남은 미끄러짐 시간(= 남은 공격 시간)을 뺀다 */
function stopSlide(b: Body) {
  if (!b.sliding) return;
  b.sliding = false;
  b.cooldownMs = Math.max(0, b.cooldownMs - b.attackMs);
}

/** 두 선분 사이 최단 거리 (교차하면 0) */
function segmentDistance(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
): number {
  if (segmentsCross(ax, ay, bx, by, cx, cy, dx, dy)) return 0;
  return Math.min(
    pointSegment(ax, ay, cx, cy, dx, dy),
    pointSegment(bx, by, cx, cy, dx, dy),
    pointSegment(cx, cy, ax, ay, bx, by),
    pointSegment(dx, dy, ax, ay, bx, by),
  );
}

function pointSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const vx = bx - ax;
  const vy = by - ay;
  const len2 = vx * vx + vy * vy;
  const k = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / len2));
  return Math.hypot(px - (ax + vx * k), py - (ay + vy * k));
}

function segmentsCross(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
): boolean {
  const cross = (ox: number, oy: number, px: number, py: number, qx: number, qy: number) =>
    (px - ox) * (qy - oy) - (py - oy) * (qx - ox);
  const d1 = cross(cx, cy, dx, dy, ax, ay);
  const d2 = cross(cx, cy, dx, dy, bx, by);
  const d3 = cross(ax, ay, bx, by, cx, cy);
  const d4 = cross(ax, ay, bx, by, dx, dy);
  return d1 * d2 < 0 && d3 * d4 < 0;
}

function separate(bodies: Body[], r: number) {
  const min = 2 * r;
  for (let i = 0; i < bodies.length; i++) {
    const a = bodies[i]!;
    if (!alive(a)) continue;
    for (let j = i + 1; j < bodies.length; j++) {
      const b = bodies[j]!;
      if (!alive(b)) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      if (d >= min) continue;
      if (d === 0) {
        // 완전히 겹치면 x축으로 떨어뜨림 (결정적)
        const push = min / 2;
        a.x -= push;
        b.x += push;
        continue;
      }
      const push = (min - d) / 2;
      a.x -= (dx / d) * push;
      a.y -= (dy / d) * push;
      b.x += (dx / d) * push;
      b.y += (dy / d) * push;
    }
  }
}

/** 클라이언트 입력은 믿지 않는다: 범위 밖·NaN은 잘라낸다 */
function sanitize(input: PokeOutInput | undefined): {
  move: { x: number; y: number };
  action1: boolean;
  run: boolean;
} {
  const clamp = (n: unknown) =>
    typeof n === "number" && Number.isFinite(n) ? Math.max(-1, Math.min(1, n)) : 0;
  return {
    move: { x: clamp(input?.move?.x), y: clamp(input?.move?.y) },
    action1: input?.action1 === true,
    run: input?.run === true,
  };
}

const round = (n: number) => Math.round(n * 1e9) / 1e9 + 0;

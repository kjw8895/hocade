// M5-31·M5-34: 인내의 계단 규칙 (docs/GAMES.md, SPEC Q72) — 계약, 발판 생성(끝에서 뛰어야 닿는 간격), 점프·착지·뚫고 오르기,
// 발 걸침·떠난 직후 점프, 꼭대기, 순위
import { createRng } from "@hocade/shared";
import { checkLaneContract } from "@hocade/shared/testing";
import { describe, expect, it } from "vitest";
import { manifest } from "./manifest";
import {
  DEFAULT_CONFIG as C,
  jumpSpeed,
  obstacleBox,
  obstacleDrawStep,
  reach,
  rules,
  type Obstacle,
  type Platform,
  type PatienceStairsBody,
  type PatienceStairsWorld,
} from "./rules";

/** 실제 걸음 길이 (60Hz, SPEC M5-52). 처음에는 50ms였다 */
const DT = 1000 / (manifest.tickRate ?? 20);
const round2 = (v: number) => Math.round(v * 100) / 100;
const jump = { move: { x: 0, y: 0 }, action1: true };
const still = { move: { x: 0, y: 0 } };
const right = { move: { x: 1, y: 0 } };

/** 손으로 만든 무대: 발판 a(가운데, 1.0), b(가운데, 2.0) */
const twoUp: PatienceStairsWorld = {
  width: 8,
  platforms: [
    { x: 0, y: 1, w: 1.6 },
    { x: 0, y: 2, w: 1.6 },
  ],
  obstacles: [],
};
/** 서 있을 수 있는 가장 바깥 (가운데에서) */
const EDGE = 1.6 / 2 + C.foot;
const floorBody = (x = 0): PatienceStairsBody => ({
  index: 0,
  x,
  y: 0,
  vy: 0,
  on: -1,
  facing: 1,
  moving: false,
  coyote: 0,
  t: 0,
  hit: 0,
  kx: 0,
});
/** 입력을 n걸음 */
function run(world: PatienceStairsWorld, body: PatienceStairsBody, input: unknown, n: number) {
  let b = body;
  const trace: PatienceStairsBody[] = [];
  for (let k = 0; k < n; k++) {
    b = rules.step(world, b, input, DT);
    trace.push(b);
  }
  return { body: b, trace };
}

describe("patience-stairs 계약", () => {
  it("사람마다 진행 계약 테스트를 통과한다", () => {
    expect(checkLaneContract(manifest, rules)).toEqual([]);
  });
});

describe("발판 생성 (Q72)", () => {
  const worlds = Array.from({ length: 50 }, (_, s) => rules.world(createRng(s + 1), C));

  it("같은 시드면 같은 무대", () => {
    expect(rules.world(createRng(7), C)).toEqual(rules.world(createRng(7), C));
  });

  it(`${C.platforms}개, 폭 1.6, 벽 안에, 바로 아래 발판과 높이 차 ${C.rise.min}~${C.rise.max}, 연달은 두 높이 차 합 ${C.rise2Min} 이상`, () => {
    for (const w of worlds) {
      expect(w.platforms).toHaveLength(C.platforms);
      let prev = 0;
      let prevRise = Infinity;
      for (const p of w.platforms) {
        expect(p.w).toBe(1.6);
        expect(Math.abs(p.x)).toBeLessThanOrEqual(4 - 0.8 + 1e-9);
        const rise = p.y - prev;
        expect(rise).toBeGreaterThanOrEqual(0.5 - 0.01);
        expect(rise).toBeLessThanOrEqual(0.9 + 0.01);
        // 두 칸 위는 점프 높이(1.3)보다 높아 똑바로 뛰어 오를 수 없다
        expect(rise + prevRise).toBeGreaterThan(C.jumpHeight);
        prev = p.y;
        prevRise = rise;
      }
    }
  });

  it(`가운데 사이 거리 = 끝에서 뛰어 닿는 최대 거리 − 여유 ${C.slack.min}~${C.slack.max}`, () => {
    for (const w of worlds) {
      for (let k = 1; k < w.platforms.length; k++) {
        const [p, q] = [w.platforms[k - 1]!, w.platforms[k]!];
        const max = reach(C, q.y - p.y) + 2 * EDGE;
        const slack = max - Math.abs(q.x - p.x);
        expect(slack).toBeGreaterThanOrEqual(C.slack.min - 0.02);
        expect(slack).toBeLessThanOrEqual(C.slack.max + 0.02);
      }
    }
  });

  it(`꼭대기는 발판 수 × 높이 차 (${C.platforms} × ${C.rise.min}~${C.rise.max})`, () => {
    const tops = worlds.map((w) => w.platforms.at(-1)!.y);
    expect(Math.min(...tops)).toBeGreaterThanOrEqual(C.platforms * C.rise.min);
    expect(Math.max(...tops)).toBeLessThanOrEqual(C.platforms * C.rise.max);
  });

  it("12명이 모두 바닥 가운데 같은 자리에서 시작한다 (M5-36: 첫 발판까지 거리가 모두 같아야 한다)", () => {
    for (const w of [worlds[0]!, worlds[7]!]) {
      for (let i = 0; i < 12; i++) {
        expect(rules.start(w, { id: `p${i}`, index: i })).toMatchObject({
          index: i,
          x: 0,
          y: 0,
          vy: 0,
          on: -1,
        });
      }
    }
  });
});

describe("장애물 (M5-39, Q73)", () => {
  const worlds = Array.from({ length: 20 }, (_, s) => rules.world(createRng(s + 1), C));
  const O = C.obstacles;

  /** 장애물 하나만 둔 무대 (발판 a: 가운데 1.0, b: 가운데 2.0) */
  const withObstacle = (o: Obstacle): PatienceStairsWorld => ({ ...twoUp, obstacles: [o] });
  const roller = (phase = 0): Obstacle => ({
    kind: "roller",
    platform: 0,
    x: 0,
    y: 1 + O.roller.h,
    w: O.roller.w,
    h: O.roller.h,
    span: 0.25,
    period: 1.11,
    phase,
  });
  const riser = (phase = 0): Obstacle => ({
    kind: "riser",
    platform: 0,
    x: 0.8,
    y: 1,
    w: O.riser.w,
    h: O.riser.h,
    span: 0,
    period: 3,
    phase,
  });
  /** 발판 0 위 x에 선 몸 (걸음 t) */
  const onA = (x: number, t = 0): PatienceStairsBody => ({ ...floorBody(x), y: 1, on: 0, t });

  it(`발판 ${C.obstacles.from}~${C.obstacles.to}번에 ${C.obstacles.every}개마다 하나씩, roller·riser 두 가지가 다 나온다`, () => {
    const count = Math.ceil((Math.min(O.to, C.platforms - 1) - O.from) / O.every);
    for (const w of worlds) {
      expect(w.obstacles).toHaveLength(count);
      for (const [i, o] of w.obstacles.entries()) {
        expect(o.platform).toBe(O.from + i * O.every);
        expect(o.platform).toBeLessThan(O.to);
      }
    }
    const kinds = new Set(worlds.flatMap((w) => w.obstacles.map((o) => o.kind)));
    expect([...kinds].sort()).toEqual(["riser", "roller"]);
  });

  it("가로질러 가야 하는 발판에는 기둥, 꺾이는 발판에는 돌 (M5-42: 길을 막으면 피할 수 없다)", () => {
    for (const w of worlds) {
      for (const o of w.obstacles) {
        const [prev, p, q] = [
          w.platforms[o.platform - 1]!,
          w.platforms[o.platform]!,
          w.platforms[o.platform + 1]!,
        ];
        const straight = Math.sign(q.x - p.x) === Math.sign(p.x - prev.x);
        expect({ platform: o.platform, kind: o.kind }).toEqual({
          platform: o.platform,
          kind: straight ? "riser" : "roller",
        });
      }
    }
  });

  it("돌은 발판 끝에서 끝까지 돈다: 어느 순간에도 비어 있는 자리가 있고, 뛰는 자리도 자주 빈다 (M5-44)", () => {
    const half = C.width / 2 - C.radius;
    for (const w of worlds) {
      for (const o of w.obstacles) {
        if (o.kind !== "roller") continue;
        const p = w.platforms[o.platform]!;
        const dir = Math.sign(w.platforms[o.platform + 1]!.x - p.x);
        // 발판 끝까지 몸이 갈 수 있어야 한다 (벽에 막히면 피할 자리가 잘린다)
        expect(Math.abs(p.x) + p.w / 2 + C.foot).toBeLessThanOrEqual(half + 1e-9);
        const steps = Math.round((o.period * 1000) / DT);
        let edgeFree = 0;
        for (let n = 0; n < steps; n++) {
          const free = [];
          for (let d = -0.9; d <= 0.9001; d += 0.1) {
            const b: PatienceStairsBody = {
              ...floorBody(round2(p.x + dir * d)),
              y: p.y,
              on: o.platform,
              t: n,
            };
            if (rules.step(w, b, still, DT).hit === 0) free.push(round2(d));
          }
          // 1) 어느 순간에도 설 자리가 있다
          expect({ platform: o.platform, n, free: free.length > 0 }).toEqual({
            platform: o.platform,
            n,
            free: true,
          });
          // 2) 뛰는 자리(끝에서 한 걸음 안쪽)가 비어 있는 걸음 수
          if (free.some((d) => d >= 0.7)) edgeFree++;
        }
        // 주기의 3분의 1 이상은 끝에서 뛸 수 있다
        expect({ platform: o.platform, ok: edgeFree / steps >= 1 / 3 }).toEqual({
          platform: o.platform,
          ok: true,
        });
      }
    }
  });

  it("같은 시드면 장애물도 같다", () => {
    expect(rules.world(createRng(9), C).obstacles).toEqual(rules.world(createRng(9), C).obstacles);
  });

  it("장애물은 그 발판 높이에만 있다 (아래 발판에서 뛰는 사람을 때리지 않게)", () => {
    for (const w of worlds) {
      for (const o of w.obstacles) {
        const top = w.platforms[o.platform]!.y;
        for (const t of [0, 7, 13, 25, 40]) {
          const box = obstacleBox(o, t, DT);
          expect(box.y0).toBeGreaterThanOrEqual(top - 1e-9);
          expect(box.y1).toBeLessThanOrEqual(top + 0.9 + 1e-9);
        }
      }
    }
  });

  it("roller: 서 있으면 맞고, 제자리 점프로 넘으면 안 맞는다", () => {
    const w = withObstacle(roller(0.25)); // 위상 0.25 → 가운데
    expect(obstacleBox(w.obstacles[0]!, 0, DT).x).toBeCloseTo(0, 9);
    expect(rules.step(w, onA(0), still, DT).hit).toBe(O.invulnMs);
    // 먼저 뛰어 공중에 있으면 지나간다
    // (발판 끝 가까이에서 뛰어 왼쪽으로 roller 위를 지나간다. 0.2초 동안 한 번도 맞지 않는다)
    let b = rules.step(w, onA(0.8), jump, DT);
    let over = false;
    for (let k = 0; k < 200 / DT; k++) {
      expect(b.hit).toBe(0);
      b = rules.step(w, b, { move: { x: -1, y: 0 } }, DT);
      if (Math.abs(b.x - obstacleBox(w.obstacles[0]!, b.t, DT).x) < O.roller.w) over = true;
    }
    expect(b.hit).toBe(0);
    expect(over).toBe(true);
  });

  it("riser: 솟아 있으면 끝에서 맞고, 내려가면 안 맞는다", () => {
    const up = withObstacle(riser(0.5)); // 삼각파 꼭대기 → 다 솟음
    const down = withObstacle(riser(0)); // 삼각파 바닥 → 없음
    expect(obstacleBox(up.obstacles[0]!, 0, DT).y1).toBeCloseTo(1 + O.riser.h, 9);
    expect(obstacleBox(down.obstacles[0]!, 0, DT).y1).toBeCloseTo(1, 9);
    expect(rules.step(up, onA(0.8), still, DT).hit).toBe(O.invulnMs);
    expect(rules.step(down, onA(0.8), still, DT).hit).toBe(0);
    // 발판 안쪽은 솟아 있어도 안전하다 (기다릴 자리가 있다)
    expect(rules.step(up, onA(0), still, DT).hit).toBe(0);
  });

  it("기둥이 선 발판에는 아래에서 뛰어 올라와도 기둥에 맞지 않는다 (M5-41: 계단이 꺾이면 기둥을 두지 않는다)", () => {
    for (const w of worlds) {
      for (const o of w.obstacles) {
        if (o.kind !== "riser" || o.platform < 1) continue;
        const [prev, p] = [w.platforms[o.platform - 1]!, w.platforms[o.platform]!];
        const dir = Math.sign(p.x - prev.x);
        // 아래 발판 끝에서 뛰어 올라온다. 기둥 주기를 통째로 훑는다 (어느 위상에 뛰어도 안 맞아야 한다)
        for (let start = 0; start < (O.riser.period * 1000) / DT; start += 2) {
          let b: PatienceStairsBody = {
            ...floorBody(prev.x + dir * (prev.w / 2 + C.foot - 0.1)),
            y: prev.y,
            on: o.platform - 1,
            t: start,
          };
          const go = { move: { x: dir, y: 0 }, action1: true };
          b = rules.step(w, b, go, DT);
          for (let n = 0; n < 60 && b.on === null && b.hit === 0; n++) {
            b = rules.step(w, b, { move: { x: dir, y: 0 } }, DT);
          }
          expect({ platform: o.platform, start, hit: b.hit }).toEqual({
            platform: o.platform,
            start,
            hit: 0,
          });
        }
      }
    }
  });

  it("숨은 기둥은 아예 없다: 발판 밑에서 올라와 머리가 닿아도 안 맞는다 (M5-41)", () => {
    const down = withObstacle(riser(0)); // 숨은 상태
    const up = withObstacle(riser(0.5)); // 솟은 상태
    // 발이 발판(1.0) 아래 0.7칸 안 → 머리가 발판 높이에 닿는 자리들
    for (const dy of [-0.65, -0.4, -0.2, -0.05]) {
      const rising: PatienceStairsBody = { ...floorBody(0.8), y: 1 + dy, vy: 5, on: null };
      expect({ dy, hit: rules.step(down, rising, still, DT).hit }).toEqual({ dy, hit: 0 });
      // 솟아 있으면 맞는다 (보이는 기둥에 부딪히는 것은 맞다)
      expect(rules.step(up, rising, still, DT).hit).toBe(O.invulnMs);
    }
  });

  it("riser는 있거나 없거나 둘 중 하나다 (M5-41: 보이는 것과 판정이 같아야 한다)", () => {
    const o = riser(0);
    const steps = Math.round((O.riser.period * 1000) / DT);
    const heights = Array.from(
      { length: steps },
      (_, k) => Math.round((obstacleBox(o, k, DT).y1 - o.y) * 1000) / 1000,
    );
    expect([...new Set(heights)].sort()).toEqual([0, O.riser.h]);
    expect(heights.filter((h) => h === 0).length / steps).toBeCloseTo(0.5, 1);
  });

  it("맞으면 닿은 반대쪽으로 밀리며 살짝 뜨고, 밀려서 발판을 벗어나면 떨어진다", () => {
    const w = withObstacle(roller(0.25)); // 가운데에 있는 돌
    // 돌의 오른쪽에서 맞으면 오른쪽으로 밀린다
    const right = rules.step(w, onA(0.4), still, DT);
    expect(right).toMatchObject({ on: null, hit: O.invulnMs });
    expect(right.kx).toBe(O.knock.speed);
    expect(right.vy).toBe(O.knock.up);
    // 왼쪽에서 맞으면 왼쪽으로
    expect(rules.step(w, onA(-0.4), still, DT).kx).toBe(-O.knock.speed);
    // 밀려서 발판(폭 1.6 + 발 걸침 0.1) 밖으로 나가 떨어진다
    let b = right;
    for (let k = 0; k < 1500 / DT && b.on === null; k++) b = rules.step(w, b, still, DT);
    expect(b.x).toBeGreaterThan(EDGE);
    expect(b.on).toBe(-1); // 바닥까지
  });

  it("밀림은 걸음마다 줄어 0이 된다", () => {
    const w = withObstacle(roller(0.25));
    let b = rules.step(w, onA(0.4), still, DT);
    const seen: number[] = [b.kx];
    for (let k = 0; k < 1000 / DT; k++) {
      b = rules.step(w, b, still, DT);
      seen.push(Math.round(b.kx * 1000) / 1000);
    }
    expect(seen[0]).toBe(O.knock.speed);
    // 감속 10칸/초² → 0.6초에 멈춘다 (걸음 길이와 상관없이)
    const movingMs = seen.filter((v) => v > 0).length * DT;
    expect(movingMs).toBeGreaterThanOrEqual(600 - DT);
    expect(movingMs).toBeLessThanOrEqual(600 + DT);
    expect(seen.at(-1)).toBe(0);
  });

  it("무적 동안에는 다시 맞지 않는다", () => {
    const w = withObstacle(roller(0.25));
    let b = rules.step(w, onA(0), still, DT);
    const seen: number[] = [];
    // 돌 위에 계속 서 있어도 무적 시간(500ms) 동안은 다시 맞지 않고, 남은 시간이 걸음마다 줄어 0이 된다
    for (let k = 0; k < Math.round(O.invulnMs / DT); k++) {
      b = rules.step(w, b, still, DT);
      seen.push(b.hit);
    }
    expect(
      seen.slice(0, -1).every((h, k) => h > 0 && h < (k === 0 ? O.invulnMs : seen[k - 1]!)),
    ).toBe(true);
    expect(seen.at(-1)).toBe(0);
  });

  it("무적이 끝나면 다시 맞는다", () => {
    const w = withObstacle(roller(0.25));
    const hurt = { ...onA(0), hit: 1 };
    expect(rules.step(w, hurt, still, DT).hit).toBe(O.invulnMs);
  });
});

describe("움직임 (Q72)", () => {
  it("점프 높이는 1.3칸이다 (누르는 길이와 상관없이 고정)", () => {
    const { trace } = run(twoUp, floorBody(3), jump, 1);
    let b = trace[0]!;
    let top = b.y;
    // 놓고 떨어질 때까지
    for (let k = 0; k < 40 && b.on === null; k++) {
      b = rules.step(twoUp, b, still, DT);
      top = Math.max(top, b.y);
    }
    expect(jumpSpeed(C)).toBeCloseTo(Math.sqrt(2 * 60 * 1.3), 9);
    // 걸음 사이에 정점이 있으면 조금 낮게 찍힌다 (최대 g·dt²/8 ≈ 0.02)
    expect(top).toBeGreaterThan(1.27);
    expect(top).toBeLessThanOrEqual(1.3 + 1e-9);
    expect(b).toMatchObject({ y: 0, on: -1 });
  });

  it("아래에서는 발판을 뚫고 올라가고, 내려오면서 그 위에 선다", () => {
    const up = run(twoUp, floorBody(0), jump, 1).body;
    const { body, trace } = run(twoUp, up, still, Math.round(1500 / DT));
    // 올라가는 동안 발판 높이(1.0)를 지나간다
    expect(trace.some((b) => b.y > 1 && b.vy > 0)).toBe(true);
    expect(body).toMatchObject({ y: 1, on: 0, vy: 0 });
  });

  it("빠르게 떨어져도 발판을 뚫고 지나가지 않는다 (한 걸음에 지나간 구간으로 판정)", () => {
    // 한 걸음에 내려가는 거리의 절반 위에서 떨어진다: 한 걸음 사이에 1.0을 건너뛰지만 그 위에 선다
    const y = 1 + (C.maxFall * DT) / 2000;
    const falling: PatienceStairsBody = { ...floorBody(0), y, vy: -C.maxFall, on: null };
    expect(rules.step(twoUp, falling, still, DT)).toMatchObject({ y: 1, on: 0 });
  });

  it("낙하 속도는 초당 15칸을 넘지 않는다", () => {
    const high: PatienceStairsBody = { ...floorBody(3), y: 50, on: null };
    const { trace } = run(twoUp, high, still, Math.round(2000 / DT));
    expect(Math.min(...trace.map((b) => b.vy))).toBeGreaterThanOrEqual(-C.maxFall);
  });

  it("발판 끝을 걸어 나가면 아래 발판(없으면 바닥)으로 떨어진다", () => {
    const onB: PatienceStairsBody = { ...floorBody(0), y: 2, on: 1 };
    const { body } = run(twoUp, onB, right, Math.round(2000 / DT));
    expect(body).toMatchObject({ y: 0, on: -1 }); // 오른쪽으로 걸어 a(가운데)도 지나쳐 바닥
  });

  it("몸 가운데가 발판 폭 + 0.1칸 안이면 서 있다 (계단 쪽 발이 절반쯤 걸쳐 있을 때까지)", () => {
    // 그림의 양발 바깥 끝은 가운데에서 약 0.17칸: 그보다 넓히면 발이 다 밖인데 서 있다 (M5-34 사용자 지적)
    expect(EDGE).toBeCloseTo(0.8 + 0.1, 9);
    const at = (x: number) => rules.step(twoUp, { ...floorBody(x), y: 2, on: 1 }, still, DT).on;
    expect(at(EDGE)).toBe(1);
    expect(at(EDGE + 0.01)).toBeNull();
    // 착지도 같은 폭으로 본다
    const fall = (x: number) =>
      rules.step(twoUp, { ...floorBody(x), y: 2 + (3 * DT) / 2000, vy: -3, on: null }, still, DT)
        .on;
    expect(fall(EDGE)).toBe(1);
    expect(fall(EDGE + 0.01)).not.toBe(1);
  });

  it("걸어서 끝을 떠난 뒤 0.1초까지는 점프할 수 있다, 그 뒤는 못 한다", () => {
    const runJump = { move: { x: 1, y: 0 }, action1: true };
    // 끝 바로 안쪽에서 걸어 나가 떠나기 직전 걸음까지 간다
    let start: PatienceStairsBody = { ...floorBody(EDGE - 0.1), y: 2, on: 1 };
    while (rules.step(twoUp, start, right, DT).on !== null)
      start = rules.step(twoUp, start, right, DT);
    // 설정값을 따라가지 않고 0.1초로 못박는다 (0이면 끝에서 뛴 점프가 씹힌다). 50ms 걸음 때의 2걸음과 같다
    const window = Math.ceil(100 / DT);
    for (let wait = 0; wait <= window + 1; wait++) {
      let b = start;
      for (let k = 0; k < wait; k++) b = rules.step(twoUp, b, right, DT);
      b = rules.step(twoUp, b, runJump, DT);
      // wait = 0은 떠나는 그 걸음에 누른 것
      expect({ wait, jumped: b.vy > 0 }).toEqual({ wait, jumped: wait < window });
    }
    // 뛰어서 떠난 것은 공중 점프가 안 된다
    const up = rules.step(twoUp, { ...floorBody(0), y: 2, on: 1 }, jump, DT);
    const again = rules.step(twoUp, { ...up, vy: -1 }, jump, DT);
    expect(again.vy).toBeLessThan(0);
  });

  it("공중에서도 같은 속도로 좌우로 움직이고, 벽에서 멈춘다", () => {
    const up = run(twoUp, floorBody(0), jump, 1).body;
    const air = rules.step(twoUp, up, right, DT);
    expect(air.on).toBeNull();
    expect(air.x - up.x).toBeCloseTo((C.speed * DT) / 1000, 9);
    const { body } = run(twoUp, floorBody(0), right, Math.round(2000 / DT));
    expect(body.x).toBe(4 - C.radius);
  });

  it("누르고 있으면 착지할 때마다 다시 뛴다", () => {
    const { trace } = run(twoUp, floorBody(3), jump, 60);
    const takeoffs = trace.filter((b, k) => k > 0 && trace[k - 1]!.on !== null && b.on === null);
    expect(takeoffs.length).toBeGreaterThanOrEqual(2);
  });

  it("이상한 입력은 가만히 있는 것과 같다", () => {
    const b = floorBody(0);
    for (const bad of [undefined, null, "x", { move: { x: "1" } }, { action1: "yes" }]) {
      expect(rules.step(twoUp, b, bad, DT)).toEqual(rules.step(twoUp, b, still, DT));
    }
  });

  it("방향은 마지막으로 움직인 쪽을 본다", () => {
    const left = rules.step(twoUp, floorBody(0), { move: { x: -1, y: 0 } }, DT);
    expect(left.facing).toBe(-1);
    expect(rules.step(twoUp, left, still, DT)).toMatchObject({ facing: -1, moving: false });
  });
});

describe("꼭대기와 순위 (Q70)", () => {
  it("맨 위 발판에 내려서면 끝이다", () => {
    expect(rules.finished(twoUp, { ...floorBody(0), y: 4, on: 1 })).toBe(true);
    expect(rules.finished(twoUp, { ...floorBody(0), y: 2, on: 0 })).toBe(false);
    expect(rules.finished(twoUp, { ...floorBody(0), y: 4.5, on: null })).toBe(false);
  });

  // M5-78: 꼭대기에 내려서면 걸음이 멈춰 내 화면의 장애물이 멈췄다. 그리기 걸음은 내려선 뒤 흐른 시간만큼 이어 간다
  it("장애물 그리기 걸음: 내려서기 전에는 몸의 걸음, 내려선 뒤에는 흐른 시간만큼 더 간다", () => {
    expect(obstacleDrawStep(120, null, DT)).toBe(120);
    expect(obstacleDrawStep(120, 0, DT)).toBe(120);
    expect(obstacleDrawStep(120, 500, DT)).toBeCloseTo(150, 9); // 60Hz에서 0.5초 = 30걸음
    // 화면 시계가 뒤로 가도 걸음을 되돌리지 않는다
    expect(obstacleDrawStep(120, -50, DT)).toBe(120);
    // 그 걸음으로 그린 장애물은 실제로 자리가 바뀐다 (멈춰 있지 않다)
    const roller = rules.world(createRng(1), C).obstacles.find((o) => o.kind === "roller")!;
    expect(obstacleBox(roller, obstacleDrawStep(120, 500, DT), DT).x).not.toBeCloseTo(
      obstacleBox(roller, 120, DT).x,
      3,
    );
  });

  /** 발판 p 위 x에서 q 쪽으로 누르며 뛴다 (공중에서도 계속 그쪽으로). 내려선 곳 */
  function leap(w: PatienceStairsWorld, k: number, x: number): number | null {
    const [p, q] = [w.platforms[k]!, w.platforms[k + 1]!];
    const dir = Math.sign(q.x - p.x);
    const go = { move: { x: dir, y: 0 }, action1: true };
    let b: PatienceStairsBody = { ...floorBody(x), y: p.y, on: k };
    b = rules.step(w, b, go, DT);
    for (let n = 0; n < 3000 / DT && b.on === null; n++)
      b = rules.step(w, b, { move: { x: dir, y: 0 } }, DT);
    return b.on;
  }
  const seeds = Array.from({ length: 20 }, (_, s) => rules.world(createRng(s + 1), C));
  /** 점프 기하만 보는 테스트용: 장애물을 걷어낸 같은 무대 */
  const bare = seeds.map((w) => ({ ...w, obstacles: [] }));
  const edgeX = (p: Platform, q: Platform, inside: number) =>
    p.x + Math.sign(q.x - p.x) * (EDGE - inside);

  it("모든 발판에서 끝(0.2칸 안쪽까지)에서 뛰면 다음 발판에 닿는다 (장애물 없을 때)", () => {
    for (const w of bare) {
      for (let k = 0; k + 1 < w.platforms.length; k++) {
        const [p, q] = [w.platforms[k]!, w.platforms[k + 1]!];
        for (const inside of [0, 0.1, 0.19]) expect(leap(w, k, edgeX(p, q, inside))).toBe(k + 1);
      }
    }
  });

  it("성공하는 위치의 폭이 여유(slack)만큼이고, 발판 안쪽 끝에서는 못 닿는다 (M5-38)", () => {
    const widths: number[] = [];
    for (const w of bare) {
      for (let k = 0; k + 1 < w.platforms.length; k++) {
        const [p, q] = [w.platforms[k]!, w.platforms[k + 1]!];
        // 발판 바깥 끝에서 안쪽으로 훑어 닿는 가장 안쪽 자리를 찾는다
        let inside = 0;
        while (inside <= 2 * EDGE && leap(w, k, edgeX(p, q, inside)) === k + 1) inside += 0.02;
        widths.push(inside);
        // 다음 발판 반대쪽 끝에서는 못 닿는다 — 끝 쪽으로 걸어가야 하는 게 이 게임이다
        expect(leap(w, k, edgeX(p, q, 2 * EDGE))).not.toBe(k + 1);
      }
    }
    // 창은 slack만큼이다 (걸음이 끊어져 조금 넓게 나온다). 걸어서 지나가는 시간으로 0.15초 이상
    expect(Math.min(...widths)).toBeGreaterThanOrEqual(C.slack.min - 0.05);
    expect(Math.max(...widths)).toBeLessThanOrEqual(C.slack.max + 0.3);
    expect(Math.min(...widths) / C.speed).toBeGreaterThanOrEqual(0.15);
  });

  /**
   * 경로 자체가 완주 가능한지만 본다 (장애물 없는 무대). 장애물까지 낀 완주는 사람이 참고 기다리는 판단이라
   * 봇으로 고정하지 않고 플레이 테스트로 본다 (SPEC M5-39)
   */
  it("끝에서 뛰는 봇은 장애물 없는 무대를 60초 안에 오른다", () => {
    const times: number[] = [];
    for (const w of bare) {
      let b = rules.start(w, { id: "p0", index: 0 });
      let steps = 0;
      /** 마지막으로 서 있던 발판 (바닥 -1) */
      let last = -1;
      while (!rules.finished(w, b) && steps < (60 * 1000) / DT) {
        if (b.on !== null) last = b.on;
        const next = w.platforms[last + 1]!;
        const dx = next.x - b.x;
        const walk = { move: { x: Math.sign(dx), y: 0 } };
        let input: unknown;
        if (last === -1) {
          // 바닥: 첫 발판 아래로 가서 똑바로 뛴다
          input = Math.abs(dx) < 0.3 ? jump : walk;
        } else {
          // 다음 발판 쪽으로 걷다가 끝을 떠나는 걸음에 뛴다, 공중에서도 계속 그쪽으로
          const leaves = b.on !== null && rules.step(w, b, walk, DT).on === null;
          input = leaves ? { ...walk, action1: true } : walk;
        }
        b = rules.step(w, b, input, DT);
        steps++;
      }
      expect(rules.finished(w, b)).toBe(true);
      times.push(Math.round(steps * DT) / 1000);
    }
    console.log(`bot climb seconds: min ${Math.min(...times)} max ${Math.max(...times)}`);
  });

  it("먼저 닿은 순, 못 오른 사람은 공동 꼴찌이고 기록이 없다", () => {
    const b = floorBody(0);
    expect(
      rules.ranking([
        // 60Hz 걸음: 1800걸음 = 30초, 1500걸음 = 25초
        { playerId: "a", body: b, finishedStep: 1800 },
        { playerId: "b", body: b },
        { playerId: "c", body: b, finishedStep: 1500 },
        { playerId: "d", body: b },
      ]),
    ).toEqual([
      { playerId: "c", rank: 1, value: 25_000 },
      { playerId: "a", rank: 2, value: 30_000 },
      { playerId: "b", rank: 4, value: 0, noRecord: true },
      { playerId: "d", rank: 4, value: 0, noRecord: true },
    ]);
  });

  it("encode → decode가 같다", () => {
    const b: PatienceStairsBody = {
      index: 3,
      x: -1.2,
      y: 7.5,
      vy: -3,
      on: null,
      facing: -1,
      moving: true,
      coyote: 50,
      t: 37,
      hit: 250,
      kx: -2.5,
    };
    expect(rules.decode(JSON.parse(JSON.stringify(rules.encode(b))))).toEqual(b);
    expect(() => rules.decode({ x: "1" })).toThrow();
  });
});

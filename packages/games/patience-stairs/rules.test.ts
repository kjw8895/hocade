// M5-31: 인내의 계단 규칙 (docs/GAMES.md, SPEC Q72) — 계약, 발판 생성, 점프·착지·뚫고 오르기, 꼭대기, 순위
import { createRng } from "@hocade/shared";
import { checkLaneContract } from "@hocade/shared/testing";
import { describe, expect, it } from "vitest";
import { manifest } from "./manifest";
import {
  DEFAULT_CONFIG as C,
  jumpSpeed,
  rules,
  type PatienceStairsBody,
  type PatienceStairsWorld,
} from "./rules";

const DT = 50;
const jump = { move: { x: 0, y: 0 }, action1: true };
const still = { move: { x: 0, y: 0 } };
const right = { move: { x: 1, y: 0 } };

/** 손으로 만든 무대: 발판 a(가운데, 2.0), b(가운데, 4.0) */
const twoUp: PatienceStairsWorld = {
  width: 8,
  platforms: [
    { x: 0, y: 2, w: 1.6 },
    { x: 0, y: 4, w: 1.6 },
  ],
};
const floorBody = (x = 0): PatienceStairsBody => ({
  index: 0,
  x,
  y: 0,
  vy: 0,
  on: -1,
  facing: 1,
  moving: false,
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

  it("30개, 폭 1.6, 세 줄(±2.5·0) 위에, 바로 위 발판과 높이 차 1.4~2.0", () => {
    for (const w of worlds) {
      expect(w.platforms).toHaveLength(30);
      let prev = 0;
      for (const p of w.platforms) {
        expect(p.w).toBe(1.6);
        expect([-2.5, 0, 2.5]).toContain(p.x);
        expect(p.y - prev).toBeGreaterThanOrEqual(1.4 - 1e-9);
        expect(p.y - prev).toBeLessThanOrEqual(2.0 + 1e-9);
        prev = p.y;
      }
    }
  });

  it("다음 발판은 같은 줄이나 바로 옆 줄이다 (양 끝 줄 사이는 한 번에 못 건넌다)", () => {
    for (const w of worlds) {
      for (let k = 1; k < w.platforms.length; k++) {
        expect(Math.abs(w.platforms[k]!.x - w.platforms[k - 1]!.x)).toBeLessThanOrEqual(2.5);
      }
    }
  });

  it("꼭대기는 약 50칸 (30 × 1.4~2.0 = 42~60)", () => {
    const tops = worlds.map((w) => w.platforms.at(-1)!.y);
    expect(Math.min(...tops)).toBeGreaterThanOrEqual(42);
    expect(Math.max(...tops)).toBeLessThanOrEqual(60);
  });

  it("모두 바닥에서 시작하고 벽 안에 선다 (12명)", () => {
    const w = worlds[0]!;
    for (let i = 0; i < 12; i++) {
      const b = rules.start(w, { id: `p${i}`, index: i }, C);
      expect(b).toMatchObject({ y: 0, vy: 0, on: -1 });
      expect(Math.abs(b.x)).toBeLessThanOrEqual(w.width / 2 - C.radius);
    }
  });
});

describe("움직임 (Q72)", () => {
  it("점프 높이는 2.6칸이다 (누르는 길이와 상관없이 고정)", () => {
    const { trace } = run(twoUp, floorBody(3), jump, 1);
    let b = trace[0]!;
    let top = b.y;
    // 놓고 떨어질 때까지
    for (let k = 0; k < 40 && b.on === null; k++) {
      b = rules.step(twoUp, b, still, DT);
      top = Math.max(top, b.y);
    }
    expect(jumpSpeed(C)).toBeCloseTo(Math.sqrt(2 * 30 * 2.6), 9);
    // 걸음 사이에 정점이 있으면 조금 낮게 찍힌다 (최대 g·dt²/8 ≈ 0.01)
    expect(top).toBeGreaterThan(2.55);
    expect(top).toBeLessThanOrEqual(2.6 + 1e-9);
    expect(b).toMatchObject({ y: 0, on: -1 });
  });

  it("아래에서는 발판을 뚫고 올라가고, 내려오면서 그 위에 선다", () => {
    const up = run(twoUp, floorBody(0), jump, 1).body;
    const { body, trace } = run(twoUp, up, still, 30);
    // 올라가는 동안 발판 높이(2.0)를 지나간다
    expect(trace.some((b) => b.y > 2 && b.vy > 0)).toBe(true);
    expect(body).toMatchObject({ y: 2, on: 0, vy: 0 });
  });

  it("빠르게 떨어져도 발판을 뚫고 지나가지 않는다 (한 걸음에 지나간 구간으로 판정)", () => {
    const falling: PatienceStairsBody = { ...floorBody(0), y: 2.3, vy: -C.maxFall, on: null };
    // 한 걸음에 0.75칸을 내려가 2.0을 건너뛰지만 그 위에 선다
    expect(rules.step(twoUp, falling, still, DT)).toMatchObject({ y: 2, on: 0 });
  });

  it("낙하 속도는 초당 15칸을 넘지 않는다", () => {
    const high: PatienceStairsBody = { ...floorBody(3), y: 50, on: null };
    const { trace } = run(twoUp, high, still, 40);
    expect(Math.min(...trace.map((b) => b.vy))).toBeGreaterThanOrEqual(-C.maxFall);
  });

  it("발판 끝을 걸어 나가면 아래 발판(없으면 바닥)으로 떨어진다", () => {
    const onB: PatienceStairsBody = { ...floorBody(0), y: 4, on: 1 };
    const { body } = run(twoUp, onB, right, 40);
    expect(body).toMatchObject({ y: 0, on: -1 }); // 오른쪽으로 걸어 a(가운데)도 지나쳐 바닥
    const { body: back } = run(twoUp, onB, right, 4); // 0.8칸 = 끝
    expect(back.on).toBe(1);
  });

  it("공중에서도 같은 속도로 좌우로 움직이고, 벽에서 멈춘다", () => {
    const up = run(twoUp, floorBody(0), jump, 1).body;
    const air = rules.step(twoUp, up, right, DT);
    expect(air.on).toBeNull();
    expect(air.x - up.x).toBeCloseTo(C.speed * 0.05, 9);
    const { body } = run(twoUp, floorBody(0), right, 40);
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

  it("시드로 만든 무대도 점프만으로 꼭대기까지 오를 수 있다 (발판 아래로 가서 뛰기)", () => {
    for (let s = 1; s <= 20; s++) {
      const w = rules.world(createRng(s), C);
      let b = rules.start(w, { id: "p0", index: 0 }, C);
      let steps = 0;
      /** 마지막으로 서 있던 발판 (바닥 -1) */
      let last = -1;
      while (!rules.finished(w, b) && steps < 60 * 20) {
        if (b.on !== null) last = b.on;
        // 다음 발판 쪽으로 가며 점프 (60초 안에)
        const next = w.platforms[last + 1]!;
        const dx = next.x - b.x;
        const input = { move: { x: Math.abs(dx) < 0.1 ? 0 : Math.sign(dx), y: 0 }, action1: true };
        b = rules.step(w, b, input, DT);
        steps++;
      }
      expect(rules.finished(w, b)).toBe(true);
    }
  });

  it("먼저 닿은 순, 못 오른 사람은 공동 꼴찌이고 기록이 없다", () => {
    const b = floorBody(0);
    expect(
      rules.ranking([
        { playerId: "a", body: b, finishedStep: 600 },
        { playerId: "b", body: b },
        { playerId: "c", body: b, finishedStep: 500 },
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
    };
    expect(rules.decode(JSON.parse(JSON.stringify(rules.encode(b))))).toEqual(b);
    expect(() => rules.decode({ x: "1" })).toThrow();
  });
});

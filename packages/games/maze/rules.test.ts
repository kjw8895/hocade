import { createRng, type StandardInput } from "@hocade/shared";
import { checkLaneContract } from "@hocade/shared/testing";
import { describe, expect, it } from "vitest";
import { manifest } from "./manifest";
import {
  breakTarget,
  CONFIGS,
  DEFAULT_CONFIG,
  rules,
  shortestPath,
  type MazeBody,
  type MazeWorld,
} from "./rules";

const STEP = 1000 / manifest.tickRate;
const cfg = CONFIGS.normal;

/** 그림으로 무대 만들기: # = 벽, 나머지 = 길. S = 시작, G = 도착 */
function draw(rows: string[]): MazeWorld {
  const height = rows.length;
  const width = rows[0]!.length;
  const cells: number[] = [];
  let start = { x: 1, y: 1 };
  let goal = { x: 1, y: 1 };
  rows.forEach((row, y) =>
    [...row].forEach((ch, x) => {
      cells.push(ch === "#" ? 1 : 0);
      if (ch === "S") start = { x, y };
      if (ch === "G") goal = { x, y };
    }),
  );
  return {
    width,
    height,
    cells,
    broken: [],
    start,
    goal,
    speed: cfg.speed,
    radius: cfg.radius,
    breakReach: cfg.breakReach,
  };
}

const body = (over: Partial<MazeBody> = {}): MazeBody => ({
  index: 0,
  x: 1,
  y: 1,
  fx: 0,
  fy: -1,
  facing: 1,
  moving: false,
  breaks: 1,
  held: false,
  ...over,
});
const move = (x: number, y: number, action1 = false): StandardInput => ({
  move: { x, y },
  ...(action1 ? { action1: true } : {}),
});
/** n걸음 같은 입력 */
function walk(w: MazeWorld, b: MazeBody, input: StandardInput | undefined, n: number): MazeBody {
  let out = b;
  for (let i = 0; i < n; i++) out = rules.step(w, out, input, STEP);
  return out;
}
const cell = (w: MazeWorld, x: number, y: number) => y * w.width + x;

describe("미로탈출 계약", () => {
  it("사람마다 진행 계약 테스트를 통과한다 (공유 사건 포함)", () => {
    expect(checkLaneContract(manifest, rules)).toEqual([]);
  });
});

describe("미로 생성 (SPEC Q79)", () => {
  it("같은 시드면 같은 미로, 다른 시드면 다른 미로", () => {
    expect(rules.world(createRng(7), cfg)).toEqual(rules.world(createRng(7), cfg));
    expect(rules.world(createRng(7), cfg).cells).not.toEqual(rules.world(createRng(8), cfg).cells);
  });

  it("15×23칸, 시작 아래 왼쪽 (1, 21)·도착 위 오른쪽 (13, 1), 바깥 테두리는 모두 벽", () => {
    const w = rules.world(createRng(1), cfg);
    expect([w.width, w.height, w.start, w.goal]).toEqual([
      15,
      23,
      { x: 1, y: 21 },
      { x: 13, y: 1 },
    ]);
    for (let x = 0; x < w.width; x++) {
      expect(w.cells[cell(w, x, 0)]).toBe(1);
      expect(w.cells[cell(w, x, w.height - 1)]).toBe(1);
    }
    for (let y = 0; y < w.height; y++) {
      expect(w.cells[cell(w, 0, y)]).toBe(1);
      expect(w.cells[cell(w, w.width - 1, y)]).toBe(1);
    }
  });

  it("시드 300개 모두: 도착할 수 있고, 최단 경로가 80칸 이상이고, 완전 미로(길 칸이 나무 모양)다", () => {
    for (let seed = 1; seed <= 300; seed++) {
      const w = rules.world(createRng(seed), cfg);
      expect(shortestPath(w), `seed ${seed}`).toBeGreaterThanOrEqual(80);
      // 완전 미로: 길 칸 수 − 1 = 이웃한 길 칸 쌍 수 (고리가 없고 모두 이어져 있다)
      let open = 0;
      let edges = 0;
      for (let y = 0; y < w.height; y++) {
        for (let x = 0; x < w.width; x++) {
          if (w.cells[cell(w, x, y)] !== 0) continue;
          open++;
          if (w.cells[cell(w, x + 1, y)] === 0) edges++;
          if (w.cells[cell(w, x, y + 1)] === 0) edges++;
        }
      }
      expect(edges, `seed ${seed}`).toBe(open - 1);
    }
  });

  it("복잡도 기준이 없으면 짧은 미로도 나온다 (기준이 실제로 걸러 낸다)", () => {
    const lens = Array.from({ length: 300 }, (_, s) =>
      shortestPath(rules.world(createRng(s + 1), { ...cfg, minPath: 0 })),
    );
    expect(Math.min(...lens)).toBeLessThan(80);
  });
});

describe("움직임 (SPEC Q79)", () => {
  // 가로 통로와 세로 통로가 만나는 작은 미로
  const w = draw([
    "#######", //
    "#.....#",
    "###.###",
    "###.###",
    "#######",
  ]);

  it("초당 4.5칸: 1초(60걸음) 오른쪽으로 가면 4.5칸 간다 (벽에 닿기 전)", () => {
    const wide = draw(["#########", "#.......#", "#########"]);
    const b = walk(wide, body({ x: 1, y: 1 }), move(1, 0), 40);
    expect(b.x).toBeCloseTo(1 + (4.5 * 40) / 60, 9);
  });

  it("벽에 닿으면 몸 반지름만큼 떨어져 멈춘다", () => {
    const b = walk(w, body({ x: 1, y: 1 }), move(1, 0), 200);
    expect(b.x).toBeCloseTo(5 + 0.5 - 0.3, 6);
    expect(b.y).toBe(1);
  });

  it("바라보는 방향은 상하좌우 하나: 더 많이 움직인(민) 쪽, 같으면 가로, 마지막 방향을 기억한다", () => {
    const b = rules.step(w, body({ x: 2, y: 1 }), move(0.7, 0.7), STEP);
    expect([b.fx, b.fy, b.facing]).toEqual([1, 0, 1]);
    const c = rules.step(w, b, move(-0.2, -0.9), STEP);
    expect([c.fx, c.fy, c.facing]).toEqual([0, -1, 1]);
    const d = rules.step(w, c, undefined, STEP);
    expect([d.fx, d.fy, d.moving]).toEqual([0, -1, false]);
  });

  // M5-80: 대각선의 작은 쪽 성분을 버려서, 위로 가다 11시로 밀어도 왼쪽으로 꺾지 않았다 (2026-12-03 사용자 보고).
  // 대각선이면 비스듬히 가고, 막힌 축은 벽을 따라 미끄러진다 (봄버맨처럼)
  describe("대각선으로 밀면 벽을 따라 미끄러지다 비스듬히 꺾어 들어간다 (M5-80)", () => {
    /** 11시: 위가 크고 왼쪽이 작다. 10시: 왼쪽이 크고 위가 작다 */
    const at11 = move(-0.5, -0.866);
    const at10 = move(-0.866, -0.5);
    /** 세로 통로 아래 (3, y)에서 위로 가는 중 */
    const goingUp = (y: number) => body({ x: 3, y, fx: 0, fy: -1, moving: true });
    /** 하위 걸음 하나 (60Hz 0.075칸의 절반) */
    const SUB = (4.5 * STEP) / 1000 / 2;
    /** 벽 면 face(칸 경계 ± 반지름 0.3)에 닿아 멈췄다. 하위 걸음 하나 안쪽에서 멈춘다 */
    const atFace = (v: number, face: number) => {
      expect(v).toBeGreaterThanOrEqual(face - 1e-9);
      expect(v).toBeLessThanOrEqual(face + SUB);
    };
    /** 걸음마다 몸 기록 */
    const trail = (world: MazeWorld, from: MazeBody, input: StandardInput, n: number) => {
      const out = [from];
      for (let i = 0; i < n; i++) out.push(rules.step(world, out.at(-1)!, input, STEP));
      return out;
    };
    /** 비스듬히 움직인 걸음이 있다 (두 축 모두 0.01칸 넘게) */
    const slanted = (bs: MazeBody[]) =>
      bs.some(
        (b, i) =>
          i > 0 && Math.abs(b.x - bs[i - 1]!.x) > 0.01 && Math.abs(b.y - bs[i - 1]!.y) > 0.01,
      );

    it("ㄱ자 코너: 위로 가다 11시로 밀면 모서리를 비스듬히 돌아 왼쪽 끝까지 간다", () => {
      const bs = trail(w, goingUp(3), at11, 60);
      const b = bs.at(-1)!;
      atFace(b.x, 0.8);
      atFace(b.y, 0.8); // 위쪽 성분이 남아 위 벽에 붙어 미끄러진다
      expect([b.fx, b.fy]).toEqual([-1, 0]);
      expect(slanted(bs)).toBe(true);
    });

    // 위도 열린 갈림길: (3, 2)에서 왼쪽 길이 갈라지고 위로도 이어진다
    const tee = draw([
      "#######", //
      "###.###",
      "#...###",
      "###.###",
      "###.###",
      "#######",
    ]);

    for (const [name, input] of [
      ["11시", at11],
      ["10시", at10],
    ] as const) {
      it(`위도 열린 갈림길: ${name}로 밀고 올라가면 왼쪽 벽을 따라 오르다 비스듬히 왼쪽 길로 들어간다`, () => {
        const bs = trail(tee, goingUp(4), input, 90);
        // 갈림길 전: 왼쪽 벽(면 2.8)에 붙어 위로 미끄러진다 (왼쪽 성분이 막혀도 멈추지 않는다)
        const before = bs.find((b) => b.y < 3 && b.y > 2.6)!;
        atFace(before.x, 2.8);
        expect([before.fx, before.fy]).toEqual([0, -1]);
        const b = bs.at(-1)!;
        atFace(b.x, 0.8);
        atFace(b.y, 1.8); // 왼쪽 길 위 벽에 붙어 있다
        expect(slanted(bs)).toBe(true);
      });
    }

    it("네 갈래 교차로: 되돌아가거나 떨지 않고 왼쪽·위로만 움직인다", () => {
      const cross = draw([
        "#######", //
        "###.###",
        "#.....#",
        "###.###",
        "###.###",
        "#######",
      ]);
      const bs = trail(cross, goingUp(4), at11, 90);
      bs.forEach((b, i) => {
        if (i === 0) return;
        expect(b.x).toBeLessThanOrEqual(bs[i - 1]!.x + 1e-9);
        expect(b.y).toBeLessThanOrEqual(bs[i - 1]!.y + 1e-9);
      });
      atFace(bs.at(-1)!.x, 0.8);
    });

    // 움직이던 중이 아니면 벽에 붙어 있지 않으므로, 두 길이 다 열려 있으면 더 많이 민 쪽 길로 들어간다
    it("멈춰 있던 갈림길 가운데에서는 더 많이 민 쪽 길로 들어간다 (11시 위, 10시 왼쪽)", () => {
      const still = body({ x: 3, y: 2, fx: 0, fy: -1, moving: false });
      const up = walk(tee, still, at11, 60);
      expect(up.x).toBeGreaterThan(2.5);
      atFace(up.y, 0.8);
      const left = walk(tee, still, at10, 60);
      atFace(left.x, 0.8);
      atFace(left.y, 1.8);
    });

    it("막히지 않으면 민 방향 그대로 비스듬히, 속도는 초당 4.5칸 그대로", () => {
      const room = draw(["#######", "#.....#", "#.....#", "#.....#", "#.....#", "#######"]);
      const a = body({ x: 2, y: 4 });
      const b = rules.step(room, a, at11, STEP);
      expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeCloseTo((4.5 * STEP) / 1000, 9);
      expect((a.x - b.x) / (a.y - b.y)).toBeCloseTo(0.5 / 0.866, 6);
      expect([b.fx, b.fy, b.facing]).toEqual([0, -1, -1]);
    });

    it("22.5°보다 덜 기울이면 대각선이 아니다: 위로만 가서 갈림길을 지나친다", () => {
      const b = walk(tee, goingUp(4), move(-0.3, -0.954), 90);
      expect(b.x).toBeCloseTo(3, 9);
      atFace(b.y, 0.8);
    });
  });

  it("모서리 보정: 통로 가운데에서 조금 비껴 있어도 꺾어 들어간다", () => {
    // 갈림길 (3, 1)보다 0.2칸 왼쪽에서 아래로 → 가운데로 당겨져 세로 통로로 들어간다
    const b = walk(w, body({ x: 2.8, y: 1 }), move(0, 1), 40);
    expect(b.x).toBeCloseTo(3, 9);
    expect(b.y).toBeGreaterThan(2);
  });

  it("벽 쪽으로 밀면 옆으로 끌려가지 않고 멈춘다 (하위 걸음 하나 안쪽에서)", () => {
    const b = walk(w, body({ x: 1.5, y: 1 }), move(0, -1), 30);
    expect(b.x).toBeCloseTo(1.5, 9);
    const touch = 1 - 0.5 + 0.3;
    const sub = (4.5 * STEP) / 1000 / 2; // 60Hz 걸음 0.075칸을 하위 걸음 2개로
    expect(b.y).toBeGreaterThanOrEqual(touch);
    expect(b.y).toBeLessThanOrEqual(touch + sub);
  });

  it("이상한 이동 값(문자열·NaN·null)은 0으로 본다", () => {
    const b0 = body({ x: 2, y: 1 });
    for (const bad of [
      { move: { x: "1", y: null } },
      { move: { x: Number.NaN, y: Infinity } },
      { move: null },
      "up",
      null,
      42,
    ]) {
      const b = rules.step(w, b0, bad, STEP);
      expect([b.x, b.y, b.moving]).toEqual([2, 1, false]);
    }
  });

  it("12명 모두 시작 칸 가운데 같은 자리에서 시작한다", () => {
    const world = rules.world(createRng(3), cfg);
    const bodies = Array.from({ length: 12 }, (_, i) =>
      rules.start(world, { id: `p${i}`, index: i }, cfg),
    );
    for (const b of bodies) expect([b.x, b.y, b.breaks]).toEqual([1, 21, 1]);
  });
});

describe("벽 부수기 (SPEC Q79)", () => {
  // 오른쪽 벽 (3, 1) 너머로 길이 이어진다. (3, 1)은 안쪽 벽, (0, 1)은 바깥 테두리
  const w = draw([
    "#######", //
    "#..#..#",
    "#######",
  ]);
  const wall = cell(w, 3, 1);

  it("앞(마지막 이동 방향)이 안쪽 벽이고 0.6칸 안이면 부순다: 횟수를 쓰고 broke를 남긴다", () => {
    const b = walk(w, body({ x: 1, y: 1 }), move(1, 0), 60); // 벽 앞까지
    const hit = rules.step(w, b, { action1: true }, STEP);
    expect([hit.breaks, hit.broke]).toEqual([0, wall]);
    expect(rules.emit(w, b, hit)).toEqual({ cell: wall });
    // 다음 걸음에는 broke가 없다
    expect(rules.step(w, hit, undefined, STEP).broke).toBeUndefined();
  });

  it("부순 걸음에는 아직 막혀 있고, 사건을 반영한 무대에서는 지나간다", () => {
    const b = walk(w, body({ x: 1, y: 1 }), move(1, 0), 60);
    const hit = rules.step(w, b, move(1, 0, true), STEP);
    expect(hit.x).toBeCloseTo(b.x, 9);
    const opened = rules.apply(w, rules.emit(w, b, hit));
    expect(opened.cells[wall]).toBe(0);
    expect(opened.broken).toEqual([wall]);
    expect(walk(opened, hit, move(1, 0), 60).x).toBeGreaterThan(4);
    // 옛 무대는 그대로 (apply는 새 무대를 만든다)
    expect(w.cells[wall]).toBe(1);
  });

  it("벽에서 0.6칸보다 멀면 부수지 않고 횟수도 쓰지 않는다", () => {
    const b = body({ x: 1.85, y: 1, fx: 1, fy: 0 }); // 벽 면(2.5)까지 0.65
    const hit = rules.step(w, b, { action1: true }, STEP);
    expect([hit.breaks, hit.broke]).toEqual([1, undefined]);
    expect(breakTarget(w, body({ x: 1.95, y: 1, fx: 1, fy: 0 }))).toBe(wall); // 0.55
  });

  it("바깥 테두리 벽은 부술 수 없다", () => {
    const b = walk(w, body({ x: 2, y: 1 }), move(-1, 0), 60); // 왼쪽 테두리 앞
    const hit = rules.step(w, b, { action1: true }, STEP);
    expect([hit.breaks, hit.broke]).toEqual([1, undefined]);
    const up = rules.step(w, body({ x: 1, y: 1, fx: 0, fy: -1 }), { action1: true }, STEP);
    expect(up.breaks).toBe(1);
  });

  it("앞이 벽이 아니면(이미 부서진 벽 포함) 아무 일도 없고 횟수도 쓰지 않는다", () => {
    const opened = rules.apply(w, { cell: wall });
    const b = body({ x: 2, y: 1, fx: 1, fy: 0 });
    expect(rules.step(opened, b, { action1: true }, STEP)).toMatchObject({ breaks: 1 });
    expect(rules.step(w, body({ x: 1, y: 1, fx: 1, fy: 0 }), { action1: true }, STEP).breaks).toBe(
      1,
    );
  });

  it("한 번만: 다 쓰면 다른 벽 앞에서 눌러도 부수지 않는다", () => {
    const b = body({ x: 2, y: 1, fx: 1, fy: 0, breaks: 0 });
    expect(rules.step(w, b, { action1: true }, STEP).broke).toBeUndefined();
  });

  it("누른 순간에만 부순다: 누른 채 벽에 다가가면 부수지 않고, 뗐다 누르면 부순다", () => {
    let b = rules.step(w, body({ x: 1, y: 1 }), move(1, 0, true), STEP); // 벽에서 멀 때 누름
    b = walk(w, b, move(1, 0, true), 60); // 누른 채 벽 앞까지
    expect([b.breaks, b.broke]).toEqual([1, undefined]);
    b = rules.step(w, b, move(1, 0), STEP); // 뗌
    b = rules.step(w, b, move(1, 0, true), STEP); // 다시 누름
    expect([b.breaks, b.broke]).toEqual([0, wall]);
  });

  it("apply는 모양이 이상한 사건·바깥 테두리·길·범위 밖을 무시하고 무대를 그대로 돌려준다", () => {
    for (const bad of [
      null,
      "x",
      {},
      { cell: "3" },
      { cell: 1.5 },
      { cell: -1 },
      { cell: 999 },
      { cell: cell(w, 0, 1) }, // 바깥 테두리
      { cell: cell(w, 1, 1) }, // 길
    ]) {
      expect(rules.apply(w, bad)).toBe(w);
    }
  });
});

describe("도착·순위", () => {
  /** BFS로 찾은 최단 경로의 칸 목록 (시작 → 도착) */
  function path(w: MazeWorld): { x: number; y: number }[] {
    const prev = new Map<number, number>([[cell(w, w.start.x, w.start.y), -1]]);
    const queue = [cell(w, w.start.x, w.start.y)];
    for (let i = 0; i < queue.length; i++) {
      const c = queue[i]!;
      for (const d of [1, -1, w.width, -w.width]) {
        const n = c + d;
        if (w.cells[n] === 0 && !prev.has(n)) {
          prev.set(n, c);
          queue.push(n);
        }
      }
    }
    const out: { x: number; y: number }[] = [];
    for (let c = cell(w, w.goal.x, w.goal.y); c !== -1; c = prev.get(c)!) {
      out.unshift({ x: c % w.width, y: Math.floor(c / w.width) });
    }
    return out;
  }

  it("최단 경로를 따라가면 도착하고, 걸리는 시간은 최단 경로 ÷ 초당 4.5칸 정도다", () => {
    for (const seed of [1, 2, 3]) {
      const w = rules.world(createRng(seed), cfg);
      const route = path(w);
      let b = rules.start(w, { id: "p0", index: 0 }, cfg);
      let steps = 0;
      let k = 1;
      while (!rules.finished(w, b) && steps < 60 * 60) {
        const t = route[k]!;
        if (Math.abs(b.x - t.x) < 0.04 && Math.abs(b.y - t.y) < 0.04) k++;
        const to = route[Math.min(k, route.length - 1)]!;
        const dx = to.x - b.x;
        const dy = to.y - b.y;
        b = rules.step(
          w,
          b,
          Math.abs(dx) > Math.abs(dy) ? move(Math.sign(dx), 0) : move(0, Math.sign(dy)),
          STEP,
        );
        steps++;
      }
      expect(rules.finished(w, b), `seed ${seed}`).toBe(true);
      const ideal = ((route.length - 1.5) / DEFAULT_CONFIG.speed) * 60; // 도착 칸 가운데 전에 끝난다
      expect(steps, `seed ${seed}`).toBeGreaterThanOrEqual(Math.floor(ideal) - 2);
      expect(steps, `seed ${seed}`).toBeLessThan(ideal * 1.1);
      expect(steps * STEP, `seed ${seed}`).toBeGreaterThan(((80 - 1) / 4.5) * 1000 - 1);
    }
  });

  it("도착 칸에 몸 가운데가 들어가면 끝", () => {
    const w = rules.world(createRng(1), cfg);
    expect(rules.finished(w, body({ x: 13.4, y: 1.2 }))).toBe(true);
    expect(rules.finished(w, body({ x: 12.4, y: 1 }))).toBe(false);
  });

  it("먼저 도착한 순, 같은 걸음이면 공동, 못 도착한 사람은 공동 꼴찌", () => {
    const b = body();
    expect(
      rules
        .ranking([
          { playerId: "a", body: b, finishedStep: 2000 },
          { playerId: "b", body: b },
          { playerId: "c", body: b, finishedStep: 1500 },
          { playerId: "d", body: b, finishedStep: 1500 },
          { playerId: "e", body: b },
        ])
        .map((e) => [e.playerId, e.rank]),
    ).toEqual([
      ["c", 1],
      ["d", 1],
      ["a", 3],
      ["b", 5],
      ["e", 5],
    ]);
  });
});

describe("스냅샷", () => {
  it("encode → decode가 같고, 잘못된 모양은 거부한다", () => {
    const b = body({ x: 3.25, y: 7.5, fx: -1, fy: 0, facing: -1, moving: true, broke: 40 });
    expect(rules.decode(JSON.parse(JSON.stringify(rules.encode(b))))).toEqual(b);
    expect(() => rules.decode({ ...b, fx: 2 })).toThrow();
    expect(() => rules.decode({ ...b, held: "no" })).toThrow();
    expect(() => rules.decode(null)).toThrow();
  });
});

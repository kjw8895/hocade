import { boardEntries, createRng, rankByValue, type Rng } from "@hocade/shared";
import { checkBoardContract } from "@hocade/shared/testing";
import { describe, expect, it } from "vitest";
import { manifest } from "./manifest";
import { CENTER, grade, parsePath, POINTS, resample, rules, touchesX, type Point } from "./rules";

const board = rules.board();
const cfg = rules.config();

/**
 * 원(또는 타원·흔들린 원)을 따라가는 점 목록. turn은 바퀴 수, squash는 가로 배율, wobble은 반지름 흔들림 비율
 * (각도마다 sin으로 흔들어 결정적이다), step은 점 간격(라디안)
 */
function loop(
  opts: {
    cx?: number;
    cy?: number;
    r?: number;
    turn?: number;
    squash?: number;
    wobble?: number;
    start?: number;
    step?: number;
  } = {},
): Point[] {
  const { cx = CENTER, cy = CENTER, r = 300, turn = 1, squash = 1, wobble = 0 } = opts;
  const start = opts.start ?? -Math.PI / 2;
  const step = opts.step ?? 0.02;
  const out: Point[] = [];
  const end = start + turn * 2 * Math.PI;
  for (let a = start; a <= end + 1e-9; a += step) {
    const rr = r * (1 + wobble * Math.sin(a * 5));
    out.push([cx + Math.cos(a) * rr * squash, cy + Math.sin(a) * rr]);
  }
  return out;
}

const value = (points: Point[]) => grade(resample(points)).value;

function randomCircle(rng: Rng) {
  return {
    path: resample(
      loop({
        cx: rng.int(380, 620),
        cy: rng.int(380, 620),
        r: rng.int(100, 420),
        turn: rng.int(60, 110) / 100,
        wobble: rng.int(0, 20) / 100,
      }),
    ),
  };
}

describe("circle-draw 계약", () => {
  it("판형 계약 테스트를 통과한다", () => {
    expect(
      checkBoardContract(manifest, rules, { randomMove: (_b, rng) => randomCircle(rng) }),
    ).toEqual([]);
  });
});

describe("circle-draw 다시 찍기", () => {
  it("길이를 따라 64점, 처음·끝 점을 지키고 판 안 정수 좌표", () => {
    const path = resample(loop({ turn: 0.5 }));
    expect(path).toHaveLength(POINTS * 2);
    expect(path.slice(0, 2)).toEqual([500, 200]);
    expect(path.slice(-2)).toEqual([500, 800]);
    expect(path.every((v) => Number.isInteger(v) && v >= 0 && v <= 1000)).toBe(true);
    // 판 밖 점은 판 가장자리로 자른다
    const out = resample(
      [
        [-50, 1200],
        [2000, -10],
      ],
      8,
    );
    expect(out.slice(0, 2)).toEqual([0, 1000]);
    expect(out.slice(-2)).toEqual([1000, 0]);
    expect(out.every((v) => v >= 0 && v <= 1000)).toBe(true);
  });

  it("그리는 속도(점 간격)가 달라도 같은 모양이면 점수가 거의 같다", () => {
    const fine = value(loop({ step: 0.005, wobble: 0.03 }));
    const coarse = value(loop({ step: 0.15, wobble: 0.03 }));
    expect(Math.abs(fine - coarse)).toBeLessThanOrEqual(10);
  });

  it("한 점만 누른 선은 같은 점 n개", () => {
    expect(resample([[10, 20]], 8)).toEqual([
      10, 20, 10, 20, 10, 20, 10, 20, 10, 20, 10, 20, 10, 20, 10, 20,
    ]);
  });
});

describe("circle-draw 점수", () => {
  it("정원은 99% 이상, 흔들림·타원일수록 낮다 (docs/GAMES.md 예시 값)", () => {
    const perfect = value(loop());
    const wobble2 = value(loop({ wobble: 0.02 }));
    const wobble5 = value(loop({ wobble: 0.05 }));
    const ellipse = value(loop({ squash: 1.2 }));
    const wobble10 = value(loop({ wobble: 0.1 }));
    expect(perfect).toBeGreaterThanOrEqual(990);
    expect(wobble2).toBeGreaterThanOrEqual(960);
    expect(wobble2).toBeLessThanOrEqual(975);
    expect(wobble5).toBeGreaterThanOrEqual(915);
    expect(wobble5).toBeLessThanOrEqual(935);
    expect(ellipse).toBeGreaterThanOrEqual(840);
    expect(ellipse).toBeLessThanOrEqual(870);
    expect(perfect).toBeGreaterThan(wobble2);
    expect(wobble2).toBeGreaterThan(wobble5);
    expect(wobble5).toBeGreaterThan(ellipse);
    expect(ellipse).toBeGreaterThan(wobble10);
  });

  it("X를 다 감싸지 않으면 0%: 작은 원, 한쪽으로 치우친 원. 판정은 X 끝의 80%라 끝보다 조금 작아도 통과", () => {
    expect(grade(resample(loop({ r: 150 })))).toMatchObject({ value: 0, miss: "enclose" });
    expect(grade(resample(loop({ cx: 750, r: 200 })))).toMatchObject({ value: 0, miss: "enclose" });
    // 화면 X 끝은 200, 판정은 160: 반지름 175면 X 끝 안쪽이어도 통과
    expect(grade(resample(loop({ r: 175 })))).toMatchObject({ miss: null });
    expect(value(loop({ r: 175 }))).toBeGreaterThanOrEqual(980);
  });

  it("한 바퀴의 90%를 못 돌면 0% (X를 감싸는 큰 호여도)", () => {
    expect(grade(resample(loop({ r: 400, turn: 0.8 })))).toMatchObject({ value: 0, miss: "turn" });
    expect(grade(resample(loop({ r: 400, turn: 0.92 })))).toMatchObject({ miss: null });
  });

  it("끝이 시작에서 반지름의 15%보다 멀면 넘은 만큼 깎는다", () => {
    const closed = value(loop());
    // 0.95바퀴: 끝 간격 = 2·sin(0.05π) ≈ 0.313 → (0.313 − 0.15) × 30 ≈ 4.9% 감점
    const open = value(loop({ turn: 0.95 }));
    expect(closed - open).toBeGreaterThanOrEqual(40);
    expect(closed - open).toBeLessThanOrEqual(60);
    // 0.98바퀴: 간격 ≈ 0.126 → 감점 없음
    expect(Math.abs(closed - value(loop({ turn: 0.98 })))).toBeLessThanOrEqual(5);
  });

  it("같은 선이면 같은 점수, 점수는 0~999 정수", () => {
    const path = resample(loop({ wobble: 0.04, squash: 1.05 }));
    expect(grade(path)).toEqual(grade([...path]));
    const rng = createRng(3);
    for (let i = 0; i < 200; i++) {
      const v = grade(randomCircle(rng).path).value;
      expect(Number.isInteger(v) && v >= 0 && v <= 999).toBe(true);
    }
  });
});

describe("circle-draw 수 받기", () => {
  const good = { path: resample(loop()) };

  it("모양이 이상한 선은 받지 않는다", () => {
    const short = resample(loop(), 7);
    const long = resample(loop(), 65);
    const bad = [
      null,
      1,
      { path: "x" },
      { path: [1, 2, 3] },
      { path: short },
      { path: long },
      { path: [...good.path.slice(0, -1), 1001] },
      { path: [...good.path.slice(0, -1), -1] },
      { path: [...good.path.slice(0, -1), 3.5] },
      { path: [...good.path.slice(0, -1), "5"] },
    ];
    for (const m of bad) {
      expect(parsePath(m)).toBeNull();
      expect(rules.move(board, rules.start(), m)).toEqual({ path: null });
    }
    expect(parsePath({ path: resample(loop(), 8) })).toHaveLength(16);
    expect(parsePath(good)).toEqual(good.path);
  });

  it("첫 선 하나만 받고, 그 뒤 수는 무시한다. 그렸으면 done", () => {
    const p0 = rules.start();
    expect(rules.done(board, p0)).toBe(false);
    const p1 = rules.move(board, p0, good);
    expect(p1).toEqual({ path: good.path });
    expect(rules.done(board, p1)).toBe(true);
    expect(rules.move(board, p1, { path: resample(loop({ r: 400 })) })).toBe(p1);
  });

  it("공유 판에도 첫 선 하나만 사람별로 적는다", () => {
    const s0 = rules.shared();
    const me = { id: "a", index: 0 };
    const s1 = rules.share(board, s0, me, good);
    expect(s1).toEqual({ paths: { a: good.path } });
    expect(s0).toEqual({ paths: {} });
    expect(rules.share(board, s1, me, { path: resample(loop({ r: 400 })) })).toBe(s1);
    expect(rules.share(board, s1, { id: "b", index: 1 }, { path: [1] })).toBe(s1);
    const s2 = rules.share(board, s1, { id: "b", index: 1 }, good);
    expect(Object.keys(s2.paths)).toEqual(["a", "b"]);
  });
});

describe("circle-draw 채점", () => {
  const endMs = manifest.durationSec * 1000;
  const rank = (plays: Record<string, { path: number[] | null }>) =>
    rankByValue(
      boardEntries(rules, board, Object.keys(plays), plays, cfg, endMs),
      manifest.scoring.order,
      manifest.scoring.tieBreak,
    );

  it("혼자: 그리면 점수, 안 그리면 탈락", () => {
    const path = resample(loop({ wobble: 0.05 }));
    expect(rank({ a: { path } })).toEqual([{ playerId: "a", rank: 1, value: grade(path).value }]);
    expect(rank({ a: { path: null } })).toEqual([
      { playerId: "a", rank: 1, value: 0, eliminated: true },
    ]);
  });

  it("2명: 동그란 쪽이 1등, 같은 점수면 공동, 안 그린 사람은 꼴찌 (0%보다 아래)", () => {
    const round = resample(loop());
    const egg = resample(loop({ squash: 1.2 }));
    const tiny = resample(loop({ r: 100 }));
    expect(rank({ a: { path: egg }, b: { path: round } }).map((e) => [e.playerId, e.rank])).toEqual(
      [
        ["b", 1],
        ["a", 2],
      ],
    );
    expect(rank({ a: { path: round }, b: { path: [...round] } }).map((e) => e.rank)).toEqual([
      1, 1,
    ]);
    const zero = rank({ a: { path: null }, b: { path: tiny } });
    expect(zero.find((e) => e.playerId === "b")).toMatchObject({ rank: 1, value: 0 });
    expect(zero.find((e) => e.playerId === "a")).toMatchObject({ rank: 2, eliminated: true });
  });

  it("12명: 점수 순서대로 순위", () => {
    const plays: Record<string, { path: number[] }> = {};
    for (let i = 0; i < 12; i++) plays[`p${i}`] = { path: resample(loop({ wobble: i * 0.01 })) };
    const ranking = rank(plays);
    expect(ranking).toHaveLength(12);
    expect(ranking.find((e) => e.playerId === "p0")!.rank).toBe(1);
    expect(ranking.find((e) => e.playerId === "p11")!.rank).toBe(12);
  });
});

describe("circle-draw X 건드림 알림", () => {
  it("판정 부분(가운데에서 160)을 지나거나 닿으면 참, 그 바깥 X 끝 근처는 거짓", () => {
    expect(touchesX([400, 400], [600, 600])).toBe(true);
    expect(touchesX([450, 550], [550, 450])).toBe(true);
    // 판정 지점(약 613, 387) 바로 옆
    expect(touchesX([615, 380], [620, 380])).toBe(true);
    // 판정 지점보다 바깥 (X 끝 200 = 약 641, 359)
    expect(touchesX([640, 360], [650, 350])).toBe(false);
    expect(touchesX([100, 100], [900, 100])).toBe(false);
    expect(touchesX([300, 500], [300, 600])).toBe(false);
  });
});

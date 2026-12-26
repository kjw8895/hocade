import { boardEntries, createRng, rankByValue } from "@hocade/shared";
import { checkBoardContract } from "@hocade/shared/testing";
import { describe, expect, it } from "vitest";
import { angleRad, ratioLine, W } from "./layout";
import { manifest } from "./manifest";
import {
  answerOf,
  ballAt,
  DOTS,
  EARLY_MS,
  GRACE_MS,
  rules,
  SCHEDULE,
  SIZE,
  STAGES,
  stageScore,
  VALUE_RANGE,
  type EyeballBoard,
  type EyeballPlay,
} from "./rules";

const board = rules.board(createRng(1));
const boards = Array.from({ length: 300 }, (_, i) => rules.board(createRng(i)));
/** 계산하기 쉬운 판: 점 50개, 도착 700, 각도 200°, 비율 40% */
const plain: EyeballBoard = {
  dots: Array.from({ length: 50 }, (_, i) => [i, i]),
  landing: { from: 100, to: 700, height: 300, cut: 50 },
  angle: { target: 200, dir: "cw" },
  ratio: { target: 40, len: 1000 },
};
const openAt = (stage: number) => SCHEDULE[stage]!.open;
const playAll = (b: EyeballBoard, values: (number | null)[]): EyeballPlay =>
  values.reduce<EyeballPlay>(
    (p, value, stage) => (value === null ? p : rules.move(b, p, { stage, value }, openAt(stage))),
    rules.start(),
  );

describe("eyeball 계약", () => {
  it("판형 계약 테스트를 통과한다", () => {
    expect(
      checkBoardContract(manifest, rules, {
        moves: 200,
        randomMove: (_b, rng) => {
          const stage = rng.int(0, 3);
          const [min, max] = VALUE_RANGE[stage]!;
          return { stage, value: rng.int(min, max) };
        },
      }),
    ).toEqual([]);
  });
});

describe("eyeball 문제", () => {
  it("같은 시드면 같은 문제", () => {
    expect(rules.board(createRng(1))).toEqual(board);
    expect(rules.board(createRng(2))).not.toEqual(board);
  });

  it("점은 40~80개이고 판 안에서 겹치지 않는다 (시드 300개)", () => {
    const counts = boards.map((b) => b.dots.length);
    expect(Math.min(...counts)).toBe(40);
    expect(Math.max(...counts)).toBe(80);
    // 쌍마다 expect를 부르면 50만 번이 넘어 느리다: 가장 가까운 거리와 가장자리를 구해 한 번만 본다
    let nearest = Infinity;
    for (const { dots } of boards) {
      dots.forEach(([x, y], i) => {
        for (let j = i + 1; j < dots.length; j++) {
          const [a, b] = dots[j]!;
          nearest = Math.min(nearest, (a - x) ** 2 + (b - y) ** 2);
        }
      });
    }
    expect(nearest).toBeGreaterThanOrEqual(DOTS.gap ** 2);
    const coords = boards.flatMap((b) => b.dots.flat());
    expect(coords.reduce((m, c) => Math.min(m, c), Infinity)).toBeGreaterThanOrEqual(DOTS.margin);
    expect(coords.reduce((m, c) => Math.max(m, c), 0)).toBeLessThanOrEqual(SIZE - DOTS.margin);
  });

  it("각도는 90° 배수, 비율은 25·50·75% 근처를 피하고 선은 판 안에 있다", () => {
    for (const { angle, ratio, landing } of boards) {
      expect(angle.target).toBeGreaterThanOrEqual(20);
      expect(angle.target).toBeLessThanOrEqual(340);
      for (const m of [90, 180, 270]) expect(Math.abs(angle.target - m)).toBeGreaterThanOrEqual(10);
      expect(ratio.target).toBeGreaterThanOrEqual(5);
      expect(ratio.target).toBeLessThanOrEqual(95);
      for (const m of [25, 50, 75]) expect(Math.abs(ratio.target - m)).toBeGreaterThanOrEqual(3);
      expect(ratio.len).toBeGreaterThanOrEqual(700);
      expect(ratio.len).toBeLessThanOrEqual(SIZE);
      expect(landing.cut).toBeGreaterThanOrEqual(45);
      expect(landing.cut).toBeLessThanOrEqual(60);
    }
    expect(new Set(boards.map((b) => b.angle.dir))).toEqual(new Set(["cw", "ccw"]));
  });

  it("포물선은 출발점에서 떠서 가운데가 가장 높고 도착 지점에 닿는다", () => {
    expect(ballAt(plain.landing, 0)).toEqual({ x: 100, y: 0 });
    expect(ballAt(plain.landing, 0.5)).toEqual({ x: 400, y: 300 });
    expect(ballAt(plain.landing, 1)).toEqual({ x: 700, y: 0 });
  });

  it("시간표: 단계가 겹치지 않고 마지막 공개까지 제한시간 안, 늦게 받는 시간은 공개보다 짧다", () => {
    SCHEDULE.forEach((t, i) => {
      expect(t.start).toBeLessThanOrEqual(t.open);
      expect(t.open).toBeLessThan(t.close);
      const next = SCHEDULE[i + 1]?.start ?? manifest.durationSec * 1000;
      expect(next - t.close).toBe(2_000);
    });
    expect(GRACE_MS).toBeLessThan(2_000);
  });
});

describe("eyeball 배치", () => {
  it("비율 선은 길이와 상관없이 화면 가운데에 있다", () => {
    for (const { ratio } of boards) {
      const { left, width } = ratioLine(ratio);
      expect(left + width / 2).toBeCloseTo(W / 2);
    }
  });

  it("각도는 왼쪽(9시 방향)에서 시작해 시계 방향이면 위로, 반시계 방향이면 아래로 돈다", () => {
    // 화면 좌표라 y는 아래로 커진다
    const at = (v: number, dir: "cw" | "ccw") => {
      const a = angleRad(v, dir);
      return [Math.round(Math.cos(a)), Math.round(Math.sin(a))].map((n) => n + 0);
    };
    expect(at(0, "cw")).toEqual([-1, 0]);
    expect(at(0, "ccw")).toEqual([-1, 0]);
    expect(at(900, "cw")).toEqual([0, -1]);
    expect(at(900, "ccw")).toEqual([0, 1]);
  });
});

describe("eyeball 점수", () => {
  it("정답이면 네 단계 모두 100점, 평균 100.0%", () => {
    const right = STAGES.map((_, i) => answerOf(plain, i));
    expect(right).toEqual([50, 700, 2000, 400]);
    expect(rules.result(plain, playAll(plain, right))).toEqual({ value: 1000 });
  });

  it.each([
    ["점 개수 10% 많음", 0, 55, 800],
    ["점 개수 10% 적음", 0, 45, 800],
    ["점 개수 두 배", 0, 100, 0],
    ["도착 지점 2%", 1, 720, 900],
    ["도착 지점 20%", 1, 500, 0],
    ["각도 4°", 2, 2040, 900],
    ["각도 40°", 2, 1600, 0],
    ["비율 2%p", 3, 380, 900],
    ["비율 20%p", 3, 600, 0],
  ])("%s", (_name, stage, value, score) => {
    expect(stageScore(plain, stage, value)).toBe(score);
  });

  it("각도는 한 바퀴를 돌아 가까운 쪽으로 잰다", () => {
    const b = { ...plain, angle: { target: 340, dir: "cw" as const } };
    expect(stageScore(b, 2, 0)).toBe(500); // 20° 차이
  });

  it("안 낸 단계는 0점으로 평균에 들어간다", () => {
    expect(rules.result(plain, rules.start())).toEqual({ value: 0 });
    expect(rules.result(plain, playAll(plain, [50, null, null, 400]))).toEqual({ value: 500 });
  });
});

describe("eyeball 답 받기", () => {
  const start = rules.start();

  it("모양·범위가 틀린 답은 받지 않는다", () => {
    for (const bad of [
      null,
      3,
      {},
      { stage: 0 },
      { stage: 4, value: 1 },
      { stage: -1, value: 1 },
      { stage: 0.5, value: 1 },
      { stage: 0, value: 0 },
      { stage: 0, value: 50.5 },
      { stage: 0, value: "50" },
      { stage: 0, value: NaN },
      { stage: 0, value: 1000 },
    ]) {
      expect(rules.move(board, start, bad, openAt(0))).toBe(start);
    }
    expect(rules.move(board, start, { stage: 2, value: 3600 }, openAt(2))).toBe(start);
  });

  it("그 단계의 시간 안에서만 받는다 (양 끝 포함)", () => {
    SCHEDULE.forEach((t, stage) => {
      const at = (ms: number) => rules.move(board, start, { stage, value: 10 }, ms);
      expect(at(t.open - EARLY_MS - 1)).toBe(start);
      expect(at(t.open - EARLY_MS).answers[stage]).toBe(10);
      expect(at(t.close + GRACE_MS).answers[stage]).toBe(10);
      expect(at(t.close + GRACE_MS + 1)).toBe(start);
    });
  });

  it("단계마다 처음 낸 답만 받는다", () => {
    const once = rules.move(board, start, { stage: 0, value: 50 }, openAt(0));
    expect(rules.move(board, once, { stage: 0, value: 60 }, openAt(0) + 1)).toBe(once);
  });

  it("마지막 단계를 내면 끝. 앞 단계를 놓쳤어도 같다", () => {
    expect(rules.done(board, playAll(board, [50, 500, 1000, null]))).toBe(false);
    expect(rules.done(board, playAll(board, [null, null, null, 400]))).toBe(true);
  });

  it("공유 판에는 누가 냈는지만 있고, 받지 않은 답은 싣지 않는다", () => {
    const who = { id: "a", index: 3 };
    const s0 = rules.shared();
    const s1 = rules.share(board, s0, who, { stage: 0, value: 50 }, openAt(0));
    expect(s1).toEqual({ submitted: [[3], [], [], []] });
    expect(s0).toEqual({ submitted: [[], [], [], []] });
    expect(rules.share(board, s1, who, { stage: 0, value: 60 }, openAt(0))).toBe(s1);
    expect(rules.share(board, s1, who, { stage: 1, value: 60 }, openAt(0))).toBe(s1);
    expect(rules.share(board, s1, who, null, openAt(0))).toBe(s1);
  });
});

describe("eyeball 순위", () => {
  it.each([1, 2, 12])("%i명: 정확한 순, 같은 점수는 공동", (n) => {
    const ids = Array.from({ length: n }, (_, i) => `p${i}`);
    const plays = Object.fromEntries(
      ids.map((id, i) => [id, playAll(plain, [50, 700, 2000, i < 2 ? 400 : 400 + i * 10])]),
    );
    const entries = boardEntries(rules, plain, ids, plays, {}, 42_000, rules.shared());
    const ranking = rankByValue(entries, manifest.scoring.order, manifest.scoring.tieBreak);
    expect(ranking.map((r) => r.rank)).toEqual(ids.map((_, i) => (i < 2 ? 1 : i + 1)));
    expect(ranking[0]!.value).toBe(1000);
  });
});

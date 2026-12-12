import { boardEntries, createRng, rankByValue, type BoardRules, type Rng } from "@hocade/shared";
import { checkBoardContract } from "@hocade/shared/testing";
import { describe, expect, it } from "vitest";
import { manifest } from "./manifest";
import {
  rules as gameRules,
  average,
  EDGE_MS,
  FAKE_KINDS,
  FAKE_MS,
  GAP_MS,
  greenAt,
  lampsAt,
  LEAD_MS,
  makeSignal,
  parseMove,
  PENALTY_MS,
  PUZZLES,
  REST_MS,
  WAIT_MAX_MS,
  WAIT_MIN_MS,
  type GreenLightBoard,
  type GreenLightPlay,
  type Signal,
} from "./rules";

/** 서버·브라우저가 부르는 모양 그대로 (인자 개수까지) */
const rules = gameRules as BoardRules<Record<string, never>, GreenLightBoard, GreenLightPlay> &
  Required<Pick<BoardRules<Record<string, never>, GreenLightBoard, GreenLightPlay>, "done">>;
const cfg = rules.config("normal");
const fresh = () => gameRules.start();
const boardOf = (seed: number) => rules.board(createRng(seed), cfg, 1);
const endMs = manifest.durationSec * 1000;

/** 판에 맞게 q번 문제를 초록 뒤 reaction ms에 누른 수 (브라우저 시각 = 받은 시각) */
function pressAfter(board: GreenLightBoard, play: GreenLightPlay, reaction: number) {
  const q = play.marks.length;
  const at = greenAt(board, play, q) + reaction;
  return rules.move(board, play, { q, at }, at, cfg);
}

/** 다섯 문제를 reactions대로 누른 play */
function playWith(board: GreenLightBoard, reactions: number[]): GreenLightPlay {
  return reactions.reduce((p, r) => pressAfter(board, p, r), fresh());
}

/** 시드 여러 개의 신호열 전부 */
function manySignals(count = 2000): Signal[] {
  const rng = createRng(77);
  return Array.from({ length: count }, () => makeSignal(rng));
}

function randomMove(board: GreenLightBoard, rng: Rng) {
  // 계약 테스트는 수마다 다른 받은 시각을 주므로 at은 판 범위 안의 아무 값
  void board;
  return { q: rng.int(0, PUZZLES - 1), at: rng.int(0, 1) ? null : rng.int(0, endMs) };
}

describe("green-light 계약", () => {
  it("판형 계약 테스트를 통과한다", () => {
    expect(checkBoardContract(manifest, rules, { randomMove })).toEqual([]);
  });
});

describe("신호열", () => {
  it("같은 시드면 같은 신호열, 인원과 상관없다", () => {
    expect(rules.board(createRng(5), cfg, 1)).toEqual(rules.board(createRng(5), cfg, 12));
    expect(boardOf(5)).not.toEqual(boardOf(6));
    expect(boardOf(5).signals).toHaveLength(PUZZLES);
  });

  it("대기는 2~6초, 가짜는 0~3번이고 네 종류가 모두 나온다", () => {
    const signals = manySignals();
    const counts = [0, 0, 0, 0];
    const kinds = new Set<string>();
    for (const s of signals) {
      expect(s.wait).toBeGreaterThanOrEqual(WAIT_MIN_MS);
      expect(s.wait).toBeLessThanOrEqual(WAIT_MAX_MS);
      expect(s.fakes.length).toBeLessThanOrEqual(3);
      counts[s.fakes.length]!++;
      for (const f of s.fakes) kinds.add(f.kind);
    }
    expect(kinds).toEqual(new Set(FAKE_KINDS));
    // 비율 20·40·30·10% 근처 (2000개)
    expect(counts.map((c) => Math.round((c / signals.length) * 10))).toEqual([2, 4, 3, 1]);
  });

  it("가짜는 시작 직후·초록 직전 0.6초를 피하고 서로 0.6초 이상 떨어지며, 번쩍은 연달아 오지 않는다", () => {
    for (const s of manySignals()) {
      s.fakes.forEach((f, i) => {
        expect(f.at).toBeGreaterThanOrEqual(EDGE_MS);
        expect(f.at + FAKE_MS[f.kind]).toBeLessThanOrEqual(s.wait - EDGE_MS);
        const prev = s.fakes[i - 1];
        if (prev) {
          expect(f.at - (prev.at + FAKE_MS[prev.kind])).toBeGreaterThanOrEqual(GAP_MS);
          expect(prev.kind === "flash" && f.kind === "flash").toBe(false);
        }
      });
    }
  });

  it("신호등: 아래 칸은 초록일 때만, 가짜마다 모습이 다르다", () => {
    const s: Signal = {
      wait: 5000,
      fakes: [
        { at: 600, kind: "yellow" },
        { at: 1700, kind: "blink" },
        { at: 2800, kind: "both" },
        { at: 3900, kind: "flash" },
      ],
    };
    const red = { red: true, yellow: false, green: false, flash: false };
    expect(lampsAt(s, 0)).toEqual(red);
    expect(lampsAt(s, 700)).toEqual({ ...red, red: false, yellow: true });
    expect(lampsAt(s, 1100)).toEqual(red);
    expect(lampsAt(s, 1750).red).toBe(false);
    expect(lampsAt(s, 1900).red).toBe(true);
    expect(lampsAt(s, 2050).red).toBe(false);
    expect(lampsAt(s, 2900)).toEqual({ ...red, yellow: true });
    expect(lampsAt(s, 4000)).toEqual({ ...red, red: false, flash: true });
    expect(lampsAt(s, 4999)).toEqual(red);
    expect(lampsAt(s, 5000)).toEqual({ red: false, yellow: false, green: true, flash: false });
    for (const sig of manySignals(300)) {
      for (let t = 0; t < sig.wait; t += 25) expect(lampsAt(sig, t).green).toBe(false);
    }
  });
});

describe("기록", () => {
  const board = boardOf(1000);

  it("초록 뒤 누르면 반응 시간, 다음 문제는 누른 1초 뒤 시작한다", () => {
    const p = pressAfter(board, fresh(), 287);
    expect(p.marks).toEqual([
      { ms: 287, outcome: "ok", end: LEAD_MS + board.signals[0]!.wait + 287 },
    ]);
    expect(greenAt(board, p, 1)).toBe(p.marks[0]!.end + REST_MS + board.signals[1]!.wait);
  });

  it("초록 전(가짜 포함)에 누르면 실격, 누른 순간 문제가 끝난다", () => {
    const green = greenAt(board, fresh(), 0);
    const p = rules.move(board, fresh(), { q: 0, at: green - 300 }, green - 300, cfg);
    expect(p.marks).toEqual([{ ms: PENALTY_MS, outcome: "early", end: green - 300 }]);
  });

  it("0.1초 미만은 실격, 0.1초는 기록", () => {
    expect(pressAfter(board, fresh(), 99).marks[0]).toMatchObject({
      ms: PENALTY_MS,
      outcome: "fast",
    });
    expect(pressAfter(board, fresh(), 100).marks[0]).toMatchObject({
      ms: 100,
      outcome: "ok",
    });
  });

  it("1초 안에 안 누르면(null) 늦음, 문제는 초록 1초 뒤 끝난다. 1초 넘어 누른 것도 늦음", () => {
    const green = greenAt(board, fresh(), 0);
    const p = rules.move(board, fresh(), { q: 0, at: null }, green + 1100, cfg);
    expect(p.marks).toEqual([{ ms: PENALTY_MS, outcome: "late", end: green + 1000 }]);
    expect(pressAfter(board, fresh(), 1000).marks[0]!.outcome).toBe("ok");
    expect(pressAfter(board, fresh(), 1001).marks[0]).toEqual({
      ms: PENALTY_MS,
      outcome: "late",
      end: green + 1000,
    });
  });

  it("브라우저 기록이 받은 시각과 2초 넘게 다르면 받은 시각을 쓴다", () => {
    const green = greenAt(board, fresh(), 0);
    // 2초 안: 브라우저 값 (통신 지연 0.3초)
    expect(
      rules.move(board, fresh(), { q: 0, at: green + 250 }, green + 550, cfg).marks[0]!.ms,
    ).toBe(250);
    // 2초 넘음: 받은 시각으로 계산하면 1초를 넘어 늦음
    expect(
      rules.move(board, fresh(), { q: 0, at: green + 150 }, green + 2500, cfg).marks[0],
    ).toMatchObject({ ms: PENALTY_MS, outcome: "late" });
  });

  it("순서가 어긋난 수, 이미 한 문제, 문제 시작 전으로 계산되는 수, 이상한 모양은 받지 않는다", () => {
    const start = fresh();
    const green = greenAt(board, start, 0);
    expect(rules.move(board, start, { q: 1, at: green + 300 }, green + 300, cfg)).toBe(start);
    expect(rules.move(board, start, { q: 0, at: LEAD_MS - 10 }, LEAD_MS - 10, cfg)).toBe(start);
    const one = pressAfter(board, start, 300);
    expect(rules.move(board, one, { q: 0, at: green + 500 }, green + 500, cfg)).toBe(one);
    for (const bad of [
      null,
      1,
      "x",
      {},
      { q: 0 },
      { q: -1, at: 1 },
      { q: 5, at: 1 },
      { q: 0.5, at: 1 },
    ]) {
      expect(parseMove(bad)).toBeNull();
      expect(rules.move(board, start, bad, 3000, cfg)).toBe(start);
    }
    expect(parseMove({ q: 0, at: Number.NaN })).toBeNull();
    expect(parseMove({ q: 0, at: -1 })).toBeNull();
    expect(parseMove({ q: 0, at: endMs + 10_000 })).toBeNull();
  });

  it("다섯 문제 평균(반올림), 못 한 문제는 1000ms, 다 하면 done", () => {
    const p = playWith(board, [200, 250, 300, 350, 401]);
    expect(average(p)).toBe(300);
    expect(rules.result(board, p, cfg, endMs)).toEqual({ value: 300 });
    expect(rules.done(board, p, cfg)).toBe(true);
    const two = playWith(board, [200, 300]);
    expect(rules.done(board, two, cfg)).toBe(false);
    expect(average(two)).toBe(Math.round((200 + 300 + 3 * PENALTY_MS) / 5));
    expect(rules.result(board, fresh(), cfg, endMs)).toEqual({ value: PENALTY_MS });
    // 다 해도 다섯 문제를 넘는 수는 받지 않는다
    expect(rules.move(board, p, { q: 5, at: 40_000 }, 40_000, cfg)).toBe(p);
  });

  it("다섯 문제를 가장 늦게 해도 제한시간 안에 끝난다", () => {
    const rng = createRng(3);
    for (let i = 0; i < 200; i++) {
      const b = rules.board(rng, cfg, 1);
      let p = fresh();
      for (let q = 0; q < PUZZLES; q++) {
        const late = greenAt(b, p, q) + 1000;
        p = rules.move(b, p, { q, at: null }, late, cfg);
      }
      expect(p.marks.at(-1)!.end).toBeLessThanOrEqual(endMs);
    }
  });
});

describe("순위", () => {
  const board = boardOf(1000);
  const rank = (plays: Record<string, GreenLightPlay>) =>
    rankByValue(
      boardEntries(rules, board, Object.keys(plays), plays, cfg, endMs),
      manifest.scoring.order,
      manifest.scoring.tieBreak,
    );

  it("혼자: 평균이 값", () => {
    expect(rank({ a: playWith(board, [300, 300, 300, 300, 300]) })).toMatchObject([
      { playerId: "a", rank: 1, value: 300 },
    ]);
  });

  it("2명: 빠른 쪽이 1등, 같으면 공동, 안 한 사람도 탈락 없이 1000ms", () => {
    const fast = playWith(board, [200, 200, 200, 200, 200]);
    const slow = playWith(board, [300, 300, 300, 300, 300]);
    expect(rank({ a: slow, b: fast })).toMatchObject([
      { playerId: "b", rank: 1, value: 200 },
      { playerId: "a", rank: 2, value: 300 },
    ]);
    const tie = rank({ a: fast, b: playWith(board, [100, 300, 200, 250, 150]) });
    expect(tie.map((e) => e.rank)).toEqual([1, 1]);
    const none = rank({ a: fast, b: fresh() });
    expect(none[1]).toMatchObject({ playerId: "b", rank: 2, value: PENALTY_MS });
    expect(none[1]!.eliminated).toBeUndefined();
  });

  it("12명: 평균 순서대로", () => {
    const plays: Record<string, GreenLightPlay> = {};
    for (let i = 0; i < 12; i++) plays[`p${i}`] = playWith(board, Array(5).fill(150 + i * 20));
    expect(rank(plays).map((e) => e.playerId)).toEqual(
      Array.from({ length: 12 }, (_, i) => `p${i}`),
    );
  });
});

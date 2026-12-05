// M3-3: 라운드 점수(N-1…0, 동점은 높은 쪽 점수)와 최종 순위(총점 → 1위 횟수 → 마지막 라운드 순위 → 공동), SPEC Q45
import { describe, expect, it } from "vitest";
import type { BoardRules, RankEntry } from "./game";
import { boardEntries, finalRanking, rankByFinish, rankByValue, roundScores } from "./scoring";

/** [id, rank] 목록으로 순위표를 만든다 (value는 점수 계산에 쓰이지 않는다) */
const ranks = (...rows: [string, number][]): RankEntry[] =>
  rows.map(([playerId, rank]) => ({ playerId, rank, value: 0 }));

describe("roundScores", () => {
  it("N명이면 1등 N-1점 … 꼴등 0점", () => {
    expect(roundScores(ranks(["a", 1], ["b", 2], ["c", 3], ["d", 4]))).toEqual({
      a: 3,
      b: 2,
      c: 1,
      d: 0,
    });
  });

  it("공동 1등은 둘 다 높은 쪽 점수, 다음 사람은 순위대로 (1,1,3,4 → 3,3,1,0)", () => {
    expect(roundScores(ranks(["a", 1], ["b", 1], ["c", 3], ["d", 4]))).toEqual({
      a: 3,
      b: 3,
      c: 1,
      d: 0,
    });
  });

  it("공동 꼴등도 높은 쪽 점수 (1,2,3,3 → 3,2,1,1)", () => {
    expect(roundScores(ranks(["a", 1], ["b", 2], ["c", 3], ["d", 3]))).toEqual({
      a: 3,
      b: 2,
      c: 1,
      d: 1,
    });
  });

  it("모두 공동 1등이면 모두 N-1점 (예: 실시간 대결에서 시간 종료까지 모두 살아남음)", () => {
    expect(roundScores(ranks(["a", 1], ["b", 1], ["c", 1]))).toEqual({ a: 2, b: 2, c: 2 });
  });

  it("1인 경기는 0점, 빈 순위표는 빈 점수", () => {
    expect(roundScores(ranks(["solo", 1]))).toEqual({ solo: 0 });
    expect(roundScores([])).toEqual({});
  });

  it("범위를 벗어난 rank가 와도 음수 점수는 주지 않는다", () => {
    expect(roundScores(ranks(["a", 1], ["b", 5]))).toEqual({ a: 1, b: 0 });
  });
});

describe("finalRanking", () => {
  it("총점 순으로 순위를 매기고 value·scores에 총점을 담는다", () => {
    const result = finalRanking([
      ranks(["a", 1], ["b", 2], ["c", 3]), // a2 b1 c0
      ranks(["b", 1], ["a", 2], ["c", 3]), // b2 a1 c0
      ranks(["a", 1], ["c", 2], ["b", 3]), // a2 c1 b0
    ]);
    expect(result).toEqual({
      ranking: [
        { playerId: "a", rank: 1, value: 5 },
        { playerId: "b", rank: 2, value: 3 },
        { playerId: "c", rank: 3, value: 1 },
      ],
      scores: { a: 5, b: 3, c: 1 },
    });
  });

  it("라운드 기록(record)은 최종 순위에 싣지 않는다 (value는 총점)", () => {
    const result = finalRanking([[{ playerId: "a", rank: 1, value: 230, record: 9770 }]]);
    expect(result.ranking).toEqual([{ playerId: "a", rank: 1, value: 0 }]);
    expect("record" in result.ranking[0]!).toBe(false);
  });

  it("총점이 같으면 1위 횟수가 많은 쪽이 앞", () => {
    const result = finalRanking([
      ranks(["a", 1], ["b", 2], ["c", 3]), // a2 b1 c0
      ranks(["b", 1], ["c", 1], ["a", 3]), // 공동 1등: b2 c2 a0
      ranks(["c", 1], ["b", 2], ["a", 3]), // c2 b1 a0
    ]);
    // 총점 a2 b4 c4. b·c 동점 → 1위 횟수 c2 b1 → c가 앞
    expect(result.ranking).toEqual([
      { playerId: "c", rank: 1, value: 4 },
      { playerId: "b", rank: 2, value: 4 },
      { playerId: "a", rank: 3, value: 2 },
    ]);
  });

  it("총점·1위 횟수가 같으면 마지막 라운드 순위가 높은 쪽이 앞", () => {
    const result = finalRanking([
      ranks(["a", 1], ["b", 2]), // a1 b0
      ranks(["b", 1], ["a", 2]), // b1 a0 → 총점 1:1, 1위 1:1, 마지막 라운드 b 1위
    ]);
    expect(result.ranking).toEqual([
      { playerId: "b", rank: 1, value: 1 },
      { playerId: "a", rank: 2, value: 1 },
    ]);
  });

  it("마지막 라운드 순위까지 같으면 공동 순위, 다음 사람은 그만큼 밀린다", () => {
    const result = finalRanking([
      ranks(["a", 1], ["b", 1], ["c", 3]), // a2 b2 c0
      ranks(["a", 1], ["b", 1], ["c", 3]),
    ]);
    expect(result.ranking).toEqual([
      { playerId: "a", rank: 1, value: 4 },
      { playerId: "b", rank: 1, value: 4 },
      { playerId: "c", rank: 3, value: 0 },
    ]);
  });

  it("마지막 라운드에 순위가 없는 사람은 그 비교에서 가장 뒤", () => {
    const result = finalRanking([
      ranks(["a", 1], ["b", 2], ["c", 3]), // a2 b1 c0
      ranks(["b", 1], ["c", 2], ["a", 3]), // b2 c1 a0
      ranks(["c", 1], ["a", 2]), // c1 a0 (b 없음, 2명 기준)
    ]);
    // 총점 a2 b3 c2 → b 1위. a·c 총점 2, 1위 횟수 a1 c1, 마지막 라운드 c1위 a2위 → c가 앞
    expect(result.ranking.map((e) => [e.playerId, e.rank])).toEqual([
      ["b", 1],
      ["c", 2],
      ["a", 3],
    ]);

    const absent = finalRanking([
      ranks(["a", 1], ["b", 2]), // a1 b0
      ranks(["b", 1], ["a", 2]), // b1 a0
      ranks(["c", 1]), // c0, a·b 없음 → 1위 횟수 a1 b1 c1, 마지막 라운드 c만
    ]);
    expect(absent.ranking).toEqual([
      { playerId: "a", rank: 1, value: 1 },
      { playerId: "b", rank: 1, value: 1 },
      { playerId: "c", rank: 3, value: 0 },
    ]);
  });

  it("1인 경기는 총점 0으로 1위", () => {
    expect(finalRanking([ranks(["solo", 1]), ranks(["solo", 1])])).toEqual({
      ranking: [{ playerId: "solo", rank: 1, value: 0 }],
      scores: { solo: 0 },
    });
  });

  it("라운드가 없으면 빈 결과, 숫자 모양 id도 처음 오른 순서를 지킨다", () => {
    expect(finalRanking([])).toEqual({ ranking: [], scores: {} });
    const result = finalRanking([ranks(["20", 1], ["10", 1])]);
    expect(result.ranking.map((e) => e.playerId)).toEqual(["20", "10"]);
  });
});

describe("rankByValue", () => {
  const values = (...rows: [string, number][]) =>
    rows.map(([playerId, value]) => ({ playerId, value }));

  it("desc: 큰 값이 앞, 같은 값은 공동 순위 (Q47)", () => {
    expect(rankByValue(values(["a", 3], ["b", 7], ["c", 3], ["d", 1]), "desc")).toEqual([
      { playerId: "b", rank: 1, value: 7 },
      { playerId: "a", rank: 2, value: 3 },
      { playerId: "c", rank: 2, value: 3 },
      { playerId: "d", rank: 4, value: 1 },
    ]);
  });

  it("asc: 작은 값이 앞 (시간 기록 등)", () => {
    expect(rankByValue(values(["a", 12.5], ["b", 9]), "asc")).toEqual([
      { playerId: "b", rank: 1, value: 9 },
      { playerId: "a", rank: 2, value: 12.5 },
    ]);
  });

  it("earliest: 같은 값이면 먼저 도달한 사람이 위 (Q47)", () => {
    const entries = [
      { playerId: "a", value: 3, atMs: 8000 },
      { playerId: "b", value: 3, atMs: 5000 },
      { playerId: "c", value: 7, atMs: 9000 },
    ];
    expect(rankByValue(entries, "desc", "earliest")).toEqual([
      { playerId: "c", rank: 1, value: 7 },
      { playerId: "b", rank: 2, value: 3 },
      { playerId: "a", rank: 3, value: 3 },
    ]);
    // 같은 entries라도 shared면 공동 순위다
    expect(rankByValue(entries, "desc", "shared").map((e) => e.rank)).toEqual([1, 2, 2]);
  });

  it("earliest: 시각이 같으면 공동 순위, 시각이 없으면 가장 뒤", () => {
    expect(
      rankByValue(
        [
          { playerId: "a", value: 2 }, // 답을 내지 않아 시각이 없다
          { playerId: "b", value: 2, atMs: 4000 },
          { playerId: "c", value: 2, atMs: 4000 },
        ],
        "desc",
        "earliest",
      ),
    ).toEqual([
      { playerId: "b", rank: 1, value: 2 },
      { playerId: "c", rank: 1, value: 2 },
      { playerId: "a", rank: 3, value: 2 },
    ]);
  });

  it("earliest: asc(기록이 작을수록 좋은 게임)에서도 값이 먼저, 시각이 나중", () => {
    expect(
      rankByValue(
        [
          { playerId: "a", value: 9, atMs: 1000 },
          { playerId: "b", value: 5, atMs: 9000 },
          { playerId: "c", value: 5, atMs: 3000 },
        ],
        "asc",
        "earliest",
      ),
    ).toEqual([
      { playerId: "c", rank: 1, value: 5 },
      { playerId: "b", rank: 2, value: 5 },
      { playerId: "a", rank: 3, value: 9 },
    ]);
  });

  it("tieBreak을 주지 않으면 공동 순위(shared)다", () => {
    expect(
      rankByValue(
        [
          { playerId: "a", value: 1, atMs: 100 },
          { playerId: "b", value: 1, atMs: 200 },
        ],
        "desc",
      ).map((e) => e.rank),
    ).toEqual([1, 1]);
  });

  it("noRecord는 순서에 쓰지 않고 순위표에 그대로 싣는다 (다른 색 한 칸: 다 못 푼 사람, M5-59)", () => {
    expect(
      rankByValue(
        [
          { playerId: "a", value: 1_000_003, noRecord: true },
          { playerId: "b", value: 14_230, record: 14_230 },
          { playerId: "c", value: 1_000_001, noRecord: true },
        ],
        "asc",
      ),
    ).toEqual([
      { playerId: "b", rank: 1, value: 14_230, record: 14_230 },
      { playerId: "c", rank: 2, value: 1_000_001, noRecord: true },
      { playerId: "a", rank: 3, value: 1_000_003, noRecord: true },
    ]);
  });

  it("record는 순서에 쓰지 않고 순위표에 그대로 싣는다 (10초세기: value 오차, record 기록)", () => {
    expect(
      rankByValue(
        [
          { playerId: "a", value: 230, record: 9770 },
          { playerId: "b", value: 50, record: 10050 },
          { playerId: "c", value: 10000 }, // 멈추지 않아 기록이 없다
        ],
        "asc",
      ),
    ).toEqual([
      { playerId: "b", rank: 1, value: 50, record: 10050 },
      { playerId: "a", rank: 2, value: 230, record: 9770 },
      { playerId: "c", rank: 3, value: 10000 },
    ]);
    // 기록이 없으면 키 자체가 없다 (undefined 필드를 순위표에 싣지 않는다)
    expect("record" in rankByValue([{ playerId: "c", value: 1 }], "asc")[0]!).toBe(false);
  });

  it("탈락(eliminated)은 value와 상관없이 rank = 인원 수라 0점, 나머지끼리 순위 (M10-26)", () => {
    const ranking = rankByValue(
      [
        { playerId: "a", value: 100 },
        { playerId: "b", value: 50, eliminated: true },
        { playerId: "c", value: 300 },
        { playerId: "d", value: 10, eliminated: true },
      ],
      "asc",
    );
    expect(ranking).toEqual([
      { playerId: "a", rank: 1, value: 100 },
      { playerId: "c", rank: 2, value: 300 },
      { playerId: "b", rank: 4, value: 50, eliminated: true },
      { playerId: "d", rank: 4, value: 10, eliminated: true },
    ]);
    expect(roundScores(ranking)).toEqual({ a: 3, c: 2, b: 0, d: 0 });
  });

  it("탈락: 모두 탈락하면 모두 0점, 혼자 탈락하면 rank 1(= 인원 수)", () => {
    const all = rankByValue(
      [
        { playerId: "a", value: 1, eliminated: true },
        { playerId: "b", value: 2, eliminated: true },
      ],
      "asc",
    );
    expect(all.map((e) => e.rank)).toEqual([2, 2]);
    expect(roundScores(all)).toEqual({ a: 0, b: 0 });
    expect(rankByValue([{ playerId: "s", value: 5, eliminated: true }], "asc")).toEqual([
      { playerId: "s", rank: 1, value: 5, eliminated: true },
    ]);
  });

  it("1명이면 1위, 빈 목록은 빈 순위", () => {
    expect(rankByValue(values(["solo", 0]), "desc")).toEqual([
      { playerId: "solo", rank: 1, value: 0 },
    ]);
    expect(rankByValue([], "desc")).toEqual([]);
  });
});

describe("rankByFinish (M5-30, SPEC Q70·Q71)", () => {
  it("끝낸 걸음이 적을수록 앞, 같으면 공동. value는 끝낸 시각(ms)", () => {
    const r = rankByFinish(
      [
        { playerId: "a", body: null, finishedStep: 30 },
        { playerId: "b", body: null, finishedStep: 20 },
        { playerId: "c", body: null, finishedStep: 30 },
      ],
      50,
    );
    expect(r).toEqual([
      { playerId: "b", rank: 1, value: 1000 },
      { playerId: "a", rank: 2, value: 1500 },
      { playerId: "c", rank: 2, value: 1500 },
    ]);
    expect(r.some((e) => e.noRecord)).toBe(false);
  });

  it("못 끝낸 사람은 모두 rank = 인원 수라 0점이다 (Q45 동점 규칙의 예외)", () => {
    const r = rankByFinish(
      [
        { playerId: "a", body: null },
        { playerId: "b", body: null, finishedStep: 10 },
        { playerId: "c", body: null },
        { playerId: "d", body: null },
      ],
      50,
    );
    expect(r.map((e) => [e.playerId, e.rank, e.value, e.noRecord])).toEqual([
      ["b", 1, 500, undefined],
      ["a", 4, 0, true],
      ["c", 4, 0, true],
      ["d", 4, 0, true],
    ]);
    expect(roundScores(r)).toEqual({ b: 3, a: 0, c: 0, d: 0 });
  });

  it("아무도 못 끝내면 모두 0점", () => {
    const r = rankByFinish(
      [
        { playerId: "a", body: null },
        { playerId: "b", body: null },
      ],
      50,
    );
    expect(roundScores(r)).toEqual({ a: 0, b: 0 });
  });
});

describe("boardEntries (판형 라운드 끝 채점, M5-61)", () => {
  // play = 고른 숫자(없으면 null). result는 혼자 보는 값, settle은 남과 겹치면 탈락
  type Play = { pick: number | null };
  const base: BoardRules<object, null, Play> = {
    config: () => ({}),
    board: () => null,
    start: () => ({ pick: null }),
    move: (_b, play) => play,
    result: (_b, play) => ({ value: play.pick ?? 0 }),
  };
  const unique: BoardRules<object, null, Play> = {
    ...base,
    result: () => {
      throw new Error("settle이 있으면 result를 부르지 않는다");
    },
    settle(_b, plays) {
      const picks = Object.values(plays).map((p) => p.pick);
      return Object.fromEntries(
        Object.entries(plays).map(([id, p]) => {
          const alone = p.pick !== null && picks.filter((n) => n === p.pick).length === 1;
          return [
            id,
            alone ? { value: p.pick!, record: p.pick! } : { value: 0, eliminated: true as const },
          ];
        }),
      );
    },
  };
  const ids = ["a", "b", "c", "d"];

  it("settle이 없으면 사람마다 result, play가 없는 사람은 start로 채운다", () => {
    expect(boardEntries(base, null, ids, { a: { pick: 3 }, b: { pick: 3 } }, {}, 10_000)).toEqual([
      { playerId: "a", value: 3 },
      { playerId: "b", value: 3 },
      { playerId: "c", value: 0 },
      { playerId: "d", value: 0 },
    ]);
  });

  it("settle이 있으면 모두의 play를 한꺼번에 보고, 안 둔 사람도 start의 play로 넘긴다", () => {
    const seen: string[][] = [];
    const rules = {
      ...unique,
      settle: (b: null, plays: Readonly<Record<string, Play>>, cfg: object, endMs: number) => {
        seen.push(Object.keys(plays));
        return unique.settle!(b, plays, cfg, endMs);
      },
    };
    const entries = boardEntries(
      rules,
      null,
      ids,
      { a: { pick: 2 }, b: { pick: 2 }, c: { pick: 1 } },
      {},
      10_000,
    );
    expect(seen).toEqual([ids]);
    expect(entries).toEqual([
      { playerId: "a", value: 0, eliminated: true },
      { playerId: "b", value: 0, eliminated: true },
      { playerId: "c", value: 1, record: 1 },
      { playerId: "d", value: 0, eliminated: true },
    ]);
    // 탈락은 공동 꼴찌(rank = 인원 수), 혼자 고른 c가 1등
    expect(rankByValue(entries, "desc").map((e) => [e.playerId, e.rank])).toEqual([
      ["c", 1],
      ["a", 4],
      ["b", 4],
      ["d", 4],
    ]);
  });

  it("모두 겹치면 모두 탈락이라 모두 0점 (SPEC Q97)", () => {
    const entries = boardEntries(
      unique,
      null,
      ["a", "b", "c"],
      { a: { pick: 1 }, b: { pick: 1 }, c: { pick: 1 } },
      {},
      1,
    );
    expect(roundScores(rankByValue(entries, "desc"))).toEqual({ a: 0, b: 0, c: 0 });
  });

  it("공유 판이 있으면 끝난 공유 판을 settle에 넘긴다 (땅따먹기, M5-85)", () => {
    const byCells: BoardRules<object, null, Play, string[]> = {
      config: base.config,
      board: base.board,
      start: base.start,
      move: base.move,
      result: base.result,
      settle: (_b, plays, _cfg, _endMs, shared) =>
        Object.fromEntries(
          Object.keys(plays).map((id) => [
            id,
            { value: (shared ?? []).filter((o) => o === id).length },
          ]),
        ),
    };
    const entries = boardEntries(byCells, null, ["a", "b"], {}, {}, 1, ["a", "b", "b", ""]);
    expect(entries).toEqual([
      { playerId: "a", value: 1 },
      { playerId: "b", value: 2 },
    ]);
  });

  it("settle이 던지면 모두 value 0, 결과에서 빠진 사람도 value 0", () => {
    const thrower = {
      ...base,
      settle: () => {
        throw new Error("x");
      },
    };
    expect(boardEntries(thrower, null, ["a", "b"], {}, {}, 1)).toEqual([
      { playerId: "a", value: 0 },
      { playerId: "b", value: 0 },
    ]);
    const partial = { ...base, settle: () => ({ a: { value: 5 } }) };
    expect(boardEntries(partial, null, ["a", "b"], {}, {}, 1)).toEqual([
      { playerId: "a", value: 5 },
      { playerId: "b", value: 0 },
    ]);
  });

  it("result가 던지면 그 사람만 value 0, 유한하지 않은 값은 버린다", () => {
    const rules = {
      ...base,
      result: (_b: null, play: Play) => {
        if (play.pick === 9) throw new Error("x");
        return {
          value: Number.NaN,
          atMs: Number.POSITIVE_INFINITY,
          record: 1,
          noRecord: true as const,
        };
      },
    };
    expect(boardEntries(rules, null, ["a", "b"], { a: { pick: 9 } }, {}, 1)).toEqual([
      { playerId: "a", value: 0 },
      { playerId: "b", value: 0, record: 1, noRecord: true },
    ]);
  });
});

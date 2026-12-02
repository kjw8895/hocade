import { boardEntries, rankByValue, type BoardResult } from "@hocade/shared";
import { checkBoardContract } from "@hocade/shared/testing";
import { describe, expect, it } from "vitest";
import { manifest } from "./manifest";
import { CONFIGS, pickRange, rules, type UniquePickPlay } from "./rules";

const cfg = CONFIGS.normal;
const board = rules.board();
const END = manifest.durationSec * 1000;

/** 사람마다 고른 숫자(null = 고르지 않음)로 settle */
function settle(picks: Record<string, number | null>): Record<string, BoardResult> {
  const plays: Record<string, UniquePickPlay> = {};
  for (const [id, pick] of Object.entries(picks)) plays[id] = { pick };
  return rules.settle(board, plays);
}

/** 서버·로컬 루프와 같은 길(boardEntries → rankByValue)로 순위 */
function rank(picks: Record<string, number | null>) {
  const plays: Record<string, UniquePickPlay> = {};
  for (const [id, pick] of Object.entries(picks)) plays[id] = { pick };
  const entries = boardEntries(rules, board, Object.keys(picks), plays, cfg, END);
  return rankByValue(entries, manifest.scoring.order, manifest.scoring.tieBreak);
}

describe("unique-pick 계약", () => {
  it("매니페스트: 3~12명 + 혼자, 고르기 10초, 공개 10초, 숫자 그대로, 터치 버튼 없음", () => {
    expect(manifest.players).toEqual({ min: 3, max: 12, solo: true });
    expect(manifest.durationSec).toBe(10);
    expect(manifest.revealSec).toBe(10);
    expect(manifest.scoring).toEqual({ metric: "number", order: "desc", tieBreak: "shared" });
    expect(manifest.input.touchButtons).toBe(false);
  });

  it("A형 판형 계약 테스트를 통과한다", () => {
    expect(
      checkBoardContract(manifest, rules, { randomMove: (_b, rng) => rng.int(0, 13) }),
    ).toEqual([]);
  });
});

describe("unique-pick 수", () => {
  it("1~12 정수만 받고, 바꾸면 마지막 숫자가 선택이다", () => {
    const p0 = rules.start();
    for (const bad of [0, 13, 2.5, "3", null, { pick: 3 }, Number.NaN]) {
      expect(rules.move(board, p0, bad)).toBe(p0);
    }
    const p1 = rules.move(board, p0, 3);
    expect(p1).toEqual({ pick: 3 });
    expect(rules.move(board, p1, 3)).toBe(p1);
    expect(rules.move(board, p1, 12)).toEqual({ pick: 12 });
  });

  it("숫자 범위는 참가자 수, 혼자(·2명)는 3", () => {
    expect([1, 2, 3, 7, 12].map(pickRange)).toEqual([3, 3, 3, 7, 12]);
  });
});

describe("unique-pick 채점 (settle)", () => {
  it("혼자 고른 숫자가 큰 순, 겹침·미선택은 탈락", () => {
    expect(settle({ a: 3, b: 2, c: 2, d: null })).toEqual({
      a: { value: 3 },
      b: { value: 2, record: 2, eliminated: true },
      c: { value: 2, record: 2, eliminated: true },
      d: { value: 0, eliminated: true },
    });
  });

  it("순위: 혼자 고른 가장 큰 숫자가 1등, 겹침·미선택은 공동 꼴찌(rank = 인원 수)", () => {
    expect(rank({ a: 1, b: 4, c: 4, d: 2 })).toEqual([
      { playerId: "d", rank: 1, value: 2 },
      { playerId: "a", rank: 2, value: 1 },
      { playerId: "b", rank: 4, value: 4, record: 4, eliminated: true },
      { playerId: "c", rank: 4, value: 4, record: 4, eliminated: true },
    ]);
  });

  it("3명 이상 겹쳐도 2명과 같다: 고른 사람 모두 겹침", () => {
    const r = settle({ a: 2, b: 2, c: 2, d: 1 });
    expect(r.a).toEqual({ value: 2, record: 2, eliminated: true });
    expect(r.b).toEqual(r.a);
    expect(r.c).toEqual(r.a);
    expect(r.d).toEqual({ value: 1 });
  });

  it("전원 겹침이면 모두 탈락이라 1등이 없다", () => {
    const ranking = rank({ a: 3, b: 3, c: 1, d: 1 });
    expect(ranking.every((e) => e.eliminated && e.rank === 4)).toBe(true);
  });

  it("아무도 고르지 않으면 모두 탈락", () => {
    expect(rank({ a: null, b: null, c: null }).map((e) => [e.rank, e.eliminated])).toEqual([
      [3, true],
      [3, true],
      [3, true],
    ]);
  });

  it("3명: 범위 1~3, 범위 밖 숫자(4)는 고르지 않은 것으로 친다", () => {
    expect(settle({ a: 3, b: 1, c: 4 })).toEqual({
      a: { value: 3 },
      b: { value: 1 },
      c: { value: 0, eliminated: true },
    });
  });

  it("12명: 범위 1~12, 모두 다르면 큰 숫자 순으로 1~12등", () => {
    const picks = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`p${i}`, i + 1]));
    const ranking = rank(picks);
    expect(ranking.map((e) => e.value)).toEqual([12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);
    expect(ranking.map((e) => e.rank)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  });

  it("수를 두지 않은 참가자(play 없음)는 고르지 않음", () => {
    const entries = boardEntries(rules, board, ["a", "b", "c"], { a: { pick: 2 } }, cfg, END);
    expect(entries).toEqual([
      { playerId: "a", value: 2 },
      { playerId: "b", value: 0, eliminated: true },
      { playerId: "c", value: 0, eliminated: true },
    ]);
  });
});

// 로비에서는 2명이면 고를 수 없지만, 3명으로 시작한 경기에서 한 명이 빠지면 2명으로 한다 (SPEC Q19)
describe("unique-pick 2명", () => {
  it("범위 1~3: 3도 고를 수 있고 4는 고르지 않은 것", () => {
    expect(settle({ a: 3, b: 4 })).toEqual({ a: { value: 3 }, b: { value: 0, eliminated: true } });
  });

  it("다르게 고르면 큰 숫자가 1등, 작은 숫자가 2등", () => {
    expect(rank({ a: 2, b: 3 })).toEqual([
      { playerId: "b", rank: 1, value: 3 },
      { playerId: "a", rank: 2, value: 2 },
    ]);
  });

  it("같은 숫자면 둘 다 겹침(공동 꼴찌 rank 2), 1등 없음", () => {
    expect(rank({ a: 3, b: 3 })).toEqual([
      { playerId: "a", rank: 2, value: 3, record: 3, eliminated: true },
      { playerId: "b", rank: 2, value: 3, record: 3, eliminated: true },
    ]);
  });

  it("한 명만 고르면 그 사람이 1등", () => {
    expect(rank({ a: 1, b: null }).map((e) => [e.playerId, e.rank])).toEqual([
      ["a", 1],
      ["b", 2],
    ]);
  });
});

describe("unique-pick 혼자 연습", () => {
  it("범위 1~3, 고른 숫자 그대로 1등", () => {
    expect(rank({ me: 3 })).toEqual([{ playerId: "me", rank: 1, value: 3 }]);
    expect(rank({ me: 1 })).toEqual([{ playerId: "me", rank: 1, value: 1 }]);
    // 범위 밖(4)은 고르지 않은 것
    expect(rank({ me: 4 })).toEqual([{ playerId: "me", rank: 1, value: 0, eliminated: true }]);
  });

  it("고르지 않아도 1등 (기록은 고르지 않음)", () => {
    expect(rank({ me: null })).toEqual([{ playerId: "me", rank: 1, value: 0, eliminated: true }]);
  });

  it("result(한 사람)는 혼자 settle과 같다", () => {
    expect(rules.result(board, { pick: 2 })).toEqual({ value: 2 });
    expect(rules.result(board, { pick: null })).toEqual({ value: 0, eliminated: true });
  });
});

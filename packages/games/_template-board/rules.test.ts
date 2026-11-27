import { createRng } from "@hocade/shared";
import { checkBoardContract } from "@hocade/shared/testing";
import { describe, expect, it } from "vitest";
import { manifest } from "./manifest";
import { CONFIGS, rules } from "./rules";

const cfg = CONFIGS.normal;
const board = rules.board(createRng(1), cfg);

describe("template-board 계약", () => {
  it("A형 판형 계약 테스트를 통과한다", () => {
    expect(
      checkBoardContract(manifest, rules, {
        randomMove: (_b, rng) => ({
          cards: [rng.int(0, cfg.cards - 1)],
          submit: rng.int(0, 9) === 0,
        }),
      }),
    ).toEqual([]);
  });
});

describe("template-board 규칙", () => {
  it("같은 시드면 같은 판, 카드 수·정답 수는 난이도대로", () => {
    expect(rules.board(createRng(1), cfg)).toEqual(board);
    expect(board.cards).toHaveLength(cfg.cards);
    expect(new Set(board.cards).size).toBe(cfg.cards);
    expect(board.answers).toHaveLength(cfg.answers);
  });

  it("외우기 전·제출 뒤·모양이 틀린 수는 받지 않는다", () => {
    const p0 = rules.start();
    expect(rules.move(board, p0, { cards: [0] }, cfg.memorizeMs - 1, cfg)).toBe(p0);
    for (const bad of [null, { cards: [0, 0] }, { cards: [99] }, { cards: [0, 1, 2] }]) {
      expect(rules.move(board, p0, bad, cfg.memorizeMs, cfg)).toBe(p0);
    }
    const done = rules.move(board, p0, { cards: [0], submit: true }, 5_000, cfg);
    expect(done).toEqual({ picked: [0], submittedAt: 5_000 });
    expect(rules.move(board, done, { cards: [1] }, 6_000, cfg)).toBe(done);
  });

  it("맞힌 수, 기준 시각은 제출 시각이고 제출하지 않았으면 끝", () => {
    const right = rules.move(board, rules.start(), { cards: board.answers }, 4_000, cfg);
    expect(rules.result(board, right, cfg, 15_000)).toEqual({ value: cfg.answers, atMs: 15_000 });
    const submitted = rules.move(
      board,
      rules.start(),
      { cards: [board.answers[0]!], submit: true },
      4_000,
      cfg,
    );
    expect(rules.result(board, submitted, cfg, 15_000)).toEqual({ value: 1, atMs: 4_000 });
  });
});

import { createRng } from "@hocade/shared";
import { checkBoardContract } from "@hocade/shared/testing";
import { describe, expect, it } from "vitest";
import { COUNTRIES, GROUPS } from "./data";
import { FLAG_URLS } from "./flagUrls";
import { manifest } from "./manifest";
import { CONFIGS, type FlagsBoard, rules } from "./rules";

const cfg = CONFIGS.normal;
const END = manifest.durationSec * 1000;
const boardOf = (seed: number, difficulty = "normal"): FlagsBoard =>
  rules.board(createRng(seed), rules.config(difficulty));
const groupOf = (code: string) => GROUPS.findIndex((g) => g.includes(code));
/** 정답 카드 자리 */
const answerSlots = (b: FlagsBoard) => b.answers.map((code) => b.cards.indexOf(code));

describe("flags 계약", () => {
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

  it("외우기 18초(한 장 1.2초 × 5장 × 3번) + 고르기 20초, 맞힌 개수가 많은 순·같으면 먼저 제출한 사람이 위", () => {
    expect(cfg.showMs).toBe(1_200);
    expect(cfg.laps).toBe(3);
    expect(cfg.memorizeMs).toBe(cfg.showMs * cfg.answers * cfg.laps);
    expect(cfg.memorizeMs).toBe(18_000);
    expect(manifest.durationSec * 1000).toBe(cfg.memorizeMs + 20_000);
    expect(manifest.scoring).toEqual({ metric: "points", order: "desc", tieBreak: "earliest" });
  });
});

describe("flags 데이터", () => {
  it("UN 회원국 193개국이고 모두 그림이 있다", () => {
    const codes = Object.keys(COUNTRIES);
    expect(codes).toHaveLength(193);
    expect(Object.keys(FLAG_URLS).sort()).toEqual([...codes].sort());
  });

  it("묶음은 2개국 이상, 모두 UN 회원국이고, 한 국기는 한 묶음에만 있다 (Q56)", () => {
    const all = GROUPS.flat();
    expect(GROUPS.length).toBeGreaterThanOrEqual(cfg.answers);
    for (const g of GROUPS) expect(g.length).toBeGreaterThanOrEqual(2);
    for (const c of all) expect(COUNTRIES[c]).toBeDefined();
    expect(new Set(all).size).toBe(all.length);
  });

  it("거의 같은 국기(인도네시아·모나코, 루마니아·차드)는 같은 묶음이라 함께 나온다", () => {
    expect(groupOf("id")).toBe(groupOf("mc"));
    expect(groupOf("ro")).toBe(groupOf("td"));
  });
});

describe("flags 판", () => {
  it("같은 시드면 같은 판, 보통 25장·어려움 30장", () => {
    expect(boardOf(1)).toEqual(boardOf(1));
    expect(boardOf(1)).not.toEqual(boardOf(2));
    expect(boardOf(1).cards).toHaveLength(25);
    expect(boardOf(1, "hard").cards).toHaveLength(30);
  });

  it.each(["normal", "hard"] as const)(
    "%s: 1000판 모두 정답 5개가 서로 다른 묶음, 정답마다 같은 묶음 미끼, 같은 국기는 한 장",
    (difficulty) => {
      const rng = createRng(7);
      const c = CONFIGS[difficulty];
      let together = 0;
      for (let n = 0; n < 1000; n++) {
        const b = rules.board(rng, c);
        expect(b.cards).toHaveLength(c.cards);
        expect(new Set(b.cards).size).toBe(c.cards);
        for (const code of b.cards) expect(COUNTRIES[code]).toBeDefined();
        expect(b.answers).toHaveLength(5);
        expect(new Set(b.answers.map(groupOf)).size).toBe(5);
        for (const a of b.answers) {
          expect(b.cards).toContain(a);
          const mates = GROUPS[groupOf(a)]!.filter((x) => x !== a);
          expect(mates.some((m) => b.cards.includes(m))).toBe(true);
        }
        if (b.cards.includes("id") && b.cards.includes("mc")) together += 1;
      }
      // 닮은 국기가 실제로 한 판에 함께 나온다
      expect(together).toBeGreaterThan(0);
    },
  );
});

describe("flags 고르기·제출", () => {
  const b = boardOf(3);
  const slots = answerSlots(b);
  const p0 = rules.start();

  it("외우기가 끝나기 전 선택·제출은 받지 않는다", () => {
    expect(rules.move(b, p0, { cards: [0] }, 17_999, cfg)).toBe(p0);
    expect(rules.move(b, p0, { cards: [0] }, 18_000, cfg)).toEqual({
      picked: [0],
      submittedAt: null,
    });
  });

  it("선택은 마지막으로 받은 것이 남는다 (해제 포함)", () => {
    const p1 = rules.move(b, p0, { cards: [0, 1] }, 19_000, cfg);
    const p2 = rules.move(b, p1, { cards: [1] }, 20_000, cfg);
    expect(p2).toEqual({ picked: [1], submittedAt: null });
  });

  it("5장 초과·중복·범위 밖·모양이 틀린 수는 받지 않는다", () => {
    for (const bad of [
      { cards: [0, 1, 2, 3, 4, 5] },
      { cards: [0, 0] },
      { cards: [25] },
      { cards: [-1] },
      { cards: [1.5] },
      { cards: "0" },
      null,
      7,
    ]) {
      expect(rules.move(b, p0, bad, 20_000, cfg)).toBe(p0);
    }
  });

  it("제출하면 확정되고 그 뒤 수는 받지 않는다. 5장보다 적게 내도 된다", () => {
    const done = rules.move(b, p0, { cards: [slots[0]!], submit: true }, 22_000, cfg);
    expect(done).toEqual({ picked: [slots[0]], submittedAt: 22_000 });
    expect(rules.move(b, done, { cards: slots }, 23_000, cfg)).toBe(done);
    expect(rules.result(b, done, cfg, END)).toEqual({ value: 1, atMs: 22_000 });
  });

  it("점수는 고른 카드 중 정답 수(틀린 카드 감점 없음), 미제출은 고르기 끝 시각", () => {
    const wrong = b.cards.map((_, i) => i).filter((i) => !slots.includes(i));
    const p = rules.move(b, p0, { cards: [slots[0]!, slots[1]!, wrong[0]!] }, 28_000, cfg);
    expect(rules.result(b, p, cfg, END)).toEqual({ value: 2, atMs: END });
    const all = rules.move(b, p0, { cards: slots, submit: true }, 26_000, cfg);
    expect(rules.result(b, all, cfg, END)).toEqual({ value: 5, atMs: 26_000 });
    expect(rules.result(b, p0, cfg, END)).toEqual({ value: 0, atMs: END });
  });
});

import type { AnswerResult } from "@hocade/shared";
import { rankByValue } from "@hocade/shared";
import { checkParallelContract } from "@hocade/shared/testing";
import { describe, expect, it } from "vitest";
import { manifest } from "./manifest";
import { CONFIGS, isOver, rules, stopRecord } from "./rules";

const cfg = rules.config("normal");
/** 기록으로 받을 수 있는 상한 = 제한시간 */
const DURATION_MS = manifest.durationSec * 1000;

/** 0번 답 하나. value는 브라우저 기록, atMs는 서버가 받은 시각 */
const stop = (value: number | undefined, atMs = value ?? 0): AnswerResult[] => [
  { q: 0, correct: true, atMs, ...(value === undefined ? {} : { value }) },
];

describe("ten-seconds 계약", () => {
  it("문제열형 계약 테스트를 통과한다", () => {
    expect(checkParallelContract(manifest, rules, { solve: () => 10_000 })).toEqual([]);
  });

  it("오차가 작은 순(asc), 같으면 공동 순위, 기회는 한 번", () => {
    expect(manifest.scoring).toEqual({ metric: "time", order: "asc", tieBreak: "shared" });
    expect(manifest.durationSec).toBe(15);
    expect(manifest.input.actions).toEqual(["action1"]);
  });
});

describe("ten-seconds config", () => {
  it("어려움만 3초부터 가리고 10초 초과 탈락은 둘 다. 목표 10초·허용 2초는 같다 (M5-73)", () => {
    expect(rules.config("normal")).toEqual({
      targetMs: 10_000,
      toleranceMs: 2_000,
      hideAfterMs: null,
      eliminateOver: true,
    });
    expect(rules.config("hard")).toEqual({
      targetMs: 10_000,
      toleranceMs: 2_000,
      hideAfterMs: 3_000,
      eliminateOver: true,
    });
  });

  it("모르는 난이도는 기본 난이도로 대체한다", () => {
    expect(rules.config("easy")).toEqual(CONFIGS.normal);
  });
});

describe("ten-seconds value (브라우저 기록 받기)", () => {
  it("0 ~ 제한시간 안의 숫자만 받는다", () => {
    expect(rules.value({}, 0)).toBe(0);
    expect(rules.value({}, 9_876.5)).toBe(9_876.5);
    expect(rules.value({}, DURATION_MS)).toBe(DURATION_MS);
  });

  it("범위 밖·숫자가 아닌 답은 쓰지 않는다 (클라이언트 값을 믿지 않는다)", () => {
    for (const bad of [
      "10000",
      null,
      undefined,
      {},
      [],
      NaN,
      Infinity,
      -1,
      DURATION_MS + 1,
      true,
    ]) {
      expect(rules.value({}, bad)).toBeUndefined();
      expect(rules.check({}, bad)).toBe(false);
    }
  });
});

describe("ten-seconds 기록·오차", () => {
  it("정확히 10.00초면 오차 0", () => {
    expect(rules.score(stop(10_000), cfg)).toBe(0);
    expect(rules.record(stop(10_000), cfg)).toBe(10_000);
  });

  it("빠른지 늦은지는 구분하지 않는다", () => {
    expect(rules.score(stop(9_770), cfg)).toBe(230);
    expect(rules.score(stop(10_230), cfg)).toBe(230);
  });

  it("기록은 1/100초 단위로 반올림한다 (9.994 → 9.99, 9.995 → 10.00)", () => {
    expect(rules.record(stop(9_994), cfg)).toBe(9_990);
    expect(rules.score(stop(9_994), cfg)).toBe(10);
    expect(rules.record(stop(9_995), cfg)).toBe(10_000);
    expect(rules.score(stop(9_995), cfg)).toBe(0);
  });

  it("멈추지 않으면 오차 10.00초, 기록은 없다", () => {
    expect(rules.score([], cfg)).toBe(10_000);
    expect(rules.record([], cfg)).toBeUndefined();
  });

  it("기록과 받은 시각의 차이가 2초 이하면 기록, 넘으면 받은 시각을 쓴다", () => {
    expect(stopRecord(stop(10_000, 12_000), cfg)).toBe(10_000); // 정확히 2초 차이: 기록
    expect(stopRecord(stop(10_000, 8_000), cfg)).toBe(10_000);
    expect(stopRecord(stop(10_000, 12_001), cfg)).toBe(12_000); // 2초 넘음: 받은 시각(반올림)
    expect(stopRecord(stop(7_999, 10_000), cfg)).toBe(10_000);
  });

  it("기록이 없는 답(모양이 이상해 value가 빠짐)은 받은 시각을 쓴다", () => {
    expect(stopRecord(stop(undefined, 10_444), cfg)).toBe(10_440);
    expect(rules.score(stop(undefined, 10_444), cfg)).toBe(440);
  });

  it("기회는 한 번: 두 번째 답은 세지 않는다", () => {
    const results: AnswerResult[] = [
      { q: 0, correct: true, atMs: 9_000, value: 9_000 },
      { q: 1, correct: true, atMs: 10_000, value: 10_000 },
    ];
    expect(rules.score(results, cfg)).toBe(1_000);
    expect(rules.record(results, cfg)).toBe(9_000);
  });

  it("어려움도 같은 방식으로 잰다 (숫자 가림은 화면만의 차이)", () => {
    expect(rules.score(stop(9_770), rules.config("hard"))).toBe(230);
  });
});

describe("ten-seconds 순위 (rankByValue, asc·shared)", () => {
  it("오차가 작은 순, 같으면 공동 순위, 멈추지 않은 사람은 맨 뒤", () => {
    const entry = (playerId: string, results: AnswerResult[]) => ({
      playerId,
      value: rules.score(results, cfg),
      record: rules.record(results, cfg),
    });
    const ranking = rankByValue(
      [entry("a", stop(9_770)), entry("b", stop(10_230)), entry("c", stop(10_050)), entry("d", [])],
      manifest.scoring.order,
      manifest.scoring.tieBreak,
    );
    expect(ranking).toEqual([
      { playerId: "c", rank: 1, value: 50, record: 10_050 },
      { playerId: "a", rank: 2, value: 230, record: 9_770 },
      { playerId: "b", rank: 2, value: 230, record: 10_230 },
      { playerId: "d", rank: 4, value: 10_000 },
    ]);
  });
});

describe("ten-seconds 탈락 (M10-26·M5-73, SPEC Q94)", () => {
  const hard = rules.config("hard");

  it("반올림한 기록이 10.00초까지는 통과, 10.01초부터 탈락", () => {
    expect(rules.eliminated(stop(10_000), hard)).toBe(false);
    expect(rules.eliminated(stop(10_004), hard)).toBe(false); // 반올림 10.00
    expect(rules.eliminated(stop(10_005), hard)).toBe(true); // 반올림 10.01
    expect(rules.eliminated(stop(10_010), hard)).toBe(true);
    expect(rules.eliminated(stop(0), hard)).toBe(false); // 빨라도 탈락은 아니다 (오차 10초)
  });

  it("멈추지 않으면 탈락", () => {
    expect(rules.eliminated([], hard)).toBe(true);
  });

  it("받은 시각으로 대신한 기록도 같은 기준이다", () => {
    expect(rules.eliminated(stop(9_000, 12_001), hard)).toBe(true); // 기록 무시 → 12.00초
  });

  it("보통도 같은 기준으로 탈락한다 (M5-73)", () => {
    expect(rules.eliminated(stop(10_004), cfg)).toBe(false);
    expect(rules.eliminated(stop(10_005), cfg)).toBe(true);
    expect(rules.eliminated(stop(10_230), cfg)).toBe(true);
    expect(rules.eliminated([], cfg)).toBe(true);
  });

  it("isOver(씬의 빨간 숫자)는 탈락과 같은 경계다", () => {
    expect(isOver(10_000, cfg)).toBe(false);
    expect(isOver(10_004, cfg)).toBe(false); // 반올림 10.00
    expect(isOver(10_005, cfg)).toBe(true); // 반올림 10.01
    expect(isOver(10_005, hard)).toBe(true);
    expect(isOver(9_000, hard)).toBe(false);
    expect(isOver(10_230, { ...cfg, eliminateOver: false })).toBe(false);
  });

  it("탈락자는 공동 꼴찌(rank = 인원 수), 오차·기록은 그대로 싣는다", () => {
    const entry = (playerId: string, results: AnswerResult[]) => ({
      playerId,
      value: rules.score(results, hard),
      record: rules.record(results, hard),
      ...(rules.eliminated(results, hard) ? { eliminated: true as const } : {}),
    });
    const ranking = rankByValue(
      [entry("a", stop(9_770)), entry("b", stop(10_050)), entry("c", stop(500)), entry("d", [])],
      manifest.scoring.order,
      manifest.scoring.tieBreak,
    );
    expect(ranking).toEqual([
      { playerId: "a", rank: 1, value: 230, record: 9_770 },
      { playerId: "c", rank: 2, value: 9_500, record: 500 },
      { playerId: "b", rank: 4, value: 50, record: 10_050, eliminated: true },
      { playerId: "d", rank: 4, value: 10_000, eliminated: true },
    ]);
  });
});

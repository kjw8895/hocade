// 오늘의 도전 정의 (SPEC M10-9)
import { gameModes, ROOM_DIFFICULTIES } from "@hocade/shared";
import { describe, expect, it } from "vitest";
import {
  DAILY_DIFFICULTY,
  DAILY_DURATION_SEC,
  DAILY_GAMES,
  dailyAnswer,
  dailyChallenge,
  dailyDateKey,
  dailyRules,
  dailySeed,
  isDailyGame,
  isDateKey,
  nextDailyAt,
  nextDailyGame,
  replayDaily,
} from "./daily";
import { games } from "./index";

describe("날짜", () => {
  it("한국 시각 00:00에 날짜가 바뀐다", () => {
    expect(dailyDateKey(Date.parse("2026-12-11T14:59:59.999Z"))).toBe("2026-12-11");
    expect(dailyDateKey(Date.parse("2026-12-11T15:00:00.000Z"))).toBe("2026-12-12");
  });

  it("다음 도전 시각은 다음 한국 자정이다", () => {
    expect(nextDailyAt(Date.parse("2026-12-11T03:00:00Z"))).toBe(
      Date.parse("2026-12-11T15:00:00Z"),
    );
    expect(nextDailyAt(Date.parse("2026-12-11T15:00:00Z"))).toBe(
      Date.parse("2026-12-12T15:00:00Z"),
    );
  });

  it("날짜 모양을 검사한다", () => {
    expect(isDateKey("2026-12-11")).toBe(true);
    expect(isDateKey("2026-02-30")).toBe(false);
    expect(isDateKey("2026-1-1")).toBe(false);
    expect(isDateKey("")).toBe(false);
  });
});

describe("게임·시드", () => {
  it("순환 목록은 매니페스트 modes에 daily가 있는 게임을 등록 순서대로 (SPEC M10-49)", () => {
    const fromManifests = Object.entries(games)
      .filter(([, g]) => gameModes(g.manifest).includes("daily"))
      .map(([id]) => id);
    expect(DAILY_GAMES).toEqual(fromManifests);
    // 지금까지의 순환 순서가 그대로다 (바뀌면 운영 순환이 어긋난다)
    expect(DAILY_GAMES).toEqual(["block-roll", "shape-fit", "one-stroke"]);
  });

  it("지난 게임의 다음 게임이 나오고, 목록 끝이면 처음으로", () => {
    expect(DAILY_GAMES).toEqual(["block-roll", "shape-fit", "one-stroke"]);
    expect(nextDailyGame("2026-12-12", "block-roll")).toBe("shape-fit");
    expect(nextDailyGame("2026-12-12", "shape-fit")).toBe("one-stroke");
    expect(nextDailyGame("2026-12-12", "one-stroke")).toBe("block-roll");
  });

  it("지난 도전이 없거나 목록에 없는 게임이면 날짜로 정한다", () => {
    const a = nextDailyGame("2026-12-11", null);
    expect(nextDailyGame("2026-12-11", "gugudan")).toBe(a);
    expect(nextDailyGame("2026-12-12", null)).not.toBe(a);
  });

  it("시드는 날짜로 정해지고 날짜마다 다르다 (3년 동안 겹치지 않음)", () => {
    expect(dailySeed("2026-12-11")).toBe(dailySeed("2026-12-11"));
    const seeds = new Set<number>();
    for (let i = 0; i < 365 * 3; i++) {
      seeds.add(dailySeed(dailyDateKey(Date.parse("2026-12-11T03:00:00Z") + i * 86_400_000)));
    }
    expect(seeds.size).toBe(365 * 3);
  });

  it("매우 어려움·10분 (SPEC M10-47-4)", () => {
    expect(dailyChallenge("2026-12-11", "shape-fit", 7)).toEqual({
      date: "2026-12-11",
      gameId: "shape-fit",
      seed: 7,
      difficulty: "very-hard",
      durationSec: 600,
    });
    expect(isDailyGame("block-roll")).toBe(true);
    expect(isDailyGame("gugudan")).toBe(false);
  });

  it("날짜가 아니면 던진다", () => {
    expect(() => dailyChallenge("today", "block-roll", 1)).toThrow(RangeError);
  });
});

describe("대상 게임 조건", () => {
  it.each(DAILY_GAMES)("%s: 판형, 1명 가능, 매우 어려움 있음, 시간 채점, done 훅 있음", (id) => {
    const { manifest } = games[id];
    expect({
      kind: manifest.kind,
      solo: manifest.players.min <= 1,
      veryHard: (manifest.difficulties as readonly string[]).includes(DAILY_DIFFICULTY),
      metric: manifest.scoring.metric,
      done: typeof dailyRules(id).done,
    }).toEqual({ kind: "board", solo: true, veryHard: true, metric: "time", done: "function" });
  });

  it("오늘의 도전 난이도는 방에서 고를 수 없는 난이도다 (SPEC Q130)", () => {
    expect(DAILY_DIFFICULTY).toBe("very-hard");
    expect(ROOM_DIFFICULTIES).not.toContain(DAILY_DIFFICULTY);
  });

  it("제한시간은 일반 경기보다 길다", () => {
    for (const id of DAILY_GAMES) {
      expect(DAILY_DURATION_SEC).toBeGreaterThan(games[id].manifest.durationSec);
    }
  });
});

/** 그날 날짜 시드로 만든 도전 (게임은 번갈아) */
const challengeOf = (date: string) =>
  dailyChallenge(date, nextDailyGame(date, null), dailySeed(date));
const answer = (date: string) => dailyAnswer(challengeOf(date));

describe("replayDaily", () => {
  const dates = ["2026-12-11", "2026-12-12"];

  it.each(dates)("%s: 정답 수 목록이면 완주", (date) => {
    expect(replayDaily(challengeOf(date), answer(date))).toBe(true);
  });

  it.each(dates)("%s: 마지막 수가 빠지면 미완주", (date) => {
    expect(replayDaily(challengeOf(date), answer(date).slice(0, -1))).toBe(false);
  });

  it("빈 목록·모양이 이상한 수는 미완주이고 던지지 않는다", () => {
    const c = challengeOf("2026-12-11");
    expect(replayDaily(c, [])).toBe(false);
    expect(replayDaily(c, [null, 1, "x", { p: -1 }, [1, 2], { p: 999, r: 0, x: 0, y: 0 }])).toBe(
      false,
    );
  });

  it.each(DAILY_GAMES)("%s: 그 게임 차례의 정답 수 목록으로 완주, 빠지면 미완주 (M10-48)", (id) => {
    const c = dailyChallenge("2026-12-11", id, dailySeed("2026-12-11"));
    const moves = dailyAnswer(c);
    expect(replayDaily(c, moves)).toBe(true);
    expect(replayDaily(c, moves.slice(0, -1))).toBe(false);
  });

  it("한붓그리기: 매우 어려움 8×8·끝 칸 고정 판, 정답은 완성한 줄 하나, 줄이 한 칸 빠지면 미완주 (M10-48·M5-99)", () => {
    const c = dailyChallenge("2026-12-11", "one-stroke", dailySeed("2026-12-11"));
    const moves = dailyAnswer(c) as { path: number[] }[];
    expect(moves).toHaveLength(1);
    const cells = 8 * 8;
    const blocked = cells - moves[0]!.path.length;
    expect(blocked).toBeGreaterThanOrEqual(8);
    expect(blocked).toBeLessThanOrEqual(13);
    expect(replayDaily(c, [{ path: moves[0]!.path.slice(0, -1) }])).toBe(false);
  });

  it("다른 날짜의 정답으로는 풀리지 않는다", () => {
    expect(replayDaily(challengeOf("2026-12-13"), answer("2026-12-11"))).toBe(false);
  });
});

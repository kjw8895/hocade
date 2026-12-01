// A형 판형 로컬 루프: 서버 room/boardRound.ts와 같은 판·같은 수락 규칙인지 고정한다 (M5-17)
import type { BoardRules, GameManifest, RankEntry } from "@hocade/shared";
import { createRng } from "@hocade/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createLocalBoardLoop } from "./localBoardLoop";

type Board = { answers: number[] };
type Play = { picked: number[]; submittedAt: number | null };
const rules: BoardRules<object, Board, Play> = {
  config: () => ({}),
  board: (rng) => ({ answers: rng.shuffle([0, 1, 2, 3, 4, 5]).slice(0, 2) }),
  start: () => ({ picked: [], submittedAt: null }),
  move(_b, play, move, atMs) {
    if (atMs < 1_000 || play.submittedAt !== null) return play;
    const m = move as { cards: number[]; submit?: boolean };
    return { picked: [...m.cards], submittedAt: m.submit === true ? atMs : null };
  },
  result: (b, play, _cfg, endMs) => ({
    value: play.picked.filter((c) => b.answers.includes(c)).length,
    atMs: play.submittedAt ?? endMs,
  }),
};
const manifest: GameManifest = {
  id: "dummy-board",
  version: 1,
  kind: "board",
  players: { min: 1, max: 12 },
  difficulties: ["normal"],
  defaultDifficulty: "normal",
  durationSec: 10,
  scoring: { metric: "points", order: "desc", tieBreak: "earliest" },
  input: { actions: ["pointer"] },
  stage: "light",
  platforms: { keyboard: true, touch: true },
  tags: [],
  status: "hidden",
};
const SEED = 99;
const ME = "p0";
const answers = rules.board(createRng(SEED), {}).answers;

function setup() {
  const ended: RankEntry[][] = [];
  const loop = createLocalBoardLoop({
    manifest,
    rules,
    difficulty: "normal",
    seed: SEED,
    me: ME,
    onEnd: (r) => ended.push(r),
  });
  return { loop, ended };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("createLocalBoardLoop", () => {
  it("서버와 같은 판으로 채점하고, 제한시간에 onEnd로 값을 낸다", () => {
    const { loop, ended } = setup();
    loop.start();
    vi.advanceTimersByTime(2_000);
    loop.net.send({ q: 0, a: { cards: answers, submit: true } });
    expect(loop.peek()).toMatchObject({ q: 1, play: { picked: answers, submittedAt: 2_000 } });
    vi.advanceTimersByTime(manifest.durationSec * 1000);
    expect(ended).toEqual([[{ playerId: ME, rank: 1, value: 2 }]]);
    expect(loop.peek().over).toBe(true);
  });

  it("result.noRecord는 서버와 같이 결과에 싣는다 (다른 색 한 칸: 다 못 풂, M5-59)", () => {
    const ended: RankEntry[][] = [];
    const loop = createLocalBoardLoop({
      manifest,
      rules: { ...rules, result: () => ({ value: 7, noRecord: true }) },
      difficulty: "normal",
      seed: SEED,
      me: ME,
      onEnd: (r) => ended.push(r),
    });
    loop.start();
    vi.advanceTimersByTime(manifest.durationSec * 1000);
    expect(ended).toEqual([[{ playerId: ME, rank: 1, value: 7, noRecord: true }]]);
  });

  it("settle이 있으면 서버와 같이 그것으로 채점한다 (혼자면 나만 넘어감, M5-61)", () => {
    const ended: RankEntry[][] = [];
    const seen: string[][] = [];
    const loop = createLocalBoardLoop({
      manifest,
      rules: {
        ...rules,
        result: () => {
          throw new Error("settle이 있으면 result를 부르지 않는다");
        },
        settle: (_b, plays) => {
          seen.push(Object.keys(plays));
          return { [ME]: { value: 4, record: 4, eliminated: true } };
        },
      },
      difficulty: "normal",
      seed: SEED,
      me: ME,
      onEnd: (r) => ended.push(r),
    });
    loop.start();
    vi.advanceTimersByTime(manifest.durationSec * 1000);
    expect(seen).toEqual([[ME]]);
    expect(ended).toEqual([[{ playerId: ME, rank: 1, value: 4, record: 4, eliminated: true }]]);
  });

  it("q는 순서대로 한 번씩, 받을지는 게임이 정한다 (시간 전 수는 그대로지만 순번은 넘어감)", () => {
    const { loop } = setup();
    loop.start();
    loop.net.send({ q: 0, a: { cards: [1] } }); // 0초: 게임이 받지 않음
    expect(loop.peek()).toMatchObject({ q: 1, play: { picked: [] } });
    vi.advanceTimersByTime(1_500);
    loop.net.send({ q: 0, a: { cards: [2] } }); // 같은 번호 → 무시
    loop.net.send({ q: 2, a: { cards: [3] } }); // 건너뜀 → 무시
    loop.net.send({ q: 1, a: { cards: [4] } });
    expect(loop.peek()).toMatchObject({ q: 2, play: { picked: [4] } });
  });

  it("move가 던지는 수는 반영하지 않고, start 전·끝난 뒤 수는 받지 않는다", () => {
    const { loop } = setup();
    loop.net.send({ q: 0, a: { cards: [1] } }); // start 전
    expect(loop.peek().q).toBe(0);
    loop.start();
    vi.advanceTimersByTime(2_000);
    loop.net.send({ q: 0, a: null }); // move가 던짐
    expect(loop.peek()).toMatchObject({ q: 1, play: { picked: [] } });
    vi.advanceTimersByTime(manifest.durationSec * 1000);
    loop.net.send({ q: 1, a: { cards: [1] } });
    expect(loop.peek().q).toBe(1);
  });

  it("done 훅과 allDoneEndSec가 있으면 서버처럼 끝난 뒤 그 초 뒤에 채점한다 (혼자 = 내가 끝남, M5-69)", () => {
    const ended: RankEntry[][] = [];
    const loop = createLocalBoardLoop({
      manifest: { ...manifest, allDoneEndSec: 5 },
      rules: { ...rules, done: (_b: Board, p: Play) => p.submittedAt !== null },
      difficulty: "normal",
      seed: SEED,
      me: ME,
      onEnd: (r) => ended.push(r),
    });
    loop.start();
    const original = loop.peek().endsAt!;
    vi.advanceTimersByTime(2_000);
    loop.net.send({ q: 0, a: { cards: answers, submit: true } });
    expect(loop.peek().endsAt).toBe(original - manifest.durationSec * 1000 + 7_000);
    vi.advanceTimersByTime(4_999);
    expect(ended).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(ended).toEqual([[{ playerId: ME, rank: 1, value: 2 }]]);
  });

  it("5초 뒤가 제한시간보다 늦으면 제한시간에 채점한다", () => {
    const ended: RankEntry[][] = [];
    const loop = createLocalBoardLoop({
      manifest: { ...manifest, allDoneEndSec: 5 },
      rules: { ...rules, done: (_b: Board, p: Play) => p.submittedAt !== null },
      difficulty: "normal",
      seed: SEED,
      me: ME,
      onEnd: (r) => ended.push(r),
    });
    loop.start();
    const original = loop.peek().endsAt!;
    vi.advanceTimersByTime(8_000);
    loop.net.send({ q: 0, a: { cards: answers, submit: true } });
    expect(loop.peek().endsAt).toBe(original);
    vi.advanceTimersByTime(1_999);
    expect(ended).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(ended).toEqual([[{ playerId: ME, rank: 1, value: 2 }]]);
  });

  it("stop하면 제한시간 타이머가 돌지 않는다", () => {
    const { loop, ended } = setup();
    loop.start();
    loop.stop();
    vi.advanceTimersByTime(manifest.durationSec * 2000);
    expect(ended).toEqual([]);
  });
});

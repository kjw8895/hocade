// M5-17: 판형 라운드 — 모두 같은 판, 수는 순서대로 한 번씩(Q46), 받을지는 게임 move가 정함,
// earliest 동점은 result.atMs, Storage 왕복에도 play 유지, 2초 묶음 저장(Q48)
import {
  createRng,
  type BoardRules,
  type GameManifest,
  type GameModule,
  type ServerMsg,
} from "@hocade/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ANSWER_SAVE_DELAY_MS } from "../room/answerSave";
import { boardRound } from "../room/boardRound";
import { RoomStateSchema, type RoomContext, type RoomState } from "../room/context";
import { initialState } from "../room/lobby";
import { NOOP_MATCH_LOG } from "../matchLog";

// ── 더미 판형: 카드 6장 중 정답 2장. 3초 전에는 고를 수 없고, 제출하면 확정 ─────────

type Board = { cards: number[]; answers: number[] };
type Play = { picked: number[]; submittedAt: number | null };
const MEMORIZE_MS = 3_000;
const rules: BoardRules<{ size: number }, Board, Play> = {
  config: (d) => ({ size: d === "hard" ? 8 : 6 }),
  board(rng, cfg) {
    const cards = rng.shuffle(Array.from({ length: cfg.size }, (_, i) => i));
    return { cards, answers: [cards[0]!, cards[1]!] };
  },
  start: () => ({ picked: [], submittedAt: null }),
  move(_b, play, move, atMs, cfg) {
    if (atMs < MEMORIZE_MS || play.submittedAt !== null) return play;
    const m = move as { cards: number[]; submit?: boolean };
    if (m.cards.some((c) => !Number.isInteger(c) || c < 0 || c >= cfg.size)) return play;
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
  difficulties: ["normal", "hard"],
  defaultDifficulty: "normal",
  durationSec: 20,
  scoring: { metric: "points", order: "desc", tieBreak: "earliest" },
  input: { actions: ["pointer"] },
  stage: "light",
  platforms: { keyboard: true, touch: true },
  tags: [],
  status: "hidden",
};
const GAME = { manifest, rules } as unknown as GameModule;
const SEED = 20261127;
const answersOf = (difficulty = "normal") =>
  rules.board(createRng(SEED), rules.config(difficulty), 1).answers;

// ── 가짜 RoomContext (parallelRound.test.ts와 같은 모양) ─────────────────

function fakeRoom(players: string[], difficulty = "normal") {
  const state: RoomState = {
    ...initialState(),
    code: "K7QM",
    phase: "playing",
    hostId: players[0]!,
    players: players.map((id, index) => ({ id, nickname: id, index, connected: true })),
    endsAt: Date.now() + manifest.durationSec * 1000,
    match: {
      round: 1,
      gameId: manifest.id,
      seed: SEED,
      played: [manifest.id],
      results: [],
      ranking: [],
    },
  };
  state.settings.difficulty = difficulty;
  const sent: ServerMsg[] = [];
  const ctx: RoomContext = {
    state,
    // runner는 ctx.games를 보지 않는다. 게임은 match가 인자로 넘긴다
    games: {},
    send: (_to, msg) => sent.push(msg),
    broadcast: (msg) => sent.push(msg),
    live: () => new Set(),
    reject: () => {},
    waiting: () => [],
    closeRoom: async () => {},
    metric: () => {},
    matchLog: NOOP_MATCH_LOG,
    schedule: async () => {},
    cancel: async () => {},
    save: vi.fn(async () => {}),
  };
  return { ctx, state };
}

const as = (playerId: string) => ({ playerId, kind: "guest" as const, nickname: playerId });
const answer = (q: number, a: unknown, round = 1) => ({ t: "answer" as const, round, q, a });

async function started(players: string[], difficulty?: string) {
  const room = fakeRoom(players, difficulty);
  await boardRound.start(room.ctx, GAME, SEED);
  return room;
}

/** 플레이 시작 + ms 시각에 수를 보낸다 */
function at(state: RoomState, ms: number) {
  const playStart = state.endsAt! - manifest.durationSec * 1000;
  vi.spyOn(Date, "now").mockReturnValue(playStart + ms);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("시작", () => {
  it("참가자마다 시작 play를 만들고, 난이도는 게임에 맞춰 정한다", async () => {
    const { state } = await started(["g_alice", "g_bob"], "easy");
    expect(state.board).toEqual({
      round: 1,
      difficulty: "normal",
      participants: ["g_alice", "g_bob"],
      plays: {
        g_alice: { picked: [], submittedAt: null },
        g_bob: { picked: [], submittedAt: null },
      },
      moves: {},
    });
  });
});

describe("수 받기", () => {
  it("서버가 같은 시드로 만든 판으로 채점한다 (클라이언트와 같은 판)", async () => {
    const { ctx, state } = await started(["g_alice"]);
    at(state, 5_000);
    boardRound.onMessage(ctx, GAME, as("g_alice"), answer(0, { cards: answersOf(), submit: true }));
    expect(boardRound.end(ctx, GAME)).toEqual([{ playerId: "g_alice", rank: 1, value: 2 }]);
  });

  it("q는 순서대로 한 번씩: 같은 번호·건너뛴 번호는 무시한다 (Q46)", async () => {
    const { ctx, state } = await started(["g_alice"]);
    at(state, 5_000);
    boardRound.onMessage(ctx, GAME, as("g_alice"), answer(0, { cards: [1] }));
    boardRound.onMessage(ctx, GAME, as("g_alice"), answer(0, { cards: [2] })); // 같은 번호
    boardRound.onMessage(ctx, GAME, as("g_alice"), answer(2, { cards: [3] })); // 건너뜀
    expect(state.board!.plays["g_alice"]).toEqual({ picked: [1], submittedAt: null });
    boardRound.onMessage(ctx, GAME, as("g_alice"), answer(1, { cards: [4] }));
    expect(state.board!.plays["g_alice"]).toEqual({ picked: [4], submittedAt: null });
    expect(state.board!.moves["g_alice"]).toBe(2);
  });

  it("받을지는 게임이 정한다: 외우기 시간 전 수는 play가 그대로지만 순번은 넘어간다", async () => {
    const { ctx, state } = await started(["g_alice"]);
    at(state, 1_000);
    boardRound.onMessage(ctx, GAME, as("g_alice"), answer(0, { cards: [1] }));
    expect(state.board!.plays["g_alice"]).toEqual({ picked: [], submittedAt: null });
    at(state, 4_000);
    boardRound.onMessage(ctx, GAME, as("g_alice"), answer(1, { cards: [1] }));
    expect(state.board!.plays["g_alice"]).toEqual({ picked: [1], submittedAt: null });
  });

  it("move가 던지는 모양 이상한 수는 반영하지 않는다", async () => {
    const { ctx, state } = await started(["g_alice"]);
    at(state, 5_000);
    for (const [q, bad] of [
      [0, null],
      [1, "x"],
      [2, { cards: "1" }],
    ] as const) {
      expect(() => boardRound.onMessage(ctx, GAME, as("g_alice"), answer(q, bad))).not.toThrow();
    }
    expect(state.board!.plays["g_alice"]).toEqual({ picked: [], submittedAt: null });
  });

  it("다른 라운드·참가자가 아닌 사람·제한시간 뒤·input 메시지는 무시한다", async () => {
    const { ctx, state } = await started(["g_alice"]);
    at(state, 5_000);
    boardRound.onMessage(ctx, GAME, as("g_alice"), answer(0, { cards: [1] }, 2));
    boardRound.onMessage(ctx, GAME, as("g_carol"), answer(0, { cards: [1] }));
    boardRound.onMessage(ctx, GAME, as("g_alice"), { t: "input", seq: 0, i: [{}] });
    at(state, manifest.durationSec * 1000); // endsAt에 도달
    boardRound.onMessage(ctx, GAME, as("g_alice"), answer(0, { cards: [1] }));
    expect(state.board!.moves).toEqual({});
    expect(state.board!.plays["g_alice"]).toEqual({ picked: [], submittedAt: null });
  });
});

describe("순위", () => {
  it("earliest: 같은 값이면 result.atMs(제출 시각, 미제출은 끝)가 이른 쪽이 위, 수 없는 참가자도 집계", async () => {
    const { ctx, state } = await started(["g_alice", "g_bob", "g_carol", "g_dave"]);
    const [a0, a1] = answersOf();
    at(state, 9_000);
    boardRound.onMessage(ctx, GAME, as("g_alice"), answer(0, { cards: [a0, a1], submit: true }));
    at(state, 6_000);
    boardRound.onMessage(ctx, GAME, as("g_bob"), answer(0, { cards: [a0, a1], submit: true }));
    at(state, 4_000); // 고르기만 하고 제출하지 않음 → 끝(20초)에 낸 것으로
    boardRound.onMessage(ctx, GAME, as("g_carol"), answer(0, { cards: [a0, a1] }));
    expect(boardRound.end(ctx, GAME)).toEqual([
      { playerId: "g_bob", rank: 1, value: 2 },
      { playerId: "g_alice", rank: 2, value: 2 },
      { playerId: "g_carol", rank: 3, value: 2 },
      { playerId: "g_dave", rank: 4, value: 0 },
    ]);
    expect(state.board).toBeNull();
  });

  it("제출 뒤 수는 게임이 받지 않는다", async () => {
    const { ctx, state } = await started(["g_alice"]);
    const [a0] = answersOf();
    at(state, 5_000);
    boardRound.onMessage(ctx, GAME, as("g_alice"), answer(0, { cards: [a0], submit: true }));
    boardRound.onMessage(ctx, GAME, as("g_alice"), answer(1, { cards: answersOf() }));
    expect(boardRound.end(ctx, GAME)[0]!.value).toBe(1);
  });

  it("result.noRecord는 순위표 그 줄에 싣는다 (다른 색 한 칸: 다 못 푼 사람, M5-59)", async () => {
    // 고른 카드가 없으면 "기록 없음"인 더미. 순위는 value(맞힌 수)대로
    const noRecordGame = {
      manifest,
      rules: {
        ...rules,
        result: (b: Board, play: Play, cfg: { size: number }, endMs: number) => ({
          ...rules.result(b, play, cfg, endMs),
          ...(play.picked.length === 0 ? { noRecord: true as const } : {}),
        }),
      },
    } as unknown as GameModule;
    const { ctx, state } = await started(["g_alice", "g_bob"]);
    at(state, 5_000);
    boardRound.onMessage(ctx, noRecordGame, as("g_alice"), answer(0, { cards: answersOf() }));
    expect(boardRound.end(ctx, noRecordGame)).toEqual([
      { playerId: "g_alice", rank: 1, value: 2 },
      { playerId: "g_bob", rank: 2, value: 0, noRecord: true },
    ]);
  });

  it("settle이 있으면 모두의 play를 한꺼번에 넘겨 순위를 낸다 (눈치 숫자, M5-61)", async () => {
    // 고른 카드 수가 남과 겹치면 탈락(공동 꼴찌, 0점). 수를 두지 않은 사람도 start의 play로 넘어온다
    const seen: Record<string, Play>[] = [];
    const settleGame = {
      manifest: { ...manifest, scoring: { ...manifest.scoring, tieBreak: "shared" } },
      rules: {
        ...rules,
        result: () => {
          throw new Error("settle이 있으면 result를 부르지 않는다");
        },
        settle(_b: Board, plays: Record<string, Play>) {
          seen.push(plays);
          const count = (p: Play) => p.picked.length;
          const all = Object.values(plays).map(count);
          return Object.fromEntries(
            Object.entries(plays).map(([id, p]) => [
              id,
              all.filter((n) => n === count(p)).length > 1
                ? { value: 0, eliminated: true as const }
                : { value: count(p) },
            ]),
          );
        },
      },
    } as unknown as GameModule;
    const { ctx, state } = await started(["g_alice", "g_bob", "g_carol", "g_dave"]);
    at(state, 5_000);
    boardRound.onMessage(ctx, settleGame, as("g_alice"), answer(0, { cards: [1] }));
    boardRound.onMessage(ctx, settleGame, as("g_bob"), answer(0, { cards: [2] }));
    boardRound.onMessage(ctx, settleGame, as("g_carol"), answer(0, { cards: [1, 2] }));
    expect(boardRound.end(ctx, settleGame)).toEqual([
      { playerId: "g_carol", rank: 1, value: 2 },
      { playerId: "g_dave", rank: 2, value: 0 },
      { playerId: "g_alice", rank: 4, value: 0, eliminated: true },
      { playerId: "g_bob", rank: 4, value: 0, eliminated: true },
    ]);
    expect(seen).toHaveLength(1);
    expect(Object.keys(seen[0]!)).toEqual(["g_alice", "g_bob", "g_carol", "g_dave"]);
    expect(seen[0]!["g_dave"]).toEqual({ picked: [], submittedAt: null });
  });

  it("settle이 던지면 모두 value 0으로 공동 순위 (라운드는 끝난다)", async () => {
    const broken = {
      manifest,
      rules: {
        ...rules,
        settle: () => {
          throw new Error("x");
        },
      },
    } as unknown as GameModule;
    const { ctx, state } = await started(["g_alice", "g_bob"]);
    at(state, 5_000);
    boardRound.onMessage(ctx, broken, as("g_alice"), answer(0, { cards: answersOf() }));
    expect(boardRound.end(ctx, broken).map((e) => [e.playerId, e.rank, e.value])).toEqual([
      ["g_alice", 1, 0],
      ["g_bob", 1, 0],
    ]);
  });

  it("어려움은 판이 다르다 (난이도에 맞는 판으로 채점)", async () => {
    const { ctx, state } = await started(["g_alice"], "hard");
    at(state, 5_000);
    boardRound.onMessage(ctx, GAME, as("g_alice"), answer(0, { cards: answersOf("hard") }));
    expect(boardRound.end(ctx, GAME)[0]!.value).toBe(2);
  });
});

describe("저장·복구", () => {
  it("Storage에서 다시 읽어도(RoomStateSchema) play·순번이 남고, 메모리가 지워져도 같은 판으로 이어 받는다", async () => {
    const first = await started(["g_alice"]);
    const [a0, a1] = answersOf();
    at(first.state, 5_000);
    boardRound.onMessage(first.ctx, GAME, as("g_alice"), answer(0, { cards: [a0] }));
    const again = fakeRoom(["g_alice"]);
    Object.assign(again.state, RoomStateSchema.parse(JSON.parse(JSON.stringify(first.state))));
    expect(again.state.board!.plays["g_alice"]).toEqual({ picked: [a0], submittedAt: null });
    boardRound.onMessage(again.ctx, GAME, as("g_alice"), answer(1, { cards: [a0, a1] }));
    expect(boardRound.end(again.ctx, GAME)[0]!.value).toBe(2);
  });

  it("2초 안의 수는 한 번에 저장하고, 라운드가 끝나면 기다리던 저장은 취소된다 (Q48)", async () => {
    const { ctx, state } = await started(["g_alice", "g_bob"]);
    const save = vi.mocked(ctx.save);
    save.mockClear();
    at(state, 5_000);
    boardRound.onMessage(ctx, GAME, as("g_alice"), answer(0, { cards: [1] }));
    boardRound.onMessage(ctx, GAME, as("g_bob"), answer(0, { cards: [2] }));
    expect(save).not.toHaveBeenCalled();
    vi.advanceTimersByTime(ANSWER_SAVE_DELAY_MS);
    expect(save).toHaveBeenCalledTimes(1);
    boardRound.onMessage(ctx, GAME, as("g_alice"), answer(1, { cards: [3] }));
    boardRound.end(ctx, GAME);
    vi.advanceTimersByTime(ANSWER_SAVE_DELAY_MS);
    expect(save).toHaveBeenCalledTimes(1);
  });
});

// ── M5-69: 모두 끝나면 allDoneEndSec 뒤 종료 ─────────────────────────────

/** 제출하면 끝(done)인 더미. 모두 제출하면 5초 뒤 라운드가 끝난다 */
const doneRules: BoardRules<{ size: number }, Board, Play> = {
  ...rules,
  done: (_b, play) => play.submittedAt !== null,
};
const DONE_GAME = {
  manifest: { ...manifest, id: "dummy-board-done", allDoneEndSec: 5 },
  rules: doneRules,
} as unknown as GameModule;

/** 마감을 당긴 뒤에도 원래 종료 시각을 기준으로 시각을 고정한다 (at()은 state.endsAt을 따라 움직인다) */
async function doneRoom(players: string[]) {
  const room = fakeRoom(players);
  room.state.match!.playEndsAt = room.state.endsAt!;
  const scheduled: { at: number; event: unknown }[] = [];
  room.ctx.schedule = async (when, event) => {
    scheduled.push({ at: when, event });
  };
  await boardRound.start(room.ctx, DONE_GAME, SEED);
  const playStart = room.state.endsAt! - manifest.durationSec * 1000;
  const sentAt = async (id: string, q: number, ms: number, move: unknown) => {
    vi.spyOn(Date, "now").mockReturnValue(playStart + ms);
    await boardRound.onMessage(room.ctx, DONE_GAME, as(id), answer(q, move));
  };
  const sent: ServerMsg[] = [];
  room.ctx.broadcast = (msg) => sent.push(msg);
  return { ...room, scheduled, playStart, sentAt, sent };
}

describe("모두 끝나면 allDoneEndSec 뒤 종료 (M5-69)", () => {
  it("마지막 사람이 끝난 순간부터 5초 뒤로 마감을 당기고 알린다. 원래 종료 시각과 수의 기준 시각은 그대로", async () => {
    const { state, scheduled, playStart, sentAt, sent } = await doneRoom(["g_alice", "g_bob"]);
    const original = state.endsAt!;
    await sentAt("g_alice", 0, 5_000, { cards: [1], submit: true });
    expect(state.endsAt).toBe(original); // 한 명만 끝남
    expect(scheduled).toEqual([]);
    await sentAt("g_bob", 0, 8_000, { cards: [2], submit: true });
    expect(state.endsAt).toBe(playStart + 13_000);
    expect(scheduled).toEqual([
      { at: playStart + 13_000, event: { kind: "phaseEnd", data: { phase: "playing", round: 1 } } },
    ]);
    expect(sent).toContainEqual({
      t: "state",
      patch: { phase: "playing", endsAt: playStart + 13_000 },
    });
    expect(state.match!.playEndsAt).toBe(original);
    // 수의 시각은 원래 플레이 시작 기준이다 (당긴 마감에서 거꾸로 재지 않는다)
    expect(state.board!.plays["g_bob"]).toEqual({ picked: [2], submittedAt: 8_000 });
  });

  it("5초 뒤가 제한시간보다 늦으면 제한시간에 끝난다 (마감을 늦추지 않는다)", async () => {
    const { state, scheduled, sentAt } = await doneRoom(["g_alice"]);
    const original = state.endsAt!;
    await sentAt("g_alice", 0, 17_000, { cards: [1], submit: true });
    expect(state.endsAt).toBe(original);
    expect(scheduled).toEqual([]);
  });

  it("혼자면 내가 끝난 순간이 모두 끝난 순간이다", async () => {
    const { state, playStart, sentAt } = await doneRoom(["g_alice"]);
    await sentAt("g_alice", 0, 4_000, { cards: [1], submit: true });
    expect(state.endsAt).toBe(playStart + 9_000);
  });

  it("수를 두지 않은 참가자(나간 사람 포함)가 있으면 당기지 않는다", async () => {
    const { state, scheduled, sentAt } = await doneRoom(["g_alice", "g_bob", "g_carol"]);
    const original = state.endsAt!;
    await sentAt("g_alice", 0, 5_000, { cards: [1], submit: true });
    await sentAt("g_bob", 0, 6_000, { cards: [1], submit: true });
    expect(state.endsAt).toBe(original);
    expect(scheduled).toEqual([]);
  });

  it("이미 당긴 뒤 다시 모두 끝남이 와도 마감을 늦추지 않는다", async () => {
    const { state, playStart, sentAt } = await doneRoom(["g_alice"]);
    await sentAt("g_alice", 0, 4_000, { cards: [1], submit: true });
    // 제출 뒤의 수는 게임이 받지 않지만 done은 여전히 참이다
    await sentAt("g_alice", 1, 6_000, { cards: [2] });
    expect(state.endsAt).toBe(playStart + 9_000);
  });

  it("allDoneEndSec가 없는 게임(done이 있어도)은 지금처럼 제한시간까지 간다", async () => {
    const room = fakeRoom(["g_alice"]);
    const scheduled: unknown[] = [];
    room.ctx.schedule = async (when, event) => {
      scheduled.push({ when, event });
    };
    const noAfter = { manifest, rules: doneRules } as unknown as GameModule;
    await boardRound.start(room.ctx, noAfter, SEED);
    const original = room.state.endsAt!;
    at(room.state, 4_000);
    await boardRound.onMessage(
      room.ctx,
      noAfter,
      as("g_alice"),
      answer(0, { cards: [1], submit: true }),
    );
    expect(room.state.endsAt).toBe(original);
    expect(scheduled).toEqual([]);
  });

  it("done이 던지면 끝나지 않은 것으로 본다", async () => {
    const room = fakeRoom(["g_alice"]);
    const throwing = {
      manifest: DONE_GAME.manifest,
      rules: {
        ...doneRules,
        done: () => {
          throw new Error("boom");
        },
      },
    } as unknown as GameModule;
    await boardRound.start(room.ctx, throwing, SEED);
    const original = room.state.endsAt!;
    at(room.state, 4_000);
    await boardRound.onMessage(
      room.ctx,
      throwing,
      as("g_alice"),
      answer(0, { cards: [1], submit: true }),
    );
    expect(room.state.endsAt).toBe(original);
  });

  it("당긴 마감과 원래 종료 시각은 Storage 왕복(RoomStateSchema)에도 남는다 (배포로 DO가 다시 시작)", async () => {
    const { state, playStart, sentAt } = await doneRoom(["g_alice"]);
    const original = state.endsAt!;
    await sentAt("g_alice", 0, 4_000, { cards: [1], submit: true });
    const back = RoomStateSchema.parse(JSON.parse(JSON.stringify(state)));
    expect(back.endsAt).toBe(playStart + 9_000);
    expect(back.match!.playEndsAt).toBe(original);
  });

  it("당긴 마감이 지난 뒤의 수는 받지 않고, 순위는 평소처럼 낸다", async () => {
    const { ctx, state, playStart, sentAt } = await doneRoom(["g_alice"]);
    await sentAt("g_alice", 0, 4_000, { cards: [1], submit: true });
    expect(state.endsAt).toBe(playStart + 9_000);
    await sentAt("g_alice", 1, 9_500, { cards: [2] });
    expect(state.board!.moves["g_alice"]).toBe(1);
    expect(boardRound.end(ctx, DONE_GAME)).toEqual([
      { playerId: "g_alice", rank: 1, value: answersOf().includes(1) ? 1 : 0 },
    ]);
  });
});

// ── M5-85: 공유 판 ─────────────────────────────────────────────────
// 칸 주인 판(땅따먹기 같은 더미). 판 크기 = 경기 시작 인원 + 2, 수 = 칸 번호, 누르면 그 사람 자리 번호로 덮어쓴다.
// settle은 끝난 공유 판에서 칸 수를 센다

type Cells = number[];
const sharedRules: BoardRules<object, { size: number }, null, Cells> = {
  config: () => ({}),
  board: (_rng, _cfg, players) => ({ size: players + 2 }),
  start: () => null,
  move: (_b, play) => play,
  result: () => ({ value: 0 }),
  shared: (b) => Array.from({ length: b.size }, () => -1),
  share(b, cells, who, m) {
    const cell = (m as { cell?: unknown } | null)?.cell;
    if (typeof cell !== "number" || !Number.isInteger(cell) || cell < 0 || cell >= b.size) {
      return cells;
    }
    const next = [...cells];
    next[cell] = who.index;
    return next;
  },
  settle(_b, plays, _cfg, _endMs, cells) {
    return Object.fromEntries(
      Object.keys(plays).map((id, i) => [
        id,
        { value: (cells ?? []).filter((o) => o === i).length },
      ]),
    );
  },
};
const sharedManifest: GameManifest = {
  ...manifest,
  id: "dummy-shared",
  scoring: { metric: "points", order: "desc", tieBreak: "shared" },
  lateMs: 300,
};
const SHARED = { manifest: sharedManifest, rules: sharedRules } as unknown as GameModule;
const tap = (q: number, cell: unknown) => answer(q, { cell });

async function sharedStarted(players: string[], playerCount?: number) {
  const room = fakeRoom(players);
  if (playerCount !== undefined) room.state.match!.playerCount = playerCount;
  await boardRound.start(room.ctx, SHARED, SEED);
  return room;
}
const boards = (sent: ServerMsg[]) =>
  sent.filter((m): m is Extract<ServerMsg, { t: "board" }> => m.t === "board");

describe("공유 판 (M5-85)", () => {
  it("판은 경기 시작 인원으로 만들고, 처음 공유 판은 보내지 않는다 (브라우저도 시드·인원으로 만든다)", async () => {
    const { state, ctx } = await sharedStarted(["g_a", "g_b"], 5);
    expect(state.board!.shared).toEqual([-1, -1, -1, -1, -1, -1, -1]);
    const sent: ServerMsg[] = [];
    ctx.broadcast = (m) => sent.push(m);
    vi.advanceTimersByTime(1_000);
    expect(boards(sent)).toEqual([]);
  });

  it("playerCount가 없던 저장분은 지금 인원으로 판을 만든다", async () => {
    const { state } = await sharedStarted(["g_a", "g_b", "g_c"]);
    expect(state.board!.shared).toHaveLength(5);
  });

  it("받은 순서대로 반영하고, 바뀐 판은 모아서 50ms 뒤 한 번만 보낸다 (ack = 사람마다 받은 수)", async () => {
    const { state, ctx } = await sharedStarted(["g_a", "g_b"], 2);
    state.phase = "playing";
    const sent: ServerMsg[] = [];
    ctx.broadcast = (m) => sent.push(m);
    at(state, 1_000);
    boardRound.onMessage(ctx, SHARED, as("g_a"), tap(0, 1));
    boardRound.onMessage(ctx, SHARED, as("g_b"), tap(0, 1)); // 같은 칸: 늦게 받은 g_b가 주인
    boardRound.onMessage(ctx, SHARED, as("g_a"), tap(1, 2));
    vi.advanceTimersByTime(49);
    expect(boards(sent)).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(boards(sent)).toEqual([
      { t: "board", round: 1, s: [-1, 1, 0, -1], ack: { g_a: 2, g_b: 1 } },
    ]);
    vi.advanceTimersByTime(1_000);
    expect(boards(sent)).toHaveLength(1);
  });

  it("판이 그대로인 수(이상한 칸)도 ack가 늘었으니 보낸다", async () => {
    const { state, ctx } = await sharedStarted(["g_a"], 1);
    state.phase = "playing";
    const sent: ServerMsg[] = [];
    ctx.broadcast = (m) => sent.push(m);
    at(state, 1_000);
    boardRound.onMessage(ctx, SHARED, as("g_a"), tap(0, 99));
    boardRound.onMessage(ctx, SHARED, as("g_a"), tap(1, "x"));
    vi.advanceTimersByTime(50);
    expect(boards(sent)).toEqual([{ t: "board", round: 1, s: [-1, -1, -1], ack: { g_a: 2 } }]);
  });

  it("마감 뒤 lateMs 안에 도착한 수는 받고, 그 뒤는 받지 않는다 (Q122)", async () => {
    const { state, ctx } = await sharedStarted(["g_a"], 1);
    const end = sharedManifest.durationSec * 1000;
    at(state, end + 299);
    boardRound.onMessage(ctx, SHARED, as("g_a"), tap(0, 0));
    at(state, end + 300);
    boardRound.onMessage(ctx, SHARED, as("g_a"), tap(1, 1));
    expect(state.board!.shared).toEqual([0, -1, -1]);
    expect(state.board!.moves).toEqual({ g_a: 1 });
  });

  it("lateMs가 없는 게임은 마감 그 순간부터 받지 않는다 (지금 판형 그대로)", async () => {
    const { state, ctx } = await started(["g_alice"]);
    at(state, manifest.durationSec * 1000);
    boardRound.onMessage(ctx, GAME, as("g_alice"), answer(0, { cards: [1] }));
    expect(state.board!.moves).toEqual({});
  });

  it("채점은 끝난 공유 판으로 하고, 기다리던 전송이 있으면 결과 전에 마지막 판을 보낸다", async () => {
    const { state, ctx } = await sharedStarted(["g_a", "g_b"], 2);
    state.phase = "playing";
    const sent: ServerMsg[] = [];
    ctx.broadcast = (m) => sent.push(m);
    at(state, 1_000);
    boardRound.onMessage(ctx, SHARED, as("g_a"), tap(0, 0));
    boardRound.onMessage(ctx, SHARED, as("g_a"), tap(1, 1));
    boardRound.onMessage(ctx, SHARED, as("g_b"), tap(0, 2));
    const ranking = boardRound.end(ctx, SHARED);
    expect(boards(sent)).toEqual([
      { t: "board", round: 1, s: [0, 0, 1, -1], ack: { g_a: 2, g_b: 1 } },
    ]);
    expect(ranking.map((r) => [r.playerId, r.rank, r.value])).toEqual([
      ["g_a", 1, 2],
      ["g_b", 2, 1],
    ]);
    vi.advanceTimersByTime(1_000);
    expect(boards(sent)).toHaveLength(1);
  });

  it("재접속하면 지금 공유 판을 그 사람에게만 바로 보낸다 (playing일 때만)", async () => {
    const { state, ctx } = await sharedStarted(["g_a", "g_b"], 2);
    state.phase = "playing";
    at(state, 1_000);
    boardRound.onMessage(ctx, SHARED, as("g_a"), tap(0, 3));
    const sent: [string, ServerMsg][] = [];
    ctx.send = (to, m) => sent.push([to, m]);
    boardRound.resend!(ctx, SHARED, as("g_b"));
    expect(sent).toEqual([["g_b", { t: "board", round: 1, s: [-1, -1, -1, 0], ack: { g_a: 1 } }]]);
    state.phase = "roundResult";
    boardRound.resend!(ctx, SHARED, as("g_b"));
    expect(sent).toHaveLength(1);
  });

  it("공유 판이 없는 게임은 board 메시지를 보내지 않고 재접속에도 보내지 않는다", async () => {
    const { state, ctx } = await started(["g_alice"]);
    state.phase = "playing";
    const sent: ServerMsg[] = [];
    ctx.broadcast = (m) => sent.push(m);
    ctx.send = (_to, m) => sent.push(m);
    at(state, 5_000);
    boardRound.onMessage(ctx, GAME, as("g_alice"), answer(0, { cards: [1] }));
    vi.advanceTimersByTime(1_000);
    boardRound.resend!(ctx, GAME, as("g_alice"));
    expect(boards(sent)).toEqual([]);
    expect(state.board).not.toHaveProperty("shared");
  });

  it("Storage에서 다시 읽어도(RoomStateSchema) 공유 판이 남는다 (배포로 DO가 다시 시작)", async () => {
    const first = await sharedStarted(["g_a"], 1);
    at(first.state, 1_000);
    boardRound.onMessage(first.ctx, SHARED, as("g_a"), tap(0, 2));
    const again = fakeRoom(["g_a"]);
    Object.assign(again.state, RoomStateSchema.parse(JSON.parse(JSON.stringify(first.state))));
    expect(again.state.board!.shared).toEqual([-1, -1, 0]);
    boardRound.onMessage(again.ctx, SHARED, as("g_a"), tap(1, 0));
    expect(again.state.board!.shared).toEqual([0, -1, 0]);
    expect(boardRound.end(again.ctx, SHARED)[0]!.value).toBe(2);
  });
});

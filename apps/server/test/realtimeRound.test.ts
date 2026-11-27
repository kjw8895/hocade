// M4-1: B형 라운드 — playing에서만 틱이 돌고(INFRA §5), 최신 입력으로 step, 틱마다 스냅샷,
// isOver면 제한시간 전에 마감을 당긴다 (SPEC Q53: 라운드 상태는 메모리에만)
import {
  MAX_LATE_TICKS,
  type GameManifest,
  type GameModule,
  type RankEntry,
  type RealtimeRules,
  type ServerMsg,
} from "@hocade/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RoomContext, RoomEvent, RoomState } from "../room/context";
import { initialState } from "../room/lobby";
import { DEFAULT_TICK_RATE, peekRound, realtimeRound } from "../room/realtimeRound";

// ── 더미 B형 게임: 1차원 말. move.x만큼 움직이고, action1을 누른 횟수를 센다 ──

interface DummyState {
  t: number;
  pos: Record<string, number>;
  pokes: Record<string, number>;
  out: Record<string, number | null>;
}
type DummyInput = { move?: { x: number }; action1?: boolean };

/** |pos| > 10이면 탈락 */
const LIMIT = 10;

const rules: RealtimeRules<{ speed: number }, DummyState, DummyInput> = {
  config: (d) => ({ speed: d === "fast" ? 2 : 1 }),
  init: (players) => ({
    t: 0,
    pos: Object.fromEntries(players.map((p) => [p.id, p.index])),
    pokes: Object.fromEntries(players.map((p) => [p.id, 0])),
    out: Object.fromEntries(players.map((p) => [p.id, null])),
  }),
  step: (state, inputs, dtMs) => {
    const next: DummyState = {
      t: state.t + dtMs,
      pos: { ...state.pos },
      pokes: { ...state.pokes },
      out: { ...state.out },
    };
    for (const [id, input] of Object.entries(inputs)) {
      if (next.out[id] !== null) continue;
      next.pos[id] = (next.pos[id] ?? 0) + (input?.move?.x ?? 0);
      if (input?.action1 === true) next.pokes[id] = (next.pokes[id] ?? 0) + 1;
      if (Math.abs(next.pos[id]!) > LIMIT) next.out[id] = next.t;
    }
    return next;
  },
  // 제한시간이나 생존자 1명 이하. 혼자 하면 내가 떨어질 때까지 (poke-out과 같은 규칙)
  isOver: (state, elapsedMs) => {
    if (elapsedMs >= manifest.durationSec * 1000) return true;
    const ids = Object.keys(state.out);
    const left = ids.filter((id) => state.out[id] === null).length;
    return ids.length === 1 ? left === 0 : left <= 1;
  },
  ranking: (state) => {
    const ids = Object.keys(state.pos);
    const key = (id: string) => state.out[id] ?? Infinity;
    return ids.map((id): RankEntry => ({
      playerId: id,
      value: state.out[id] ?? state.t,
      rank: 1 + ids.filter((o) => key(o) > key(id)).length,
    }));
  },
  encode: (state) => ({ ...state }),
  decode: (data) => data as DummyState,
  // 늦게 온 입력 보정: 지난 dtMs 동안 before로 간 만큼 빼고 after로 간 만큼 더한다 (틱당 move.x칸)
  compensate: (state, me, before, after, dtMs) => ({
    ...state,
    pos: {
      ...state.pos,
      [me]:
        (state.pos[me] ?? 0) +
        ((after?.move?.x ?? 0) - (before?.move?.x ?? 0)) * (dtMs / (1000 / DEFAULT_TICK_RATE)),
    },
  }),
};

const manifest: GameManifest = {
  id: "dummy-push",
  version: 1,
  kind: "realtime",
  players: { min: 1, max: 12 },
  difficulties: ["normal", "fast"],
  defaultDifficulty: "normal",
  durationSec: 60,
  scoring: { metric: "survival", order: "desc", tieBreak: "shared" },
  input: { actions: ["move", "action1"] },
  platforms: { keyboard: true, touch: true },
  tickRate: DEFAULT_TICK_RATE,
  tags: [],
  status: "hidden",
};
const GAME = { manifest, rules } as unknown as GameModule;
const SEED = 20261126;
const TICK_MS = 1000 / DEFAULT_TICK_RATE;

// ── 가짜 RoomContext (parallelRound.test.ts와 같은 모양) ──

function fakeRoom(players: string[], difficulty = "normal") {
  const state: RoomState = {
    ...initialState(),
    code: "K7QM",
    phase: "playing",
    hostId: players[0]!,
    players: players.map((id, index) => ({ id, nickname: id, index, connected: true })),
    endsAt: Date.now() + manifest.durationSec * 1000,
    match: { round: 1, gameId: manifest.id, seed: SEED, played: [manifest.id], results: [] },
  };
  state.settings.difficulty = difficulty;
  const sent: ServerMsg[] = [];
  const scheduled: { at: number; event: RoomEvent }[] = [];
  const ctx: RoomContext = {
    state,
    send: (_to, msg) => sent.push(msg),
    broadcast: (msg) => sent.push(msg),
    reject: () => {},
    waiting: () => [],
    activateCode: async () => {},
    closeRoom: async () => {},
    schedule: async (at, event) => {
      scheduled.push({ at, event });
    },
    cancel: async () => {},
    save: vi.fn(async () => {}),
  };
  return { ctx, state, sent, scheduled };
}

const as = (playerId: string) => ({ playerId, kind: "guest" as const, nickname: playerId });
const input = (seq: number, i: DummyInput, tick?: number) => ({
  t: "input" as const,
  seq,
  i,
  ...(tick === undefined ? {} : { tick }),
});
const snaps = (sent: ServerMsg[]) =>
  sent.filter((m): m is Extract<ServerMsg, { t: "snap" }> => m.t === "snap");
const lastState = (sent: ServerMsg[]) => snaps(sent).at(-1)!.s as DummyState;

function started(players: string[], difficulty?: string) {
  const room = fakeRoom(players, difficulty);
  realtimeRound.start(room.ctx, GAME, SEED);
  return room;
}

/** 틱 n번 (타이머 콜백 안의 await까지 비운다) */
async function ticks(n: number) {
  for (let i = 0; i < n; i++) {
    await vi.advanceTimersByTimeAsync(TICK_MS);
  }
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  realtimeRound.end(fakeRoom([]).ctx, GAME); // 남은 타이머 정리 (ctx가 달라 영향 없음)
  vi.useRealTimers();
});

describe("틱 타이머", () => {
  it("로비에서는 타이머가 돌지 않는다 (start를 부르지 않으므로 스냅샷이 없다)", async () => {
    const { ctx, sent } = fakeRoom(["g_alice", "g_bob"]);
    ctx.state.phase = "lobby";
    await ticks(20);
    expect(snaps(sent)).toHaveLength(0);
    expect(peekRound(ctx)).toBeUndefined();
  });

  it("playing이 아니게 되면 다음 틱에 스스로 멈춘다", async () => {
    const { state, sent } = started(["g_alice", "g_bob"]);
    await ticks(3);
    expect(snaps(sent)).toHaveLength(4); // 시작 스냅샷 + 3틱
    state.phase = "roundResult";
    await ticks(10);
    expect(snaps(sent)).toHaveLength(4);
  });

  it("다음 라운드가 시작되면 지난 라운드의 틱은 멈춘다", async () => {
    const { state, sent } = started(["g_alice", "g_bob"]);
    await ticks(2);
    const before = snaps(sent).length;
    state.match!.round = 2;
    await ticks(10);
    expect(snaps(sent)).toHaveLength(before);
  });

  it("시작하면 tick 0 스냅샷을 바로 보내고 틱마다 번호가 1씩 는다", async () => {
    const { sent } = started(["g_alice"]);
    expect(snaps(sent).map((s) => s.tick)).toEqual([0]);
    await ticks(3);
    expect(snaps(sent).map((s) => s.tick)).toEqual([0, 1, 2, 3]);
  });
});

describe("입력", () => {
  it("최신 입력으로 step을 돌린다", async () => {
    const { ctx, sent } = started(["g_alice", "g_bob"]);
    realtimeRound.onMessage(ctx, GAME, as("g_alice"), input(1, { move: { x: 1 } }));
    await ticks(2);
    // 앨리스(index 0)는 2틱 동안 2칸, 밥(index 1)은 입력이 없어 제자리
    expect(lastState(sent).pos).toEqual({ g_alice: 2, g_bob: 1 });
  });

  it("틱 사이에 눌렸다 떼어진 버튼도 다음 틱에 한 번 눌린 것으로 본다", async () => {
    const { ctx, sent } = started(["g_alice"]);
    realtimeRound.onMessage(ctx, GAME, as("g_alice"), input(1, { action1: true }));
    realtimeRound.onMessage(ctx, GAME, as("g_alice"), input(2, { action1: false }));
    await ticks(1);
    expect(lastState(sent).pokes["g_alice"]).toBe(1);
    // 다음 틱에는 떼어진 상태 그대로라 늘지 않는다
    await ticks(1);
    expect(lastState(sent).pokes["g_alice"]).toBe(1);
  });

  it("뒤처져 도착한 seq는 무시한다", async () => {
    const { ctx, sent } = started(["g_alice"]);
    realtimeRound.onMessage(ctx, GAME, as("g_alice"), input(5, { move: { x: 1 } }));
    realtimeRound.onMessage(ctx, GAME, as("g_alice"), input(4, { move: { x: -1 } }));
    await ticks(1);
    expect(lastState(sent).pos["g_alice"]).toBe(1);
  });

  it("참가자가 아닌 사람의 입력은 무시한다", async () => {
    const { ctx, sent } = started(["g_alice"]);
    realtimeRound.onMessage(ctx, GAME, as("g_eve"), input(1, { move: { x: 1 } }));
    await ticks(1);
    expect(lastState(sent).pos).toEqual({ g_alice: 0 });
  });

  it("answer 메시지는 B형 라운드가 받지 않는다", async () => {
    const { ctx, sent } = started(["g_alice"]);
    realtimeRound.onMessage(ctx, GAME, as("g_alice"), { t: "answer", round: 1, q: 0, a: 1 });
    await ticks(1);
    expect(lastState(sent).pos["g_alice"]).toBe(0);
  });
});

describe("늦게 도착한 입력 보정 (ADR-22)", () => {
  it("정해 둔 첫 틱부터 적용한 것처럼 이동을 되감는다: 방향을 바꿔도 이전 방향으로 더 가 있지 않다", async () => {
    const { ctx, sent } = started(["g_alice"]);
    realtimeRound.onMessage(ctx, GAME, as("g_alice"), input(1, { move: { x: 1 } }));
    await ticks(4); // 0 → 4
    // 3번 틱부터 왼쪽으로 바꿨는데 4번 틱이 지난 뒤에 도착 (3·4번 틱은 오른쪽으로 갔다)
    realtimeRound.onMessage(ctx, GAME, as("g_alice"), input(2, { move: { x: -1 } }, 3));
    await ticks(1);
    // 1·2번 틱 +2, 3·4·5번 틱 -3 → -1 (3번 틱부터 바로 바꾼 것과 같다)
    expect(lastState(sent).pos["g_alice"]).toBe(-1);
  });

  it("되감기는 최대 MAX_LATE_TICKS까지 (너무 늦은 입력은 넘친 만큼 이전 입력으로 간 채 남는다)", async () => {
    const { ctx, sent } = started(["g_alice"]);
    realtimeRound.onMessage(ctx, GAME, as("g_alice"), input(1, { move: { x: 1 } }));
    await ticks(10);
    realtimeRound.onMessage(ctx, GAME, as("g_alice"), input(2, { move: { x: 0 } }, 1));
    await ticks(1);
    // 10칸 간 뒤 3틱만 되감는다 → 7
    expect(MAX_LATE_TICKS).toBe(3);
    expect(lastState(sent).pos["g_alice"]).toBe(10 - MAX_LATE_TICKS);
  });

  it("직전 입력이 시작된 틱보다 앞으로는 되감지 않는다", async () => {
    const { ctx, sent } = started(["g_alice"]);
    await ticks(4);
    realtimeRound.onMessage(ctx, GAME, as("g_alice"), input(1, { move: { x: 1 } }, 4)); // 4번 틱부터 → +1
    realtimeRound.onMessage(ctx, GAME, as("g_alice"), input(2, { move: { x: -1 } }, 3)); // 3이라 해도 4부터
    await ticks(1);
    // 4번 틱은 결국 -1(나중 입력이 덮음), 5번 틱 -1 → 0(index) - 2. 3번 틱까지 되감았다면 -3이 됐을 것이다
    expect(lastState(sent).pos["g_alice"]).toBe(-2);
  });

  it("아직 오지 않은 틱이 적혀 오면 그 틱까지 기다렸다 쓰고, ack도 그때 올라간다", async () => {
    const { ctx, sent } = started(["g_alice"]);
    await ticks(2);
    // 지금 다음 틱은 3인데 4번 틱부터라고 한다 (브라우저 시계 추정이 조금 앞섰다)
    realtimeRound.onMessage(ctx, GAME, as("g_alice"), input(1, { move: { x: 1 } }, 4));
    await ticks(1); // 3번 틱: 아직 안 씀
    expect(lastState(sent).pos["g_alice"]).toBe(0);
    expect(snaps(sent).at(-1)!.ack).not.toHaveProperty("g_alice");
    await ticks(1); // 4번 틱부터
    expect(lastState(sent).pos["g_alice"]).toBe(1);
    expect(snaps(sent).at(-1)).toMatchObject({ ack: { g_alice: 1 } });
  });

  it("미루기도 최대 MAX_LATE_TICKS까지 (시계가 크게 어긋난 입력이 오래 묶이지 않게)", async () => {
    const { ctx, sent } = started(["g_alice"]);
    realtimeRound.onMessage(ctx, GAME, as("g_alice"), input(1, { move: { x: 1 } }, 100));
    await ticks(1 + MAX_LATE_TICKS); // 1+3번 틱부터 쓴다 → 4번 틱 끝에 1칸
    expect(lastState(sent).pos["g_alice"]).toBe(1);
  });

  it("tick이 없는 입력(스냅샷을 받기 전)은 다음 틱부터 쓴다", async () => {
    const { ctx, sent } = started(["g_alice"]);
    await ticks(3);
    realtimeRound.onMessage(ctx, GAME, as("g_alice"), input(1, { move: { x: 1 } }));
    await ticks(1);
    expect(lastState(sent).pos["g_alice"]).toBe(1);
  });

  it("스냅샷에 참가자별로 반영한 마지막 입력 seq(ack)를 싣는다", async () => {
    const { ctx, sent } = started(["g_alice", "g_bob"]);
    realtimeRound.onMessage(ctx, GAME, as("g_alice"), input(7, { move: { x: 1 } }));
    await ticks(1);
    expect(snaps(sent).at(-1)).toMatchObject({ ack: { g_alice: 7 } });
    expect(snaps(sent).at(-1)!.ack).not.toHaveProperty("g_bob");
  });
});

describe("라운드 종료", () => {
  it("isOver가 되면 틱을 멈추고 마감을 지금으로 당긴다", async () => {
    const { ctx, sent, scheduled } = started(["g_alice", "g_bob"]);
    // 앨리스를 무대 밖으로: 11칸 이동하면 탈락 → 생존자 1명 → isOver
    realtimeRound.onMessage(ctx, GAME, as("g_alice"), input(1, { move: { x: 2 } }));
    await ticks(6);
    expect(scheduled).toHaveLength(1);
    expect(scheduled[0]!.event).toEqual({
      kind: "phaseEnd",
      data: { phase: "playing", round: 1 },
    });
    expect(scheduled[0]!.at).toBeLessThanOrEqual(Date.now());
    const after = snaps(sent).length;
    await ticks(10);
    expect(snaps(sent)).toHaveLength(after);
  });

  it("끝난 순간의 순위를 end()가 돌려준다 (먼저 떨어진 사람이 아래)", async () => {
    const { ctx } = started(["g_alice", "g_bob"]);
    realtimeRound.onMessage(ctx, GAME, as("g_alice"), input(1, { move: { x: 2 } }));
    await ticks(6);
    const ranking = realtimeRound.end(ctx, GAME);
    expect(ranking.map((r) => [r.playerId, r.rank])).toEqual([
      ["g_alice", 2],
      ["g_bob", 1],
    ]);
  });

  it("제한시간까지 가면 살아남은 사람이 공동 1위", async () => {
    const { ctx, state } = started(["g_alice", "g_bob"]);
    state.phase = "playing";
    await ticks(manifest.durationSec * DEFAULT_TICK_RATE);
    const ranking = realtimeRound.end(ctx, GAME);
    expect(ranking.every((r) => r.rank === 1)).toBe(true);
  });

  it("DO가 다시 시작해 라운드 상태를 잃으면 빈 순위를 돌려준다 (SPEC Q53)", () => {
    const { ctx } = fakeRoom(["g_alice", "g_bob"]);
    expect(realtimeRound.end(ctx, GAME)).toEqual([]);
  });

  it("end() 뒤에는 라운드 상태가 남지 않는다", async () => {
    const { ctx } = started(["g_alice"]);
    await ticks(1);
    expect(peekRound(ctx)).toBeDefined();
    realtimeRound.end(ctx, GAME);
    expect(peekRound(ctx)).toBeUndefined();
  });
});

describe("인원 경계", () => {
  it("1명이어도 라운드가 돈다", async () => {
    const { ctx, sent } = started(["g_alice"]);
    realtimeRound.onMessage(ctx, GAME, as("g_alice"), input(1, { move: { x: 1 } }));
    await ticks(2);
    expect(lastState(sent).pos).toEqual({ g_alice: 2 });
  });

  it("12명이면 12명 모두 참가자가 된다", async () => {
    const players = Array.from({ length: 12 }, (_, i) => `g_p${i}`);
    const { sent } = started(players);
    expect(Object.keys(lastState(sent).pos)).toHaveLength(12);
  });

  it("라운드 중 자리가 빠져도 플레이 시작 때의 참가자로 순위를 낸다 (SPEC Q19)", async () => {
    const { ctx, state } = started(["g_alice", "g_bob", "g_carol"]);
    await ticks(2);
    state.players = state.players.filter((p) => p.id !== "g_carol"); // 유예 만료
    await ticks(2);
    const ranking = realtimeRound.end(ctx, GAME);
    expect(ranking.map((r) => r.playerId).sort()).toEqual(["g_alice", "g_bob", "g_carol"]);
  });
});

describe("난이도", () => {
  it("게임에 없는 난이도는 기본 난이도로 config를 만든다", async () => {
    const { ctx, sent } = started(["g_alice"], "easy");
    realtimeRound.onMessage(ctx, GAME, as("g_alice"), input(1, { move: { x: 1 } }));
    await ticks(1);
    expect(lastState(sent).pos["g_alice"]).toBe(1);
    expect(peekRound(ctx)).toBeDefined();
  });
});

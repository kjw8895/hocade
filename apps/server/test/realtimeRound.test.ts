// M4-1: 한 무대형 라운드 — playing에서만 틱이 돌고(INFRA §5), 최신 입력으로 step, 틱마다 스냅샷,
// isOver면 제한시간 전에 마감을 당긴다 (SPEC Q53: 라운드 상태는 메모리에만)
import {
  JITTER_TARGET,
  MAX_QUEUE,
  MAX_REWIND_TICKS,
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
import { NOOP_MATCH_LOG } from "../matchLog";

// ── 더미 한 무대형 게임: 1차원 말. move.x만큼 움직이고, action1을 누른 횟수를 센다 ──

interface DummyState {
  t: number;
  pos: Record<string, number>;
  presses: Record<string, number>;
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
    presses: Object.fromEntries(players.map((p) => [p.id, 0])),
    out: Object.fromEntries(players.map((p) => [p.id, null])),
  }),
  step: (state, inputs, dtMs) => {
    const next: DummyState = {
      t: state.t + dtMs,
      pos: { ...state.pos },
      presses: { ...state.presses },
      out: { ...state.out },
    };
    for (const [id, input] of Object.entries(inputs)) {
      if (next.out[id] !== null) continue;
      next.pos[id] = (next.pos[id] ?? 0) + (input?.move?.x ?? 0);
      if (input?.action1 === true) next.presses[id] = (next.presses[id] ?? 0) + 1;
      if (Math.abs(next.pos[id]!) > LIMIT) next.out[id] = next.t;
    }
    return next;
  },
  // 제한시간이나 생존자 1명 이하. 혼자 하면 내가 떨어질 때까지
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
  stage: "light",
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
  const scheduled: { at: number; event: RoomEvent }[] = [];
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
    schedule: async (at, event) => {
      scheduled.push({ at, event });
    },
    cancel: async () => {},
    save: vi.fn(async () => {}),
  };
  return { ctx, state, sent, scheduled };
}

const as = (playerId: string) => ({ playerId, kind: "guest" as const, nickname: playerId });
/** 틱마다 하나씩, 연속된 입력 묶음 (ADR-23) */
const input = (seq: number, ...ticks: DummyInput[]) => ({ t: "input" as const, seq, i: ticks });
/** 같은 입력을 n틱 동안 */
const hold = (seq: number, i: DummyInput, n: number) =>
  input(seq, ...Array.from({ length: n }, () => i));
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

describe("입력 줄 (ADR-23)", () => {
  it("틱마다 줄에서 하나씩, 받은 순서대로 쓴다", async () => {
    const { ctx, sent } = started(["g_alice", "g_bob"]);
    realtimeRound.onMessage(
      ctx,
      GAME,
      as("g_alice"),
      input(1, { move: { x: 1 } }, { move: { x: 1 } }, { move: { x: -1 } }),
    );
    await ticks(2);
    // 앨리스(index 0)는 2틱 동안 +2, 밥(index 1)은 입력이 없어 제자리
    expect(lastState(sent).pos).toEqual({ g_alice: 2, g_bob: 1 });
    await ticks(1);
    expect(lastState(sent).pos["g_alice"]).toBe(1);
  });

  it("스냅샷 ack는 사람마다 쓴 마지막 seq다 (받은 것이 아니라)", async () => {
    const { ctx, sent } = started(["g_alice", "g_bob"]);
    realtimeRound.onMessage(ctx, GAME, as("g_alice"), hold(10, { move: { x: 1 } }, 4));
    await ticks(1);
    expect(snaps(sent).at(-1)!.ack).toEqual({ g_alice: 10 });
    await ticks(2);
    expect(snaps(sent).at(-1)!.ack).toEqual({ g_alice: 12 });
  });

  it("스냅샷에 상대 입력(in)을 싣지 않는다 — 브라우저는 상대를 받은 상태 그대로 그린다 (ADR-26)", async () => {
    const { ctx, sent } = started(["g_alice", "g_bob"]);
    realtimeRound.onMessage(ctx, GAME, as("g_alice"), hold(1, { move: { x: 1 } }, 2));
    await ticks(1);
    // lag가 없으면(0) 스냅샷에도 싣지 않는다
    expect(Object.keys(snaps(sent).at(-1)!)).toEqual(["t", "tick", "s", "ack"]);
  });

  it("줄이 마르면 그 틱은 제자리, JITTER_TARGET(1)개가 오면 바로 다시 쓴다 (Q65)", async () => {
    expect(JITTER_TARGET).toBe(1);
    const { ctx, sent } = started(["g_alice"]);
    realtimeRound.onMessage(ctx, GAME, as("g_alice"), hold(1, { move: { x: 1 } }, 2));
    await ticks(3); // +1 +1, 세 번째 틱은 마름
    expect(lastState(sent).pos["g_alice"]).toBe(2);
    realtimeRound.onMessage(ctx, GAME, as("g_alice"), input(3, { move: { x: 1 } }));
    await ticks(1); // 하나만 와도 바로 쓴다
    expect(lastState(sent).pos["g_alice"]).toBe(3);
    // 흔들려 두 개가 한꺼번에 오면 한 틱에 하나씩: 남은 하나가 다음 흔들림을 흡수한다
    realtimeRound.onMessage(ctx, GAME, as("g_alice"), hold(4, { move: { x: 1 } }, 2));
    await ticks(1);
    expect(lastState(sent).pos["g_alice"]).toBe(4);
    await ticks(1);
    expect(lastState(sent).pos["g_alice"]).toBe(5);
  });

  it("이미 받은 번호(재전송·뒤처짐)는 버린다", async () => {
    const { ctx, sent } = started(["g_alice"]);
    realtimeRound.onMessage(ctx, GAME, as("g_alice"), hold(5, { move: { x: 1 } }, 2)); // 5, 6
    realtimeRound.onMessage(ctx, GAME, as("g_alice"), hold(4, { move: { x: -1 } }, 3)); // 4, 5, 6 → 버림
    realtimeRound.onMessage(
      ctx,
      GAME,
      as("g_alice"),
      input(6, { move: { x: -1 } }, { move: { x: 1 } }),
    ); // 6 버림, 7 받음
    await ticks(3);
    expect(lastState(sent).pos["g_alice"]).toBe(3);
  });

  it("줄은 MAX_QUEUE까지: 넘치면 오래된 것부터 버린다 (빨리 보내도 틱마다 하나만 쓴다)", async () => {
    const { ctx, sent } = started(["g_alice"]);
    realtimeRound.onMessage(
      ctx,
      GAME,
      as("g_alice"),
      input(1, ...Array.from({ length: 4 }, () => ({ move: { x: -1 } }))),
    );
    realtimeRound.onMessage(ctx, GAME, as("g_alice"), hold(5, { move: { x: 1 } }, 4));
    // 8개 중 오래된 2개(-1)가 버려져 -1 두 개, +1 네 개가 남는다
    await ticks(MAX_QUEUE + 2);
    expect(lastState(sent).pos["g_alice"]).toBe(-2 + 4);
  });

  it("버튼도 그 틱 입력 그대로 쓴다 (탭은 브라우저가 그 틱 입력에 담아 보낸다)", async () => {
    const { ctx, sent } = started(["g_alice"]);
    realtimeRound.onMessage(ctx, GAME, as("g_alice"), input(1, { action1: true }, {}));
    await ticks(2);
    expect(lastState(sent).presses["g_alice"]).toBe(1);
  });

  it("참가자가 아닌 사람의 입력은 무시한다", async () => {
    const { ctx, sent } = started(["g_alice"]);
    realtimeRound.onMessage(ctx, GAME, as("g_eve"), hold(1, { move: { x: 1 } }, 2));
    await ticks(2);
    expect(lastState(sent).pos).toEqual({ g_alice: 0 });
  });

  it("answer 메시지는 한 무대형 라운드가 받지 않는다", async () => {
    const { ctx, sent } = started(["g_alice"]);
    realtimeRound.onMessage(ctx, GAME, as("g_alice"), { t: "answer", round: 1, q: 0, a: 1 });
    await ticks(1);
    expect(lastState(sent).pos).toEqual({ g_alice: 0 });
  });
});

describe("되감기 판정 (M4-22, ADR-28)", () => {
  // step이 views로 받은 상태의 시각(t)을 사람마다 남긴다 → 몇 틱 과거를 받았는지 본다
  type SeenState = DummyState & { seen: Record<string, number>; seenPos: Record<string, number> };
  const seenRules: RealtimeRules<{ speed: number }, SeenState, DummyInput> = {
    ...(rules as unknown as RealtimeRules<{ speed: number }, SeenState, DummyInput>),
    init: (players, rng, cfg) => ({ ...rules.init(players, rng, cfg), seen: {}, seenPos: {} }),
    step: (state, inputs, dtMs, rng, views) => ({
      ...rules.step(state, inputs, dtMs, rng),
      seen: Object.fromEntries(Object.entries(views ?? {}).map(([id, v]) => [id, v.t])),
      seenPos: Object.fromEntries(Object.entries(views ?? {}).map(([id, v]) => [id, v.pos[id]!])),
    }),
  };
  const SEEN = { manifest, rules: seenRules } as unknown as GameModule;
  const startSeen = (players: string[]) => {
    const room = fakeRoom(players);
    realtimeRound.start(room.ctx, SEEN, SEED);
    return room;
  };
  /** 다음 틱(지금 틱 + 1)에 쓰이면 lag가 되도록 view를 단다 */
  const withLag = (seq: number, lag: number, n: number, now: number) => ({
    ...hold(seq, { move: { x: 1 } }, n),
    view: now + 1 - lag,
  });
  /** 마지막 스냅샷의 틱과, 그 틱 판정에 쓴 사람별 과거 상태의 틱 */
  const seenTicks = (sent: ServerMsg[]) => {
    const last = snaps(sent).at(-1)!;
    const seen = (last.s as SeenState).seen;
    return {
      tick: last.tick,
      seen: Object.fromEntries(Object.entries(seen).map(([id, t]) => [id, t / TICK_MS])),
    };
  };

  it("입력의 lag만큼 과거 상태를 그 사람 판정에 넘긴다 (틱 n이면 n − lag 상태)", async () => {
    const { ctx, sent } = startSeen(["g_alice", "g_bob"]);
    await ticks(10);
    realtimeRound.onMessage(ctx, SEEN, as("g_alice"), withLag(1, 3, 1, 10));
    await ticks(1);
    expect(seenTicks(sent)).toEqual({ tick: 11, seen: { g_alice: 8 } });
    expect(snaps(sent).at(-1)!.lag).toEqual({ g_alice: 3 });
  });

  it(`lag는 MAX_REWIND_TICKS(${MAX_REWIND_TICKS})까지만 되감는다 (상한 밖은 상한으로, Q67)`, async () => {
    const { ctx, sent } = startSeen(["g_alice"]);
    await ticks(20);
    realtimeRound.onMessage(ctx, SEEN, as("g_alice"), withLag(1, 40, 1, 20));
    await ticks(1);
    expect(seenTicks(sent)).toEqual({ tick: 21, seen: { g_alice: 21 - MAX_REWIND_TICKS } });
    expect(snaps(sent).at(-1)!.lag).toEqual({ g_alice: MAX_REWIND_TICKS });
  });

  it("상한 안쪽 경계(MAX_REWIND_TICKS)도 그대로 되감는다", async () => {
    const { ctx, sent } = startSeen(["g_alice"]);
    await ticks(20);
    realtimeRound.onMessage(ctx, SEEN, as("g_alice"), withLag(1, MAX_REWIND_TICKS, 1, 20));
    await ticks(1);
    expect(seenTicks(sent).seen).toEqual({ g_alice: 21 - MAX_REWIND_TICKS });
  });

  it("입력이 없는 틱에도 마지막으로 쓴 입력의 lag로 되감는다 (찌른 뒤 가만히 있어도)", async () => {
    const { ctx, sent } = startSeen(["g_alice"]);
    await ticks(10);
    realtimeRound.onMessage(ctx, SEEN, as("g_alice"), withLag(1, 4, 1, 10));
    await ticks(3); // 두 틱은 줄이 말랐다
    expect(seenTicks(sent)).toEqual({ tick: 13, seen: { g_alice: 9 } });
  });

  it("lag가 없거나 0인 사람, 입력을 보낸 적 없는 사람(이탈자 포함)은 지금 상태로 판정한다", async () => {
    const { ctx, sent } = startSeen(["g_alice", "g_bob", "g_carol"]);
    await ticks(10);
    realtimeRound.onMessage(ctx, SEEN, as("g_alice"), hold(1, { move: { x: 1 } }, 1));
    realtimeRound.onMessage(ctx, SEEN, as("g_bob"), withLag(1, 0, 1, 10));
    await ticks(1);
    expect(seenTicks(sent).seen).toEqual({});
    expect(snaps(sent).at(-1)!.lag).toBeUndefined();
  });

  it("라운드 시작 직후 lag보다 지난 틱이 적으면 그 틱 상태가 없으니 지금 상태로 판정한다", async () => {
    const { ctx, sent } = startSeen(["g_alice"]);
    realtimeRound.onMessage(ctx, SEEN, as("g_alice"), withLag(1, 5, 1, 0));
    await ticks(1); // 틱 1 − 5 = −4: 없음
    expect(seenTicks(sent).seen).toEqual({});
    await ticks(4); // 틱 5는 입력이 말라도 lag 5 → 틱 0(시작 상태)
    expect(seenTicks(sent)).toEqual({ tick: 5, seen: { g_alice: 0 } });
  });

  it("되감아 받은 과거 상태는 그 틱 스냅샷과 같다 (step이 지난 상태를 바꾸지 않는다)", async () => {
    const { ctx, sent } = startSeen(["g_alice"]);
    await ticks(2);
    // 틱마다 하나씩, 틱 3~10에 쓰일 입력. 화면은 늘 2틱 늦게 보였다: 틱 k에 쓰일 입력의 view = k − 2
    for (let k = 1; k <= 8; k++) {
      realtimeRound.onMessage(ctx, SEEN, as("g_alice"), {
        ...input(k, { move: { x: 1 } }),
        view: k,
      });
      await ticks(1);
    }
    const byTick = new Map(snaps(sent).map((m) => [m.tick, (m.s as SeenState).pos["g_alice"]]));
    // 틱 10의 판정은 틱 8 상태를 봤다: 그 상태의 앨리스 위치가 틱 8 스냅샷과 같다 (틱 3~8에 6칸)
    expect(seenTicks(sent)).toEqual({ tick: 10, seen: { g_alice: 8 } });
    expect((snaps(sent).at(-1)!.s as SeenState).seenPos).toEqual({ g_alice: byTick.get(8) });
    expect(byTick.get(8)).toBe(6);
  });

  it("입력이 예측보다 늦게 쓰여도 되감는 시점은 화면에 보이던 틱 그대로다 (lag가 그만큼 커진다)", async () => {
    const { ctx, sent } = startSeen(["g_alice"]);
    await ticks(10);
    // 틱 11에 쓰일 줄 알고 view 8(lag 3)로 보냈는데, 줄이 밀려 틱 12에 쓰였다
    realtimeRound.onMessage(ctx, SEEN, as("g_alice"), { ...input(1, {}), view: 8 });
    realtimeRound.onMessage(ctx, SEEN, as("g_alice"), { ...input(2, { move: { x: 1 } }), view: 8 });
    await ticks(2);
    expect(seenTicks(sent)).toEqual({ tick: 12, seen: { g_alice: 8 } });
    expect(snaps(sent).at(-1)!.lag).toEqual({ g_alice: 4 });
  });
});

describe("라운드 종료", () => {
  it("isOver가 되면 틱을 멈추고 마감을 지금으로 당긴다", async () => {
    const { ctx, sent, scheduled } = started(["g_alice", "g_bob"]);
    // 앨리스를 무대 밖으로: 11칸 이동하면 탈락 → 생존자 1명 → isOver
    realtimeRound.onMessage(ctx, GAME, as("g_alice"), hold(1, { move: { x: 2 } }, 6));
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
    realtimeRound.onMessage(ctx, GAME, as("g_alice"), hold(1, { move: { x: 2 } }, 6));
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
    realtimeRound.onMessage(ctx, GAME, as("g_alice"), hold(1, { move: { x: 1 } }, 2));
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
    realtimeRound.onMessage(ctx, GAME, as("g_alice"), hold(1, { move: { x: 1 } }, 2));
    await ticks(1);
    expect(lastState(sent).pos["g_alice"]).toBe(1);
    expect(peekRound(ctx)).toBeDefined();
  });
});

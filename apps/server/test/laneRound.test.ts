// M5-30: 사람마다 진행 라운드 (ADR-31) — 입력은 받는 즉시 그 사람 몸에 한 걸음씩, 앞섬·뒤처짐 한도,
// 모두 끝나면 마감을 당긴다, playing에서만 틱이 돈다 (INFRA §5)
import {
  LANE_MAX_AHEAD_TICKS,
  LANE_MAX_BEHIND_TICKS,
  type GameManifest,
  type GameModule,
  type LaneRules,
  type LaneSnapshot,
  type RankEntry,
  type ServerMsg,
} from "@hocade/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RoomContext, RoomEvent, RoomState } from "../room/context";
import { laneRound, peekLane } from "../room/laneRound";
import { initialState } from "../room/lobby";

// ── 더미 게임: 1차원 오르기. 매 걸음 up이면 1 오르고, 높이 GOAL에 닿으면 끝 ──

interface World {
  goal: number;
}
interface Body {
  y: number;
  t: number;
}
type Input = { up?: boolean };

const rules: LaneRules<{ goal: number }, World, Body, Input> = {
  config: (d) => ({ goal: d === "short" ? 3 : 10 }),
  world: (_rng, cfg) => ({ goal: cfg.goal }),
  start: () => ({ y: 0, t: 0 }),
  step: (_w, b, input, dtMs) => ({ y: b.y + (input?.up === true ? 1 : 0), t: b.t + dtMs }),
  finished: (w, b) => b.y >= w.goal,
  // 끝낸 걸음이 빠를수록 앞. 못 끝낸 사람은 모두 꼴찌 (인원 수 순위)
  ranking: (entries) =>
    entries.map((e): RankEntry => {
      const key = (x: typeof e) => x.finishedStep ?? Infinity;
      return {
        playerId: e.playerId,
        value: e.finishedStep ?? 0,
        rank:
          e.finishedStep === undefined
            ? entries.length
            : 1 + entries.filter((o) => key(o) < key(e)).length,
      };
    }),
  encode: (b) => ({ ...b }),
  decode: (d) => d as Body,
};

const manifest: GameManifest = {
  id: "dummy-climb",
  version: 1,
  kind: "lane",
  players: { min: 1, max: 12 },
  difficulties: ["normal", "short"],
  defaultDifficulty: "normal",
  durationSec: 10,
  scoring: { metric: "time", order: "asc", tieBreak: "shared" },
  input: { actions: ["move"] },
  stage: "light",
  platforms: { keyboard: true, touch: true },
  tickRate: 20,
  tags: [],
  status: "hidden",
};
const GAME = { manifest, rules } as unknown as GameModule;
const TICK_MS = 50;
const MAX_STEPS = manifest.durationSec * 20;

function fakeRoom(players: string[], difficulty = "normal") {
  const state: RoomState = {
    ...initialState(),
    code: "K7QM",
    phase: "playing",
    hostId: players[0]!,
    players: players.map((id, index) => ({ id, nickname: id, index, connected: true })),
    endsAt: Date.now() + manifest.durationSec * 1000,
    match: { round: 1, gameId: manifest.id, seed: 1, played: [manifest.id], results: [] },
  };
  state.settings.difficulty = difficulty;
  const sent: ServerMsg[] = [];
  const scheduled: { at: number; event: RoomEvent }[] = [];
  const ctx: RoomContext = {
    state,
    games: {},
    send: (_to, msg) => sent.push(msg),
    broadcast: (msg) => sent.push(msg),
    live: () => new Set(),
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
const input = (seq: number, ...steps: Input[]) => ({ t: "input" as const, seq, i: steps });
const snaps = (sent: ServerMsg[]) =>
  sent.filter((m): m is Extract<ServerMsg, { t: "snap" }> => m.t === "snap");
const lastSnap = (sent: ServerMsg[]) => snaps(sent).at(-1)!;
const runner = (ctx: RoomContext, id: string) => peekLane(ctx)!.get(id)!;

function started(players: string[], difficulty?: string) {
  const room = fakeRoom(players, difficulty);
  laneRound.start(room.ctx, GAME, 1);
  return room;
}
async function ticks(n: number) {
  for (let i = 0; i < n; i++) await vi.advanceTimersByTimeAsync(TICK_MS);
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("틱 타이머", () => {
  it("시작하면 tick 0 스냅샷(모두의 시작 몸, ack 0)을 바로 보낸다", () => {
    const { sent } = started(["g_alice", "g_bob"]);
    expect(snaps(sent)).toHaveLength(1);
    expect(snaps(sent)[0]).toEqual({
      t: "snap",
      tick: 0,
      s: { bodies: { g_alice: { y: 0, t: 0 }, g_bob: { y: 0, t: 0 } } },
      ack: { g_alice: 0, g_bob: 0 },
    });
  });

  it("playing이 아니게 되면 다음 틱에 스스로 멈춘다", async () => {
    const { ctx, state, sent } = started(["g_alice"]);
    await ticks(3);
    expect(snaps(sent).map((s) => s.tick)).toEqual([0, 1, 2, 3]);
    state.phase = "roundResult";
    await ticks(10);
    expect(snaps(sent)).toHaveLength(4);
    laneRound.end(ctx, GAME);
  });

  it("end 뒤에는 틱이 돌지 않는다", async () => {
    const { ctx, sent } = started(["g_alice"]);
    laneRound.end(ctx, GAME);
    await ticks(5);
    expect(snaps(sent)).toHaveLength(1);
  });
});

describe("입력 = 그 사람의 걸음 (ADR-31)", () => {
  it("받는 즉시 걸음마다 적용한다 — 틱을 기다리지 않는다", async () => {
    const { ctx, sent } = started(["g_alice", "g_bob"]);
    await ticks(3);
    await laneRound.onMessage(ctx, GAME, as("g_alice"), input(1, { up: true }, {}, { up: true }));
    expect(runner(ctx, "g_alice")).toMatchObject({ steps: 3, body: { y: 2, t: 150 } });
    expect(runner(ctx, "g_bob").steps).toBe(0);
    await ticks(1);
    expect(lastSnap(sent).ack).toEqual({ g_alice: 3, g_bob: 0 });
    expect((lastSnap(sent).s as LaneSnapshot).bodies.g_alice).toEqual({ y: 2, t: 150 });
    laneRound.end(ctx, GAME);
  });

  it("네트워크가 늦게 몰아 보내도 같은 입력 순서면 같은 몸이다 (브라우저 예측과 같다)", async () => {
    const steps: Input[] = Array.from({ length: 12 }, (_, k) => (k % 3 === 0 ? {} : { up: true }));
    // alice: 틱마다 하나씩, bob: 5틱 늦게 한꺼번에
    const { ctx } = started(["g_alice", "g_bob"]);
    for (let k = 0; k < steps.length; k++) {
      await ticks(1);
      await laneRound.onMessage(ctx, GAME, as("g_alice"), input(k + 1, steps[k]!));
      if (k === 4)
        await laneRound.onMessage(ctx, GAME, as("g_bob"), input(1, ...steps.slice(0, 5)));
    }
    await laneRound.onMessage(ctx, GAME, as("g_bob"), input(6, ...steps.slice(5)));
    expect(runner(ctx, "g_bob").body).toEqual(runner(ctx, "g_alice").body);
    expect(runner(ctx, "g_bob").steps).toBe(12);
    laneRound.end(ctx, GAME);
  });

  it("이미 쓴 번호(재전송)는 버린다", async () => {
    const { ctx } = started(["g_alice"]);
    await ticks(5);
    await laneRound.onMessage(ctx, GAME, as("g_alice"), input(1, { up: true }, { up: true }));
    await laneRound.onMessage(ctx, GAME, as("g_alice"), input(1, { up: true }, { up: true }, {}));
    expect(runner(ctx, "g_alice")).toMatchObject({ steps: 3, body: { y: 2 } });
    laneRound.end(ctx, GAME);
  });

  it("번호가 비면(끊긴 동안 보낸 것) 빈 걸음은 입력 없음이다", async () => {
    const { ctx } = started(["g_alice"]);
    await ticks(6);
    await laneRound.onMessage(ctx, GAME, as("g_alice"), input(1, { up: true }));
    await laneRound.onMessage(ctx, GAME, as("g_alice"), input(5, { up: true }));
    expect(runner(ctx, "g_alice")).toMatchObject({ steps: 5, body: { y: 2, t: 250 } });
    laneRound.end(ctx, GAME);
  });

  it("참가자가 아닌 사람, input이 아닌 메시지는 무시한다", async () => {
    const { ctx } = started(["g_alice"]);
    await ticks(2);
    await laneRound.onMessage(ctx, GAME, as("g_zed"), input(1, { up: true }));
    await laneRound.onMessage(ctx, GAME, as("g_alice"), { t: "answer", q: 0, v: 1 } as never);
    expect(peekLane(ctx)!.has("g_zed")).toBe(false);
    expect(runner(ctx, "g_alice").steps).toBe(0);
    laneRound.end(ctx, GAME);
  });
});

describe("앞섬·뒤처짐 한도 (SPEC Q71)", () => {
  it(`흐른 틱 + ${LANE_MAX_AHEAD_TICKS}을 넘는 걸음은 버린다 (빨리 보내도 빨라지지 않는다)`, async () => {
    const { ctx } = started(["g_alice"]);
    await ticks(2);
    const many = Array.from({ length: 4 }, () => ({})); // 오르지 않는 걸음 (높이 10에 닿으면 끝나 버린다)
    for (let seq = 1; seq <= 40; seq += 4) {
      await laneRound.onMessage(ctx, GAME, as("g_alice"), input(seq, ...many));
    }
    expect(runner(ctx, "g_alice").steps).toBe(2 + LANE_MAX_AHEAD_TICKS);
    laneRound.end(ctx, GAME);
  });

  it("제한시간의 걸음 수를 넘는 걸음은 버린다", async () => {
    const { ctx } = started(["g_alice"]);
    await ticks(MAX_STEPS + 5);
    const steps = Array.from({ length: 4 }, () => ({}));
    for (let seq = 1; seq <= MAX_STEPS + 20; seq += 4) {
      await laneRound.onMessage(ctx, GAME, as("g_alice"), input(seq, ...steps));
    }
    expect(runner(ctx, "g_alice").steps).toBe(MAX_STEPS);
    laneRound.end(ctx, GAME);
  });

  it(`${LANE_MAX_BEHIND_TICKS}틱 넘게 뒤처지면 서버가 입력 없음으로 채운다`, async () => {
    const { ctx, sent } = started(["g_alice", "g_bob"]);
    await ticks(LANE_MAX_BEHIND_TICKS);
    expect(runner(ctx, "g_bob").steps).toBe(0);
    await ticks(5);
    expect(runner(ctx, "g_bob").steps).toBe(5);
    expect(lastSnap(sent).ack?.g_bob).toBe(5);
    // 채운 뒤에 온 같은 번호의 입력은 버린다 — 브라우저는 ack에서 이어 간다
    await laneRound.onMessage(ctx, GAME, as("g_bob"), input(1, { up: true }, { up: true }));
    expect(runner(ctx, "g_bob")).toMatchObject({ steps: 5, body: { y: 0 } });
    await laneRound.onMessage(ctx, GAME, as("g_bob"), input(6, { up: true }));
    expect(runner(ctx, "g_bob")).toMatchObject({ steps: 6, body: { y: 1 } });
    laneRound.end(ctx, GAME);
  });
});

describe("끝과 순위", () => {
  it("끝낸 걸음을 스냅샷 done에 싣고, 그 뒤 입력은 받지 않는다", async () => {
    const { ctx, sent } = started(["g_alice", "g_bob"], "short");
    await ticks(6);
    const up = { up: true };
    await laneRound.onMessage(ctx, GAME, as("g_alice"), input(1, {}, up, up, up, up));
    expect(runner(ctx, "g_alice")).toMatchObject({ steps: 4, finishedStep: 4, body: { y: 3 } });
    await ticks(1);
    expect((lastSnap(sent).s as LaneSnapshot).done).toEqual({ g_alice: 4 });
    laneRound.end(ctx, GAME);
  });

  it("모두 끝나면 마감을 당기고 틱을 멈춘다. end는 그 순간의 순위", async () => {
    const { ctx, sent, scheduled } = started(["g_alice", "g_bob"], "short");
    await ticks(6);
    const up = { up: true };
    await laneRound.onMessage(ctx, GAME, as("g_bob"), input(1, up, up, up));
    await laneRound.onMessage(ctx, GAME, as("g_alice"), input(1, {}, up, up, up));
    expect(scheduled).toHaveLength(1);
    expect(scheduled[0]!.event).toEqual({ kind: "phaseEnd", data: { phase: "playing", round: 1 } });
    // 마지막 걸음이 보이도록 한 번 더 보낸다
    expect((lastSnap(sent).s as LaneSnapshot).done).toEqual({ g_alice: 4, g_bob: 3 });
    const count = snaps(sent).length;
    await ticks(5);
    expect(snaps(sent)).toHaveLength(count);
    expect(laneRound.end(ctx, GAME)).toEqual([
      { playerId: "g_alice", value: 4, rank: 2 },
      { playerId: "g_bob", value: 3, rank: 1 },
    ]);
  });

  it("제한시간에 끝나면 못 끝낸 사람은 게임이 준 순위(꼴찌)를 받는다", async () => {
    const { ctx } = started(["g_alice", "g_bob", "g_carol"], "short");
    await ticks(4);
    const up = { up: true };
    await laneRound.onMessage(ctx, GAME, as("g_alice"), input(1, up, up, up));
    await laneRound.onMessage(ctx, GAME, as("g_bob"), input(1, up));
    expect(laneRound.end(ctx, GAME)).toEqual([
      { playerId: "g_alice", value: 3, rank: 1 },
      { playerId: "g_bob", value: 0, rank: 3 },
      { playerId: "g_carol", value: 0, rank: 3 },
    ]);
  });

  it("뒤처져 서버가 채운 사람은 끝낸 사람으로 치지 않는다 (입력 없음은 오르지 않는다)", async () => {
    const { ctx, scheduled } = started(["g_alice", "g_bob"], "short");
    await ticks(LANE_MAX_BEHIND_TICKS + 10);
    const up = { up: true };
    await laneRound.onMessage(ctx, GAME, as("g_alice"), input(1, up, up, up));
    expect(scheduled).toHaveLength(0);
    expect(runner(ctx, "g_bob").finishedStep).toBeUndefined();
    laneRound.end(ctx, GAME);
  });

  it("DO가 다시 시작해 라운드 상태를 잃으면 빈 순위 (SPEC Q53)", () => {
    const { ctx } = fakeRoom(["g_alice"]);
    expect(laneRound.end(ctx, GAME)).toEqual([]);
  });
});

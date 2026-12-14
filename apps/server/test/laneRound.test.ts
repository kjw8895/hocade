// M5-30: 각자 진행형 라운드 (ADR-31) — 입력은 받는 즉시 그 사람 몸에 한 걸음씩, 앞섬·뒤처짐 한도,
// 모두 끝나면 마감을 당긴다, playing에서만 틱이 돈다 (INFRA §5). 걸음·스냅샷 주기가 다른 게임 (SPEC M5-52)
import {
  laneTiming,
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
import { NOOP_MATCH_LOG } from "../matchLog";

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
};
const GAME = { manifest, rules } as unknown as GameModule;
const TICK_MS = 50;
const MAX_STEPS = manifest.durationSec * 20;
// 이 더미는 걸음 = 스냅샷 = 20Hz: 앞섬 0.5초 = 10걸음, 뒤처짐 1초 = 20걸음
const { aheadSteps: AHEAD, behindSteps: BEHIND } = laneTiming(manifest);
// 걸음 60Hz·스냅샷 20Hz (인내의 계단과 같다): 틱 하나 = 3걸음
const GAME60 = {
  manifest: { ...manifest, tickRate: 60, snapshotRate: 20 },
  rules,
} as unknown as GameModule;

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
      seed: 1,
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
const input = (seq: number, ...steps: Input[]) => ({ t: "input" as const, seq, i: steps });
const snaps = (sent: ServerMsg[]) =>
  sent.filter((m): m is Extract<ServerMsg, { t: "snap" }> => m.t === "snap");
const lastSnap = (sent: ServerMsg[]) => snaps(sent).at(-1)!;
const runner = (ctx: RoomContext, id: string) => peekLane(ctx)!.get(id)!;

function started(players: string[], difficulty?: string, game = GAME) {
  const room = fakeRoom(players, difficulty);
  laneRound.start(room.ctx, game, 1);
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

  it("스냅샷 번호는 보낸 횟수가 아니라 흐른 시간이다: 타이머가 늦게 불리면 번호를 건너뛴다 (SPEC M5-52)", async () => {
    const { ctx, sent } = started(["g_alice"]);
    await ticks(2);
    // 타이머가 불리지 않은 채 0.5초가 흘렀다 (DO가 바빴다). 다음 틱은 흐른 시간 650ms → 13번
    vi.setSystemTime(Date.now() + 500);
    await ticks(2);
    expect(snaps(sent).map((s) => s.tick)).toEqual([0, 1, 2, 13, 14]);
    laneRound.end(ctx, GAME);
  });

  it("타이머가 일정하게 늦게 돌아도(52ms) 번호가 시간보다 밀리지 않는다", async () => {
    const { ctx, sent } = started(["g_alice"]);
    // 매 틱 2ms씩 시계가 더 흐른다 = 타이머가 52ms마다 불리는 것과 같다
    for (let k = 0; k < 100; k++) {
      vi.setSystemTime(Date.now() + 2);
      await ticks(1);
    }
    const last = snaps(sent).at(-1)!.tick;
    // 흐른 시간 100 × 52 = 5200ms → 104번 (횟수로 세면 100번)
    expect(last).toBe(104);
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
  it(`흐른 걸음 + ${AHEAD}(0.5초)을 넘는 걸음은 버린다 (빨리 보내도 빨라지지 않는다)`, async () => {
    const { ctx } = started(["g_alice"]);
    await ticks(2);
    const many = Array.from({ length: 4 }, () => ({})); // 오르지 않는 걸음 (높이 10에 닿으면 끝나 버린다)
    for (let seq = 1; seq <= 40; seq += 4) {
      await laneRound.onMessage(ctx, GAME, as("g_alice"), input(seq, ...many));
    }
    expect(runner(ctx, "g_alice").steps).toBe(2 + AHEAD);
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

  it(`${BEHIND}걸음(1초) 넘게 뒤처지면 서버가 입력 없음으로 채운다`, async () => {
    const { ctx, sent } = started(["g_alice", "g_bob"]);
    await ticks(BEHIND);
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

  it("allDoneEndSec가 있으면 모두 끝난 순간부터 그 초 뒤로 마감을 당기고 알린다 (M5-69)", async () => {
    const after = { manifest: { ...manifest, allDoneEndSec: 3 }, rules } as unknown as GameModule;
    const { ctx, state, sent, scheduled } = started(["g_alice"], "short", after);
    const original = state.endsAt!;
    await ticks(4);
    const before = Date.now();
    const up = { up: true };
    await laneRound.onMessage(ctx, after, as("g_alice"), input(1, up, up, up));
    expect(scheduled).toHaveLength(1);
    const at = scheduled[0]!.at;
    expect(at).toBeGreaterThanOrEqual(before + 3_000);
    expect(at).toBeLessThanOrEqual(Date.now() + 3_000);
    expect(at).toBeLessThan(original);
    expect(state.endsAt).toBe(at);
    expect(sent).toContainEqual({ t: "state", patch: { phase: "playing", endsAt: at } });
    expect(laneRound.end(ctx, after)).toEqual([{ playerId: "g_alice", value: 3, rank: 1 }]);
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
    await ticks(BEHIND + 10);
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

describe("걸음 60Hz·스냅샷 20Hz (SPEC M5-52)", () => {
  it("스냅샷은 50ms마다, 걸음 길이는 1000/60ms다", async () => {
    const { ctx, sent } = started(["g_alice"], undefined, GAME60);
    await ticks(2);
    expect(snaps(sent).map((s) => s.tick)).toEqual([0, 1, 2]);
    await laneRound.onMessage(ctx, GAME60, as("g_alice"), input(1, { up: true }, {}, { up: true }));
    expect(runner(ctx, "g_alice")).toMatchObject({ steps: 3, body: { y: 2, t: 50 } });
    laneRound.end(ctx, GAME60);
  });

  it("앞섬 한도는 시간 기준: 흐른 걸음 + 30걸음(0.5초)", async () => {
    const { ctx } = started(["g_alice"], undefined, GAME60);
    await ticks(2); // 100ms = 6걸음
    const twelve = Array.from({ length: 12 }, () => ({}));
    for (let seq = 1; seq <= 120; seq += 12) {
      await laneRound.onMessage(ctx, GAME60, as("g_alice"), input(seq, ...twelve));
    }
    expect(runner(ctx, "g_alice").steps).toBe(6 + 30);
    laneRound.end(ctx, GAME60);
  });

  it("뒤처짐 한도도 시간 기준: 1초(60걸음) 넘게 뒤처진 사람을 틱마다 채운다", async () => {
    const { ctx } = started(["g_alice"], undefined, GAME60);
    await ticks(20); // 1초 = 60걸음
    expect(runner(ctx, "g_alice").steps).toBe(0);
    await ticks(2); // 1.1초 = 66걸음
    expect(runner(ctx, "g_alice").steps).toBe(6);
    laneRound.end(ctx, GAME60);
  });

  it("제한시간의 걸음 수(10초 × 60 = 600)를 넘는 걸음은 버린다", async () => {
    const { ctx } = started(["g_alice"], undefined, GAME60);
    await ticks(205);
    const twelve = Array.from({ length: 12 }, () => ({}));
    for (let seq = 1; seq <= 660; seq += 12) {
      await laneRound.onMessage(ctx, GAME60, as("g_alice"), input(seq, ...twelve));
    }
    expect(runner(ctx, "g_alice").steps).toBe(600);
    laneRound.end(ctx, GAME60);
  });
});

// ── 공유 사건 (SPEC M5-50, ADR-36) ──
// 더미: 1차원 오르기 + 칸막이. walls의 높이로는 오를 수 없고, a를 누르면 바로 위 칸막이를 부순다 (사람마다 1회).
// 부순 걸음에는 몸에 broke를 남기고 emit이 그것을 사건으로 낸다 — 미로탈출의 벽 부수기와 같은 모양

interface GateWorld {
  goal: number;
  walls: number[];
}
interface GateBody {
  y: number;
  used: boolean;
  broke?: number;
}
type GateInput = { up?: boolean; a?: boolean };

const gateRules: LaneRules<null, GateWorld, GateBody, GateInput> = {
  config: () => null,
  world: () => ({ goal: 10, walls: [2, 5] }),
  start: () => ({ y: 0, used: false }),
  step: (w, b, inp) => {
    let used = b.used;
    let broke: number | undefined;
    if (inp?.a === true && !used && w.walls.includes(b.y + 1)) {
      broke = b.y + 1;
      used = true;
    }
    // 부순 걸음에는 아직 world에 벽이 있다 (다음 걸음부터 지나간다)
    const y = inp?.up === true && !w.walls.includes(b.y + 1) ? b.y + 1 : b.y;
    return broke === undefined ? { y, used } : { y, used, broke };
  },
  finished: (w, b) => b.y >= w.goal,
  ranking: (entries) => entries.map((e) => ({ playerId: e.playerId, rank: 1, value: 0 })),
  encode: (b) => ({ ...b }),
  decode: (d) => d as GateBody,
  emit: (_w, _before, after) => (after.broke === undefined ? undefined : { cell: after.broke }),
  apply: (w, e) => {
    const cell = (e as { cell?: unknown } | null)?.cell;
    return typeof cell === "number" && w.walls.includes(cell)
      ? { ...w, walls: w.walls.filter((c) => c !== cell) }
      : w;
  },
};
const GATE = { manifest, rules: gateRules } as unknown as GameModule;
const up: GateInput = { up: true };
const hit: GateInput = { a: true };
const gateBody = (ctx: RoomContext, id: string) => runner(ctx, id).body as GateBody;
const events = (sent: ServerMsg[]) => (lastSnap(sent).s as LaneSnapshot).events;

describe("공유 사건 (SPEC M5-50)", () => {
  it("한 사람이 부순 벽을 다른 사람이 지나간다. 사건에 그 순간 사람마다 걸음 수(at)를 적는다", async () => {
    const { ctx, sent } = started(["g_alice", "g_bob"], undefined, GATE);
    await laneRound.onMessage(ctx, GATE, as("g_alice"), input(1, up, hit));
    await laneRound.onMessage(ctx, GATE, as("g_bob"), input(1, up, up, up));
    expect(gateBody(ctx, "g_alice")).toEqual({ y: 1, used: true, broke: 2 });
    expect(gateBody(ctx, "g_bob")).toEqual({ y: 3, used: false });
    await ticks(1);
    expect(events(sent)).toEqual([{ e: { cell: 2 }, at: { g_alice: 2, g_bob: 0 } }]);
    laneRound.end(ctx, GATE);
  });

  it("사건 전의 걸음은 옛 무대, 뒤의 걸음은 새 무대를 쓴다", async () => {
    const { ctx, sent } = started(["g_alice", "g_bob"], undefined, GATE);
    await laneRound.onMessage(ctx, GATE, as("g_bob"), input(1, up, up)); // 2걸음째는 막힌다
    expect(gateBody(ctx, "g_bob").y).toBe(1);
    await laneRound.onMessage(ctx, GATE, as("g_alice"), input(1, up, hit));
    await laneRound.onMessage(ctx, GATE, as("g_bob"), input(3, up));
    expect(gateBody(ctx, "g_bob").y).toBe(2);
    await ticks(1);
    expect(events(sent)).toEqual([{ e: { cell: 2 }, at: { g_alice: 2, g_bob: 2 } }]);
    laneRound.end(ctx, GATE);
  });

  it("같은 벽을 둘이 부수면 서버가 먼저 받은 쪽만 부수고, 늦은 쪽은 횟수를 쓰지 않는다", async () => {
    const { ctx, sent } = started(["g_alice", "g_bob"], undefined, GATE);
    await laneRound.onMessage(ctx, GATE, as("g_bob"), input(1, up, hit));
    await laneRound.onMessage(ctx, GATE, as("g_alice"), input(1, up, hit));
    expect(gateBody(ctx, "g_bob").used).toBe(true);
    expect(gateBody(ctx, "g_alice")).toEqual({ y: 1, used: false });
    await ticks(1);
    expect(events(sent)).toEqual([{ e: { cell: 2 }, at: { g_alice: 0, g_bob: 2 } }]);
    laneRound.end(ctx, GATE);
  });

  it("사건은 생긴 순서대로 쌓이고, 앞서 보낸 스냅샷은 뒤에 생긴 사건으로 바뀌지 않는다", async () => {
    const { ctx, sent } = started(["g_alice", "g_bob"], undefined, GATE);
    await laneRound.onMessage(ctx, GATE, as("g_alice"), input(1, up, hit));
    await ticks(1);
    const first = lastSnap(sent);
    // 밥: 부서진 2를 지나 4까지 오른 뒤 5를 부순다
    await laneRound.onMessage(ctx, GATE, as("g_bob"), input(1, up, up, up, up, hit));
    await ticks(1);
    expect((first.s as LaneSnapshot).events).toHaveLength(1);
    expect(events(sent)).toEqual([
      { e: { cell: 2 }, at: { g_alice: 2, g_bob: 0 } },
      { e: { cell: 5 }, at: { g_alice: 2, g_bob: 5 } },
    ]);
    laneRound.end(ctx, GATE);
  });

  it("사건이 없으면 스냅샷에 events를 싣지 않는다", async () => {
    const { ctx, sent } = started(["g_alice"], undefined, GATE);
    await laneRound.onMessage(ctx, GATE, as("g_alice"), input(1, up, up));
    await ticks(1);
    expect(lastSnap(sent).s).not.toHaveProperty("events");
    laneRound.end(ctx, GATE);
  });
});

// ── 닿음 판정 (SPEC M5-104, ADR-53): 1차원 술래. 같은 높이(y)의 상대에 닿으면 술래가 넘어간다 ──
//    world.it = 술래, world.from = 그 사람이 술래가 되는 걸음. 술래가 아닌 사람의 주장은 사건이 없다

interface TagWorld {
  it: string;
  from: number;
}
const tagRules: LaneRules<{ goal: number }, TagWorld, Body, Input> = {
  // 걷기·순위는 오르기 더미 그대로 (무대를 보지 않는다)
  ...(rules as unknown as LaneRules<{ goal: number }, TagWorld, Body, Input>),
  world: (_rng, _cfg, players) => ({ it: players?.[0] ?? "", from: 0 }),
  finished: () => false,
  touch: (w, a, t, arrive) =>
    w.it === a.id && a.body.y === t.body.y ? { it: t.id, from: arrive } : undefined,
  apply: (w, e) => {
    const { it, from } = (e ?? {}) as Partial<TagWorld>;
    return typeof it === "string" && typeof from === "number" ? { it, from } : w;
  },
};
const TAG = { manifest, rules: tagRules } as unknown as GameModule;
const { touchSteps: TOUCH } = laneTiming(manifest); // 20Hz: 0.5초 = 10걸음

describe("닿음 판정 (SPEC M5-104)", () => {
  const claim = (seq: number, steps: Input[], c: { k: number; to: string; m: number }[]) => ({
    t: "input" as const,
    seq,
    i: steps,
    c,
  });
  const tagEvents = (sent: ServerMsg[]) => (lastSnap(sent).s as LaneSnapshot).events ?? [];

  it("참가자는 id 순서로 world에 넘어간다 (첫 술래 = g_alice)", async () => {
    const { ctx, sent } = started(["g_bob", "g_alice"], undefined, TAG);
    // 앨리스(술래)가 걸음 1에서 걸음 0의 밥(같은 높이 0)에 닿았다
    await laneRound.onMessage(
      ctx,
      TAG,
      as("g_alice"),
      claim(1, [{}], [{ k: 0, to: "g_bob", m: 0 }]),
    );
    await ticks(1);
    expect(tagEvents(sent)).toHaveLength(1);
    laneRound.end(ctx, TAG);
  });

  it("주장한 걸음의 몸과 상대의 걸음 m 몸으로 판정하고, 도착 걸음은 흐른 걸음 + 앞섬 한도 + 1", async () => {
    const { ctx, sent } = started(["g_alice", "g_bob"], undefined, TAG);
    await ticks(4); // 흐른 걸음 4 (20Hz)
    // 밥: 걸음 1~3에서 한 칸씩 올라 y 3 (걸음 0~3의 몸이 기록에 있다)
    await laneRound.onMessage(ctx, TAG, as("g_bob"), input(1, up, up, up));
    // 앨리스: 걸음 1~3 제자리(y 0). 걸음 3에서 "밥 걸음 3(y 3)"에 닿았다 → 높이가 달라 거절
    await laneRound.onMessage(
      ctx,
      TAG,
      as("g_alice"),
      claim(1, [{}, {}, {}], [{ k: 2, to: "g_bob", m: 3 }]),
    );
    expect(peekLane(ctx)).toBeDefined();
    await ticks(1);
    expect(tagEvents(sent)).toEqual([]);
    // 걸음 4에서 "밥 걸음 0(y 0)"에 닿았다 → 걸음 차 4 ≤ 10이라 확정, 도착 걸음 = 흐른 걸음 5 + 10 + 1
    await laneRound.onMessage(
      ctx,
      TAG,
      as("g_alice"),
      claim(4, [{}], [{ k: 0, to: "g_bob", m: 0 }]),
    );
    await ticks(1);
    expect(tagEvents(sent)).toEqual([
      { e: { it: "g_bob", from: 5 + AHEAD + 1 }, at: { g_alice: 4, g_bob: 3 } },
    ]);
    laneRound.end(ctx, TAG);
  });

  it("도착 걸음은 사건을 만든 순간 상대가 보낼 수 있던 어떤 걸음보다도 뒤다 (앞섬 한도)", async () => {
    const { ctx, sent } = started(["g_alice", "g_bob"], undefined, TAG);
    // 밥이 흐른 걸음 0에서 보낼 수 있는 만큼(앞섬 한도) 앞서 보냈다. 더 보내면 버려진다
    const many = Array.from({ length: AHEAD + 2 }, () => ({}));
    await laneRound.onMessage(ctx, TAG, as("g_bob"), input(1, ...many));
    expect(runner(ctx, "g_bob").steps).toBe(AHEAD);
    await laneRound.onMessage(
      ctx,
      TAG,
      as("g_alice"),
      claim(1, [{}], [{ k: 0, to: "g_bob", m: 0 }]),
    );
    await ticks(1);
    expect((tagEvents(sent)[0]!.e as TagWorld).from).toBe(AHEAD + 1);
    laneRound.end(ctx, TAG);
  });

  /** 흐른 걸음 TOUCH + 2에서 밥은 걸음 1까지, 앨리스는 걸음 TOUCH + 1에서 주장한다 */
  async function judgeAt(claims: { m: number }[]) {
    const room = started(["g_alice", "g_bob"], undefined, TAG);
    await ticks(TOUCH + 2);
    await laneRound.onMessage(room.ctx, TAG, as("g_bob"), input(1, {}));
    const still = Array.from({ length: TOUCH + 1 }, () => ({}));
    const c = claims.map(({ m }) => ({ k: TOUCH, to: "g_bob", m }));
    await laneRound.onMessage(room.ctx, TAG, as("g_alice"), claim(1, still, c));
    await ticks(1);
    const n = tagEvents(room.sent).length;
    laneRound.end(room.ctx, TAG);
    return n;
  }

  it(`보던 걸음이 검증 시간 상한(${TOUCH}걸음)보다 멀면 거절, 경계는 받는다`, async () => {
    expect(await judgeAt([{ m: 0 }])).toBe(0); // 걸음 차 TOUCH + 1
    expect(await judgeAt([{ m: 1 }])).toBe(1); // 걸음 차 TOUCH
  });

  it("상대의 기록에 없는 걸음(아직 받지 않은 걸음)은 거절", async () => {
    expect(await judgeAt([{ m: 2 }])).toBe(0);
  });

  it("참가자가 아닌 상대, 나 자신, 다른 걸음(k)의 주장은 사건이 없다", async () => {
    const { ctx, sent } = started(["g_alice", "g_bob"], undefined, TAG);
    await laneRound.onMessage(
      ctx,
      TAG,
      as("g_alice"),
      claim(
        1,
        [{}, {}],
        [
          { k: 0, to: "g_zed", m: 0 },
          { k: 0, to: "g_alice", m: 0 },
          { k: 5, to: "g_bob", m: 0 },
        ],
      ),
    );
    await ticks(1);
    expect(tagEvents(sent)).toEqual([]);
    laneRound.end(ctx, TAG);
  });

  it("touch가 없는 게임은 주장을 무시하고 몸 기록도 두지 않는다", async () => {
    const { ctx, sent } = started(["g_alice", "g_bob"]);
    await laneRound.onMessage(
      ctx,
      GAME,
      as("g_alice"),
      claim(1, [{}], [{ k: 0, to: "g_bob", m: 0 }]),
    );
    await ticks(1);
    expect(lastSnap(sent).s).not.toHaveProperty("events");
    expect(runner(ctx, "g_alice")).not.toHaveProperty("history");
    laneRound.end(ctx, GAME);
  });

  it("몸 기록은 정해진 길이만 둔다", async () => {
    const { ctx } = started(["g_alice", "g_bob"], undefined, TAG);
    await ticks(40);
    const keep = laneTiming(manifest);
    const limit = keep.behindSteps + keep.aheadSteps + keep.touchSteps + keep.stepsPerMessage + 1;
    const history = (runner(ctx, "g_bob") as { history?: Map<number, unknown> }).history!;
    expect(history.size).toBeLessThanOrEqual(limit);
    expect(history.has(runner(ctx, "g_bob").steps)).toBe(true);
    laneRound.end(ctx, TAG);
  });
});

// M5-85: 판형 공유 판 DO 시나리오 — 실제 GameRoom에서 칸 주인 판 한 라운드.
// 세 명이 같은 칸을 거의 동시에 눌러도 모두 같은 판을 받고, 그 판으로 채점하고, 마감은 lateMs만큼 늦게 걸리고,
// 재접속·DO 재시작 뒤에도 지금 공유 판을 받는다 (ADR-48, SPEC Q122·Q123).
// 공유 판을 쓰는 실제 게임(땅따먹기)은 M5-86이라, 이 파일만 레지스트리에 더미 게임을 잠깐 넣는다
import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { games } from "@hocade/games";
import type { BoardRules, GameModule } from "@hocade/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ANSWER_SAVE_DELAY_MS } from "../room/answerSave";
import type { GameRoom } from "../room/GameRoom";
import { DEFAULT_SETTINGS } from "../room/lobby";
import { guest, join, newRoom, roomStub, type Client } from "./ws";

type Cells = number[];
/** 칸 수 = 경기 시작 인원 + 2. 수 = 칸 번호, 누르면 그 사람 자리 번호로 덮어쓴다. 칸 수가 많은 순 */
const rules: BoardRules<object, { size: number }, null, Cells> = {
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
      Object.keys(plays).map((id) => [id, { value: 0, record: (cells ?? []).length }]),
    );
  },
};
const ID = "dummy-shared";
const LATE_MS = 300;
const DUMMY = {
  manifest: {
    id: ID,
    version: 1,
    kind: "board",
    players: { min: 1, max: 12 },
    difficulties: ["normal"],
    defaultDifficulty: "normal",
    durationSec: 20,
    scoring: { metric: "points", order: "desc", tieBreak: "shared" },
    input: { actions: ["pointer"] },
    stage: "light",
    platforms: { keyboard: true, touch: true },
    tags: [],
    status: "beta",
    lateMs: LATE_MS,
  },
  rules,
} as unknown as GameModule;
const registry = games as unknown as Record<string, GameModule>;

beforeAll(() => {
  registry[ID] = DUMMY;
});
afterAll(() => {
  delete registry[ID];
});

type BoardMsg = { t: "board"; round: number; s: Cells; ack: Record<string, number> };

async function elapse(roomId: string) {
  const stub = roomStub(roomId);
  await runInDurableObject(stub, (_room: GameRoom, state) => {
    state.storage.sql.exec("UPDATE room_events SET at = ?", Date.now() - 1);
  });
  await runDurableObjectAlarm(stub);
}

function phaseEvents(roomId: string) {
  return runInDurableObject(roomStub(roomId), (_room: GameRoom, state) =>
    state.storage.sql
      .exec<{ at: number; data: string }>(
        "SELECT at, data FROM room_events WHERE kind = 'phaseEnd'",
      )
      .toArray(),
  );
}

/** 받은 board 메시지 중 조건에 맞는 마지막 것을 기다린다 */
async function boardWhere(c: Client, ok: (m: BoardMsg) => boolean, timeoutMs = 3000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const hit = (c.received as BoardMsg[]).filter((m) => m.t === "board" && ok(m)).at(-1);
    if (hit) return hit;
    if (Date.now() > deadline) throw new Error("timed out waiting for board");
    await new Promise((r) => setTimeout(r, 20));
  }
}

async function nextOf(c: Client, t: string): Promise<unknown> {
  for (;;) {
    const m = (await c.next()) as { t: string };
    if (m.t === t) return m;
  }
}

/** 세 명이 더미 판 1라운드를 시작해 playing까지 간다 */
async function playing() {
  const room = await newRoom();
  const ids = ["g_alice", "g_bob", "g_carol"];
  const clients: Client[] = [];
  for (const id of ids) clients.push(await join(room.code, room.roomId, guest(id, id)));
  for (const c of clients) await c.message(0);
  const [alice] = clients;
  alice!.send({ t: "settings", settings: { ...DEFAULT_SETTINGS, rounds: [ID] } });
  alice!.send({ t: "start" });
  const round = (await nextOf(alice!, "round")) as { gameId: string; players?: number };
  await elapse(room.roomId); // countdown → playing
  for (const c of clients) await nextOf(c, "state");
  return { ...room, clients, round };
}

describe("판형 공유 판 DO 시나리오 (M5-85)", () => {
  it("round는 경기 시작 인원을 싣고, 플레이 마감 알람은 endsAt + lateMs에 걸린다", async () => {
    const { roomId, clients, round } = await playing();
    expect(round).toMatchObject({ gameId: ID, players: 3 });
    const endsAt = (clients[0]!.received as { t: string; patch?: { endsAt?: number } }[])
      .filter((m) => m.t === "state" && m.patch?.endsAt !== undefined)
      .at(-1)!.patch!.endsAt!;
    expect(await phaseEvents(roomId)).toEqual([
      { at: endsAt + LATE_MS, data: JSON.stringify({ phase: "playing", round: 1 }) },
    ]);
  });

  it("세 명이 같은 칸을 동시에 눌러도 모두 같은 판을 받고, 그 판으로 채점한다", async () => {
    const { roomId, clients } = await playing();
    const [alice, bob, carol] = clients as [Client, Client, Client];
    alice.send({ t: "answer", round: 1, q: 0, a: { cell: 2 } });
    bob.send({ t: "answer", round: 1, q: 0, a: { cell: 2 } });
    carol.send({ t: "answer", round: 1, q: 0, a: { cell: 2 } });
    alice.send({ t: "answer", round: 1, q: 1, a: { cell: 0 } });
    const done = (m: BoardMsg) => m.ack.g_alice === 2 && m.ack.g_bob === 1 && m.ack.g_carol === 1;
    const seen = await Promise.all(clients.map((c) => boardWhere(c, done)));
    // 세 화면이 같은 판이고, 같은 칸은 서버가 마지막으로 받은 사람 것이다 (누구인지는 도착 순서에 달렸다)
    expect(seen[1]).toEqual(seen[0]);
    expect(seen[2]).toEqual(seen[0]);
    expect(seen[0]!.s).toHaveLength(5);
    expect(seen[0]!.s[0]).toBe(0);
    expect([0, 1, 2]).toContain(seen[0]!.s[2]);
    expect(seen[0]!.s.filter((o) => o >= 0)).toHaveLength(2);

    await elapse(roomId); // playing → roundResult
    const result = (await nextOf(alice, "result")) as { ranking: { record?: number }[] };
    expect(result.ranking.map((r) => r.record)).toEqual([5, 5, 5]);
  });

  it("재접속하면 round 뒤에 지금 공유 판을 받는다", async () => {
    const { code, roomId, clients } = await playing();
    const [alice] = clients as [Client];
    alice.send({ t: "answer", round: 1, q: 0, a: { cell: 4 } });
    const before = await boardWhere(alice, (m) => m.ack.g_alice === 1);
    const back = await join(code, roomId, guest("g_bob", "g_bob"));
    expect(await back.next()).toMatchObject({ t: "welcome", state: { phase: "playing" } });
    expect(await back.next()).toMatchObject({ t: "round", round: 1, players: 3 });
    expect(await back.next()).toEqual(before);
  });

  it("DO가 다시 시작해도 저장된 공유 판으로 이어 받고 이어서 채점한다", async () => {
    const { code, roomId, clients } = await playing();
    const [alice] = clients as [Client];
    alice.send({ t: "answer", round: 1, q: 0, a: { cell: 1 } });
    await boardWhere(alice, (m) => m.ack.g_alice === 1);
    // 수는 2초마다 묶어 저장한다 (SPEC Q48). 저장이 끝난 뒤 재시작한다
    await new Promise((r) => setTimeout(r, ANSWER_SAVE_DELAY_MS + 300));
    await runInDurableObject(roomStub(roomId), (_room: GameRoom, state) =>
      state.abort("restart"),
    ).catch(() => {});
    for (const c of clients) await c.closed();

    const back = await join(code, roomId, guest("g_alice", "g_alice"));
    await nextOf(back, "round");
    expect(await back.next()).toEqual({
      t: "board",
      round: 1,
      s: [-1, 0, -1, -1, -1],
      ack: { g_alice: 1 },
    });
    back.send({ t: "answer", round: 1, q: 1, a: { cell: 3 } });
    const after = await boardWhere(back, (m) => m.ack.g_alice === 2);
    expect(after.s).toEqual([-1, 0, -1, 0, -1]);
  });
});

// M5-30·M5-31: 사람마다 진행(lane) DO 시나리오 — 실제 GameRoom에서 인내의 계단 한 라운드.
// 늦게 몰아 보낸 입력도 브라우저 예측과 같은 몸이 되고, 실제 시간보다 앞선 걸음은 버리고, 입력이 끊긴 사람은
// 서버가 입력 없음으로 채우고, 못 오른 사람은 공동 꼴찌·기록 없음으로 끝난다 (ADR-31, SPEC Q70·Q71)
import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { games } from "@hocade/games";
import {
  INPUT_MAX_PER_MESSAGE,
  LANE_MAX_BEHIND_MS,
  createRng,
  laneTiming,
  type LaneSnapshot,
} from "@hocade/shared";
import { describe, expect, it } from "vitest";
import type { GameRoom } from "../room/GameRoom";
import { DEFAULT_SETTINGS } from "../room/lobby";
import { guest, join, newRoom, roomStub, type Client } from "./ws";

const STAIRS = games["patience-stairs"];
const rules = STAIRS.rules;
const { stepMs: STEP_MS, aheadSteps: AHEAD } = laneTiming(STAIRS.manifest);

type Snap = { t: "snap"; tick: number; s: LaneSnapshot; ack: Record<string, number> };

/** 마감 시각이 지난 것처럼 예약 시각을 당기고 alarm을 실행한다 */
async function elapse(roomId: string) {
  const stub = roomStub(roomId);
  await runInDurableObject(stub, (_room: GameRoom, state) => {
    state.storage.sql.exec("UPDATE room_events SET at = ?", Date.now() - 1);
  });
  await runDurableObjectAlarm(stub);
}

/** 받은 스냅샷 중 조건에 맞는 첫 것을 기다린다 */
async function snapWhere(c: Client, ok: (s: Snap) => boolean, timeoutMs = 3000): Promise<Snap> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const hit = (c.received as Snap[]).find((m) => m.t === "snap" && ok(m));
    if (hit) return hit;
    if (Date.now() > deadline) throw new Error("timed out waiting for snap");
    await new Promise((r) => setTimeout(r, 20));
  }
}

/** 앨리스·밥이 인내의 계단 1라운드를 시작해 playing까지 간다 */
async function playing() {
  const room = await newRoom();
  const alice = await join(room.code, room.roomId, guest("g_alice", "앨리스"));
  const bob = await join(room.code, room.roomId, guest("g_bob", "밥"));
  await alice.message(0);
  await bob.message(0);
  alice.send({ t: "settings", settings: { ...DEFAULT_SETTINGS, rounds: ["patience-stairs"] } });
  alice.send({ t: "start" });
  const round = await (async () => {
    for (;;) {
      const m = await alice.next();
      if (m.t === "round") return m as { seed: number; gameId: string };
    }
  })();
  expect(round.gameId).toBe("patience-stairs");
  await elapse(room.roomId); // countdown → playing
  const start = await snapWhere(alice, (s) => s.tick === 0);
  return { ...room, alice, bob, seed: round.seed, start };
}

describe("사람마다 진행 DO 시나리오 (인내의 계단)", () => {
  it("시작 스냅샷: 두 사람의 시작 몸과 걸음 0", async () => {
    const { start, seed } = await playing();
    const world = rules.world(createRng(seed), rules.config("normal"));
    expect(start.ack).toEqual({ g_alice: 0, g_bob: 0 });
    expect(Object.keys(start.s.bodies).sort()).toEqual(["g_alice", "g_bob"]);
    expect(rules.decode(start.s.bodies.g_alice)).toEqual(
      rules.start(world, { id: "g_alice", index: 0 }),
    );
  });

  it("몰아 보낸 입력도 걸음마다 적용해 브라우저 예측과 같은 몸, 실제 시간보다 앞선 걸음은 버린다", async () => {
    const { alice, seed, start } = await playing();
    const world = rules.world(createRng(seed), rules.config("normal"));
    const N = 4 * INPUT_MAX_PER_MESSAGE;
    const inputs = Array.from({ length: N }, (_, k) => ({
      move: { x: k < 24 ? 1 : 0, y: 0 },
      action1: k >= 18,
    }));
    // 시작하자마자 48걸음을 12개씩 몰아 보낸다: 흐른 걸음(거의 0) + 30(0.5초)을 넘는 걸음은 버린다
    for (let seq = 1; seq <= N; seq += INPUT_MAX_PER_MESSAGE) {
      alice.send({ t: "input", seq, i: inputs.slice(seq - 1, seq - 1 + INPUT_MAX_PER_MESSAGE) });
    }
    const snap = await snapWhere(alice, (s) => (s.ack.g_alice ?? 0) > 0);
    const applied = snap.ack.g_alice!;
    expect(applied).toBeGreaterThanOrEqual(AHEAD);
    expect(applied).toBeLessThan(N);
    // 브라우저 예측: 같은 입력을 같은 순서로 applied걸음
    let body = rules.decode(start.s.bodies.g_alice);
    for (const i of inputs.slice(0, applied)) body = rules.step(world, body, i, STEP_MS);
    expect(rules.decode(snap.s.bodies.g_alice)).toEqual(body);
  });

  it(`입력이 ${LANE_MAX_BEHIND_MS}ms 넘게 안 오는 사람은 서버가 입력 없음으로 채운다`, async () => {
    const { alice } = await playing();
    const startedAt = Date.now();
    const snap = await snapWhere(alice, (s) => (s.ack.g_bob ?? 0) > 0, 4000);
    // 1초가 지나기 전에는 채우지 않는다
    expect(Date.now() - startedAt).toBeGreaterThanOrEqual(LANE_MAX_BEHIND_MS - 100);
    // 채운 만큼 걸음이 늘었지만 바닥에 그대로다
    expect(rules.decode(snap.s.bodies.g_bob)).toMatchObject({ y: 0, on: -1 });
  });

  it("제한시간에 못 오른 사람은 공동 꼴찌(0점)이고 기록이 없다", async () => {
    const { roomId, alice } = await playing();
    await elapse(roomId); // playing → roundResult
    const result = await (async () => {
      for (;;) {
        const m = await alice.next();
        if (m.t === "result") return m;
      }
    })();
    expect(result).toEqual({
      t: "result",
      ranking: [
        { playerId: "g_alice", rank: 2, value: 0, noRecord: true },
        { playerId: "g_bob", rank: 2, value: 0, noRecord: true },
      ],
      scores: { g_alice: 0, g_bob: 0 },
    });
  });
});

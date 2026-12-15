// M2-8: 로비 시나리오 (입장·강퇴, 정원 초과 거부, 정원을 현재 인원보다 작게 설정 시 거부, DO 재시작 후 복구)
import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import type { RoomHub } from "../RoomHub";
import { ROOM_HUB_NAME } from "../RoomHub";
import type { GameRoom } from "../room/GameRoom";
import { RoomStateSchema, type RoomState } from "../room/context";
import { DEFAULT_SETTINGS, initialState, settingsAllowed } from "../room/lobby";
import { guest, join, newRoom, roomStub, spyMatchLog, spyMetrics, type Client } from "./ws";
import { games } from "@hocade/games";
import { type GameRegistry, selectableGames } from "@hocade/shared";

const ALICE = guest("g_alice", "앨리스");
const BOB = guest("g_bob", "밥");
const CAROL = guest("g_carol", "캐럴");

const seat = (id: string, nickname: string, index: number, connected = true) => ({
  id,
  nickname,
  index,
  connected,
});

/** 방을 만들고 앨리스(방장)·밥을 들여보낸다. 각자 welcome까지 읽고, 앨리스는 밥 입장 patch까지 읽는다 */
async function roomWithAliceAndBob() {
  const room = await newRoom();
  const alice = await join(room.code, room.roomId, ALICE);
  await alice.next();
  const bob = await join(room.code, room.roomId, BOB);
  await bob.next();
  await alice.next();
  return { ...room, alice, bob };
}

const settings = (patch: Partial<typeof DEFAULT_SETTINGS>) => ({
  t: "settings",
  settings: { ...DEFAULT_SETTINGS, ...patch },
});

describe("입장", () => {
  it("첫 입장: 방장이 되고 기본 설정을 받으며, RoomHub 코드 만료가 풀린다", async () => {
    const { code, roomId } = await newRoom();
    const alice = await join(code, roomId, ALICE);
    const welcome = await alice.next();
    expect(welcome).toMatchObject({
      t: "welcome",
      you: "g_alice",
      state: {
        code,
        phase: "lobby",
        hostId: "g_alice",
        players: [seat("g_alice", "앨리스", 0)],
        settings: { capacity: 12, rounds: ["random", "random", "random"], difficulty: "normal" },
      },
    });
    expect(Math.abs((welcome.serverTime as number) - Date.now())).toBeLessThan(5000);
    // 만료는 hello 확인 때 welcome보다 먼저 풀린다 (M7-18)
    const expiresAt = await runInDurableObject(
      env.ROOM_HUB.getByName(ROOM_HUB_NAME),
      (_hub: RoomHub, state) =>
        state.storage.sql.exec("SELECT expires_at FROM rooms WHERE code = ?", code).one()
          .expires_at,
    );
    expect(expiresAt).toBeNull();
  });

  it("두 번째 입장: 새 참가자는 전체 목록, 기존 참가자는 목록 patch를 받는다", async () => {
    const { code, roomId } = await newRoom();
    const alice = await join(code, roomId, ALICE);
    await alice.next();
    const bob = await join(code, roomId, BOB);
    const both = [seat("g_alice", "앨리스", 0), seat("g_bob", "밥", 1)];
    expect(await bob.next()).toMatchObject({
      t: "welcome",
      you: "g_bob",
      state: { hostId: "g_alice", players: both },
    });
    expect(await alice.next()).toEqual({ t: "state", patch: { players: both } });
  });

  it("정원이 차면 다음 입장은 roomFull 후 연결 종료, 기존 참가자에게는 알리지 않는다 (Q32)", async () => {
    const { code, roomId, alice, bob } = await roomWithAliceAndBob();
    alice.send(settings({ capacity: 2 }));
    await alice.next();
    await bob.next();
    const carol = await join(code, roomId, CAROL);
    expect(await carol.next()).toEqual({ t: "error", code: "roomFull" });
    expect(await carol.closed()).toEqual({ code: 1008, reason: "roomFull" });
    alice.send({ t: "ping", c: 1 });
    expect(await alice.next()).toMatchObject({ t: "pong" });
  });

  it("12명까지 들어오고 13번째는 거부된다 (자리 번호 0~11)", async () => {
    const { code, roomId } = await newRoom();
    const clients: Client[] = [];
    for (let i = 0; i < 12; i++) {
      const c = await join(code, roomId, guest(`g_p${i}`));
      expect(await c.message(0)).toMatchObject({ t: "welcome", you: `g_p${i}` });
      clients.push(c);
    }
    const last = (await clients[11]!.message(0)) as { state: { players: { index: number }[] } };
    expect(last.state.players.map((p) => p.index)).toEqual([...Array(12).keys()]);
    const extra = await join(code, roomId, guest("g_extra"));
    expect(await extra.next()).toEqual({ t: "error", code: "roomFull" });
  });
});

describe("settingsAllowed (고를 수 있는 게임, SPEC M10-49)", () => {
  // 지금 등록된 게임은 모두 방에 나와, 구구단을 오늘의 도전 전용·내린 게임으로 바꾼 것을 더해 확인한다.
  // DO는 ctx.games로 같은 selectableGames 결과를 쓴다 (GameRoom.createContext)
  const withOthers: GameRegistry = {
    ...games,
    "daily-only": {
      ...games.gugudan,
      manifest: { ...games.gugudan.manifest, id: "daily-only", modes: ["daily"] },
    },
    retired: {
      ...games.gugudan,
      manifest: { ...games.gugudan.manifest, id: "retired", modes: [] },
    },
  };
  const open = selectableGames(withOthers);
  const base = { capacity: 12, difficulty: "normal", excluded: [] as string[] };

  it("오늘의 도전 전용 게임·내린 게임을 지정하거나 빼기 목록에 넣으면 거부한다", () => {
    for (const id of ["daily-only", "retired"]) {
      expect(settingsAllowed(open, { ...base, rounds: [id] }, 2)).toBe(false);
      expect(settingsAllowed(open, { ...base, rounds: ["random", id] }, 2)).toBe(false);
      expect(settingsAllowed(open, { ...base, rounds: ["random"], excluded: [id] }, 2)).toBe(false);
    }
  });

  it("남은 게임과 random은 그대로 받는다", () => {
    expect(settingsAllowed(open, { ...base, rounds: ["gugudan", "random"] }, 2)).toBe(true);
  });

  it("정원이 현재 인원보다 작으면 거부한다 (순서: 정원 → 게임 → 난이도)", () => {
    expect(settingsAllowed(open, { ...base, capacity: 2, rounds: ["random"] }, 3)).toBe(false);
  });

  it("등록된 게임이 가지지 않은 난이도는 거부한다", () => {
    expect(settingsAllowed(open, { ...base, difficulty: "insane", rounds: ["random"] }, 2)).toBe(
      false,
    );
  });

  it("매우 어려움은 게임이 가지고 있어도 방에서는 거부한다 (오늘의 도전 전용, SPEC Q130)", () => {
    expect(games["block-roll"].manifest.difficulties).toContain("very-hard");
    const veryHard = { ...base, difficulty: "very-hard" };
    expect(settingsAllowed(open, { ...veryHard, rounds: ["block-roll"] }, 2)).toBe(false);
    expect(settingsAllowed(open, { ...veryHard, rounds: ["random"] }, 2)).toBe(false);
    expect(settingsAllowed(open, { ...base, difficulty: "hard", rounds: ["block-roll"] }, 2)).toBe(
      true,
    );
  });

  it("뺀 게임: 등록된 게임은 받고, 없는 게임·방에 없는 게임·random·중복은 거부한다 (M5-74)", () => {
    const with_ = (excluded: string[]) => ({ ...base, rounds: ["random"], excluded });
    expect(settingsAllowed(open, with_(["maze", "gugudan"]), 2)).toBe(true);
    expect(settingsAllowed(open, with_(["no-such-game"]), 2)).toBe(false);
    expect(settingsAllowed(open, with_(["retired"]), 2)).toBe(false);
    expect(settingsAllowed(open, with_(["random"]), 2)).toBe(false);
    expect(settingsAllowed(open, with_(["maze", "maze"]), 2)).toBe(false);
  });

  it("다 빼도 설정으로는 받는다 (시작할 때 막는다, M5-74)", () => {
    expect(
      settingsAllowed(open, { ...base, rounds: ["random"], excluded: Object.keys(open) }, 2),
    ).toBe(true);
  });
});

describe("설정", () => {
  it("방장이 바꾼 설정은 모두에게 patch로 간다", async () => {
    const { alice, bob } = await roomWithAliceAndBob();
    // excluded를 빼고 보내면 빈 목록으로 채워진다 (M5-74 이전 모양)
    const sent = { capacity: 4, rounds: ["gugudan", "random"], difficulty: "normal" };
    const next = { ...sent, excluded: [] };
    alice.send({ t: "settings", settings: sent } as never);
    expect(await alice.next()).toEqual({ t: "state", patch: { settings: next } });
    expect(await bob.next()).toEqual({ t: "state", patch: { settings: next } });
    const withExcluded = { ...sent, excluded: ["maze"] };
    alice.send({ t: "settings", settings: withExcluded });
    expect(await alice.next()).toEqual({ t: "state", patch: { settings: withExcluded } });
    expect(await bob.next()).toEqual({ t: "state", patch: { settings: withExcluded } });
  });

  it("정원을 현재 인원보다 작게 하면 badSettings, 설정은 그대로", async () => {
    const { code, roomId, alice, bob } = await roomWithAliceAndBob();
    const carol = await join(code, roomId, CAROL);
    await carol.next();
    await alice.next();
    await bob.next();
    alice.send(settings({ capacity: 2 }));
    expect(await alice.next()).toEqual({ t: "error", code: "badSettings" });
    alice.send(settings({ capacity: 3 }));
    expect(await alice.next()).toMatchObject({ t: "state", patch: { settings: { capacity: 3 } } });
    expect(await carol.next()).toMatchObject({ t: "state", patch: { settings: { capacity: 3 } } });
  });

  it.each([
    ["등록되지 않은 게임", { rounds: ["no-such-game"] }],
    // 등록된 어느 게임에도 없는 난이도 (구구단이 hard를 쓰므로 hard는 유효하다)
    ["없는 난이도", { difficulty: "nightmare" }],
  ])("%s → badSettings", async (_name, patch) => {
    const { alice } = await roomWithAliceAndBob();
    alice.send(settings(patch));
    expect(await alice.next()).toEqual({ t: "error", code: "badSettings" });
  });

  it("방장이 아니면 설정·강퇴는 notHost", async () => {
    const { alice, bob } = await roomWithAliceAndBob();
    bob.send(settings({ capacity: 3 }));
    expect(await bob.next()).toEqual({ t: "error", code: "notHost" });
    bob.send({ t: "kick", target: "g_alice" });
    expect(await bob.next()).toEqual({ t: "error", code: "notHost" });
    alice.send({ t: "ping", c: 1 });
    expect(await alice.next()).toMatchObject({ t: "pong" });
  });
});

describe("강퇴", () => {
  it("방장이 강퇴하면 대상은 kicked 후 연결 종료, 남은 사람은 목록 patch, 빈 자리 번호는 다시 쓴다", async () => {
    const { code, roomId, alice, bob } = await roomWithAliceAndBob();
    alice.send({ t: "kick", target: "g_bob" });
    expect(await bob.next()).toEqual({ t: "error", code: "kicked" });
    expect(await bob.closed()).toEqual({ code: 1008, reason: "kicked" });
    expect(await alice.next()).toEqual({
      t: "state",
      patch: { players: [seat("g_alice", "앨리스", 0)] },
    });
    const carol = await join(code, roomId, CAROL);
    expect(await carol.next()).toMatchObject({
      state: { players: [seat("g_alice", "앨리스", 0), seat("g_carol", "캐럴", 1)] },
    });
  });

  it("이용 통계: 로비 강퇴·나가기는 자리 빠짐 한 줄씩, 게임·라운드는 비운다 (SPEC M7-2)", async () => {
    const { code, roomId, alice, bob } = await roomWithAliceAndBob();
    const metric = await spyMetrics(roomId);
    const log = await spyMatchLog(roomId);
    alice.send({ t: "kick", target: "g_bob" });
    await bob.closed();
    await alice.next();
    const carol = await join(code, roomId, CAROL);
    await carol.next();
    await alice.next();
    carol.send({ t: "leave" });
    await alice.next();
    expect(metric.mock.calls.map(([m]) => m)).toEqual([
      { event: "seat_left", phase: "lobby", reason: "kick", gameId: "", round: 0, matchId: "" },
      { event: "seat_left", phase: "lobby", reason: "leave", gameId: "", round: 0, matchId: "" },
    ]);
    // 시작하지 않은 판이라 D1 판 기록은 없다 (SPEC M7-21)
    expect(log.playerLeft).not.toHaveBeenCalled();
  });

  it("자기 자신이나 방에 없는 사람은 강퇴하지 않는다", async () => {
    const { alice, bob } = await roomWithAliceAndBob();
    alice.send({ t: "kick", target: "g_alice" });
    alice.send({ t: "kick", target: "g_nobody" });
    alice.send({ t: "ping", c: 1 });
    expect(await alice.next()).toMatchObject({ t: "pong" });
    bob.send({ t: "ping", c: 2 });
    expect(await bob.next()).toMatchObject({ t: "pong", c: 2 });
  });
});

describe("끊김·재접속·중복 접속", () => {
  it("연결이 끊기면 자리는 남고 connected만 꺼지며, 다시 들어오면 같은 자리로 돌아온다", async () => {
    const { code, roomId, alice, bob } = await roomWithAliceAndBob();
    bob.close();
    expect(await alice.next()).toEqual({
      t: "state",
      patch: { players: [seat("g_alice", "앨리스", 0), seat("g_bob", "밥", 1, false)] },
    });
    const again = await join(code, roomId, guest("g_bob", "새밥"));
    expect(await again.next()).toMatchObject({
      t: "welcome",
      state: { players: [seat("g_alice", "앨리스", 0), seat("g_bob", "새밥", 1)] },
    });
  });

  it("다른 기기·나라로 다시 들어오면 판 기록용 접속 정보(clients)가 새 접속 것으로 바뀐다 (SPEC M7-21·M7-22)", async () => {
    const PC =
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
    const IPHONE_KAKAO =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 KAKAOTALK 10.9.0";
    const { code, roomId } = await newRoom();
    const alice = await join(code, roomId, guest("g_alice", "앨리스"));
    await alice.next();
    const bob = await join(code, roomId, guest("g_bob", "밥"), PC, "KR", "ICN");
    await bob.next();
    await alice.next();
    const clients = () =>
      runInDurableObject(
        roomStub(roomId),
        (room: GameRoom) => (room as unknown as { state: RoomState }).state.clients,
      );
    expect((await clients()).g_bob).toEqual({
      device: "pc",
      inApp: "",
      country: "KR",
      colo: "ICN",
    });

    bob.close();
    await alice.next();
    const again = await join(code, roomId, guest("g_bob", "밥"), IPHONE_KAKAO, "JP", "NRT");
    await again.next();
    expect((await clients()).g_bob).toEqual({
      device: "mobile",
      inApp: "kakaotalk",
      country: "JP",
      colo: "NRT",
    });
  });

  it("나라·엣지가 없던 저장분(M7-22·M7-25 배포 전)의 clients는 복구할 때 XX·빈 값이 된다", () => {
    const stored = { ...initialState(), clients: { g_bob: { device: "pc", inApp: "" } } };
    expect(RoomStateSchema.parse(stored).clients).toEqual({
      g_bob: { device: "pc", inApp: "", country: "XX", colo: "" },
    });
  });

  it("같은 참가자가 다른 창에서 들어오면 이전 연결은 replaced 후 종료되고, 자리는 연결된 상태로 남는다 (Q38)", async () => {
    const { code, roomId, alice, bob } = await roomWithAliceAndBob();
    const second = await join(code, roomId, BOB);
    expect(await bob.next()).toEqual({ t: "error", code: "replaced" });
    expect(await bob.closed()).toEqual({ code: 1008, reason: "replaced" });
    expect(await second.next()).toMatchObject({ t: "welcome", you: "g_bob" });
    const both = [seat("g_alice", "앨리스", 0), seat("g_bob", "밥", 1)];
    expect(await alice.next()).toEqual({ t: "state", patch: { players: both } });
    // 이전 연결이 닫혀도 끊김 처리가 되지 않는다
    const carol = await join(code, roomId, CAROL);
    expect(await carol.next()).toMatchObject({
      state: { players: [...both, seat("g_carol", "캐럴", 2)] },
    });
  });
});

describe("저장·복구", () => {
  it("excluded가 없던 저장분(배포 전 방)도 빈 목록으로, playerCount가 없던 경기도 그대로 읽힌다 (M5-74·Q19)", () => {
    const old = initialState();
    const oldSettings: Partial<typeof old.settings> = { ...old.settings };
    delete oldSettings.excluded;
    const parsed = RoomStateSchema.parse({
      ...old,
      phase: "countdown",
      settings: oldSettings,
      match: { round: 2, gameId: "gugudan", seed: 1, played: ["maze", "gugudan"] },
    });
    expect(parsed.settings.excluded).toEqual([]);
    expect(parsed.match?.playerCount).toBeUndefined();
  });

  it("DO가 다시 시작해도 방장·자리·설정이 남고, 연결이 없는 자리는 connected false로 복구된다", async () => {
    const { code, roomId, alice, bob } = await roomWithAliceAndBob();
    alice.send(settings({ capacity: 5 }));
    await alice.next();
    await bob.next();

    const stub = roomStub(roomId);
    await runInDurableObject(stub, (_room: GameRoom, state) => state.abort("restart")).catch(
      () => {},
    );
    await alice.closed();
    await bob.closed();

    const back = await join(code, roomId, ALICE);
    expect(await back.next()).toMatchObject({
      t: "welcome",
      state: {
        code,
        hostId: "g_alice",
        players: [seat("g_alice", "앨리스", 0), seat("g_bob", "밥", 1, false)],
        settings: { capacity: 5 },
      },
    });
  });
});

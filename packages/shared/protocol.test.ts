// M2-1: 프로토콜 스키마가 올바른 메시지는 통과시키고, 잘못된 메시지는 거부하는지 확인한다
import { describe, expect, it } from "vitest";
import {
  INPUT_MAX_PER_MESSAGE,
  PROTOCOL_VERSION,
  ROOM_CODE_ALPHABET,
  normalizeRoomCode,
  parseClientMsg,
  parseServerMsg,
  reactionsOpen,
} from "./protocol";

const raw = (v: unknown) => JSON.stringify(v);

const settings = {
  capacity: 12,
  rounds: ["random", "gugudan", "random"],
  difficulty: "normal",
  excluded: ["maze"],
};
const hello = {
  t: "hello",
  v: PROTOCOL_VERSION,
  ticket: "abc.def",
  client: { platform: "web", build: "2026.11.25" },
};
const view = {
  code: "K7QM",
  phase: "lobby",
  endsAt: null,
  hostId: "g_host",
  players: [{ id: "g_host", nickname: "빠른 수달", index: 0, connected: true }],
  settings,
};

describe("parseClientMsg — 통과", () => {
  it.each([
    ["hello", hello],
    ["settings", { t: "settings", settings }],
    ["start", { t: "start" }],
    ["answer", { t: "answer", round: 1, q: 0, a: 42 }],
    ["input: 틱 2개 묶음", { t: "input", seq: 7, i: [{ move: { x: 1, y: 0 } }, {}] }],
    ["input: 틱 1개", { t: "input", seq: 9, i: [{}] }],
    ["input: 화면에 상대를 그리던 틱(view, 되감기)", { t: "input", seq: 9, i: [{}], view: 120 }],
    [
      "input: lane 닿음 주장 (M5-104)",
      { t: "input", seq: 9, i: [{}, {}, {}], c: [{ k: 2, to: "abc", m: 40 }] },
    ],
    ["ping", { t: "ping", c: 1764000000000 }],
    ["kick", { t: "kick", target: "g_abc-123" }],
    ["leave", { t: "leave" }],
    ["rematch", { t: "rematch" }],
    ["react", { t: "react", e: "laugh" }],
  ])("%s", (_name, msg) => {
    expect(parseClientMsg(raw(msg))).toEqual(msg);
  });

  it("settings에 excluded가 없으면 빈 목록으로 채운다 (M5-74 이전 모양)", () => {
    const old: Partial<typeof settings> = { ...settings };
    delete old.excluded;
    expect(parseClientMsg(raw({ t: "settings", settings: old }))).toEqual({
      t: "settings",
      settings: { ...old, excluded: [] },
    });
  });

  it("모르는 필드는 버리고 통과한다", () => {
    expect(parseClientMsg(raw({ t: "start", extra: 1 }))).toEqual({ t: "start" });
  });
});

describe("parseClientMsg — 거부", () => {
  it.each([
    ["문자열이 아님", { t: "start" }],
    ["숫자", 1],
    ["null", null],
  ])("원문이 %s", (_name, value) => {
    expect(parseClientMsg(value)).toBeNull();
  });

  it.each([
    ["JSON 아님", "{t:start"],
    ["빈 문자열", ""],
    ["배열", "[]"],
  ])("%s", (_name, text) => {
    expect(parseClientMsg(text)).toBeNull();
  });

  it.each([
    ["t 없음", {}],
    ["모르는 t", { t: "chat", text: "hi" }],
    ["서버 메시지 t", { t: "welcome" }],
    ["hello: ticket 없음", { ...hello, ticket: undefined }],
    ["hello: 빈 ticket", { ...hello, ticket: "" }],
    ["hello: v 문자열", { ...hello, v: "1" }],
    ["hello: 모르는 platform", { ...hello, client: { platform: "desktop", build: "1" } }],
    ["settings: 정원 1", { t: "settings", settings: { ...settings, capacity: 1 } }],
    ["settings: 정원 13", { t: "settings", settings: { ...settings, capacity: 13 } }],
    ["settings: 정원 소수", { t: "settings", settings: { ...settings, capacity: 4.5 } }],
    ["settings: 라운드 0개", { t: "settings", settings: { ...settings, rounds: [] } }],
    [
      "settings: 라운드 6개",
      { t: "settings", settings: { ...settings, rounds: Array(6).fill("random") } },
    ],
    [
      "settings: 게임 id 대문자",
      { t: "settings", settings: { ...settings, rounds: ["Poke-Out"] } },
    ],
    ["settings: 난이도 없음", { t: "settings", settings: { capacity: 4, rounds: ["random"] } }],
    [
      "settings: 뺀 게임 id 형식 틀림",
      { t: "settings", settings: { ...settings, excluded: ["Maze!"] } },
    ],
    [
      "settings: 뺀 게임이 배열 아님",
      { t: "settings", settings: { ...settings, excluded: "maze" } },
    ],
    ["answer: round 0", { t: "answer", round: 0, q: 0, a: 1 }],
    ["answer: round 6", { t: "answer", round: 6, q: 0, a: 1 }],
    ["answer: q 음수", { t: "answer", round: 1, q: -1, a: 1 }],
    ["input: seq 음수", { t: "input", seq: -1, i: [{}] }],
    ["input: seq 없음", { t: "input", i: [{}] }],
    ["input: 예전 모양(배열 아님, 프로토콜 1)", { t: "input", seq: 1, i: { move: { x: 1 } } }],
    ["input: 빈 묶음", { t: "input", seq: 1, i: [] }],
    [
      `input: ${INPUT_MAX_PER_MESSAGE}걸음 넘게 묶음`,
      { t: "input", seq: 1, i: Array.from({ length: INPUT_MAX_PER_MESSAGE + 1 }, () => ({})) },
    ],
    ["input: view 음수", { t: "input", seq: 1, i: [{}], view: -1 }],
    [
      "input: 닿음 주장 k가 묶음 밖",
      { t: "input", seq: 1, i: [{}], c: [{ k: 12, to: "a", m: 1 }] },
    ],
    ["input: 닿음 주장 m 소수", { t: "input", seq: 1, i: [{}], c: [{ k: 0, to: "a", m: 1.5 }] }],
    ["input: 닿음 주장 to 형식", { t: "input", seq: 1, i: [{}], c: [{ k: 0, to: "a b", m: 1 }] }],
    ["input: view 정수 아님", { t: "input", seq: 1, i: [{}], view: 1.5 }],
    ["ping: c 문자열", { t: "ping", c: "now" }],
    ["kick: target 빈 문자열", { t: "kick", target: "" }],
    ["kick: target에 공백", { t: "kick", target: "g abc" }],
    ["react: 자유 텍스트", { t: "react", e: "안녕하세요 여러분" }],
    ["react: 목록 밖 이모지", { t: "react", e: "fire" }],
    ["react: 이전 id like (11에서 tease로 바뀜)", { t: "react", e: "like" }],
    ["react: 이전 id clown (11에서 smirk로 바뀜)", { t: "react", e: "clown" }],
  ])("%s", (_name, msg) => {
    expect(parseClientMsg(raw(msg))).toBeNull();
  });
});

describe("parseServerMsg", () => {
  it.each([
    ["welcome", { t: "welcome", you: "g_host", state: view, serverTime: 1764000000000 }],
    ["state (일부만)", { t: "state", patch: { phase: "countdown", endsAt: 1764000005000 } }],
    ["state: 로비 복귀는 endsAt null", { t: "state", patch: { phase: "lobby", endsAt: null } }],
    [
      "round",
      {
        t: "round",
        round: 1,
        gameId: "gugudan",
        gameVersion: 1,
        seed: 123,
        difficulty: "normal",
        endsAt: 1,
      },
    ],
    [
      "round: 경기 시작 인원(players, M5-85)",
      {
        t: "round",
        round: 1,
        gameId: "tile-grab",
        gameVersion: 1,
        seed: 123,
        difficulty: "normal",
        endsAt: 1,
        players: 5,
      },
    ],
    ["board: 공유 판과 ack (M5-85)", { t: "board", round: 1, s: [0, -1, 2], ack: { g_a: 3 } }],
    ["snap", { t: "snap", tick: 3, s: { p: [] } }],
    ["snap: ack(반영된 입력 seq)", { t: "snap", tick: 3, s: {}, ack: { g_a: 5, g_b: 0 } }],
    ["snap: lag(되감는 틱 수)", { t: "snap", tick: 3, s: {}, ack: { g_a: 5 }, lag: { g_a: 4 } }],
    [
      "result",
      { t: "result", ranking: [{ playerId: "g_a", rank: 1, value: 10 }], scores: { g_a: 3 } },
    ],
    [
      "result: 기록(record)이 있는 순위 (10초세기)",
      {
        t: "result",
        ranking: [{ playerId: "g_a", rank: 1, value: 230, record: 9770 }],
        scores: { g_a: 0 },
      },
    ],
    ["pong", { t: "pong", c: 1, s: 2 }],
    ["error", { t: "error", code: "roomFull" }],
    ["upgradeRequired", { t: "upgradeRequired", minBuild: "2" }],
    ["reaction", { t: "reaction", from: "g_a", e: "clap" }],
    ["waiting", { t: "waiting", reason: "matchInProgress" }],
  ])("%s 통과", (_name, msg) => {
    expect(parseServerMsg(raw(msg))).toEqual(msg);
  });

  it.each([
    ["waiting: roomFull (Q32: 대기 아님)", { t: "waiting", reason: "roomFull" }],
    ["error: 모르는 코드", { t: "error", code: "oops" }],
    [
      "welcome: 13명",
      {
        t: "welcome",
        you: "g_a",
        state: { ...view, players: Array(13).fill(view.players[0]) },
        serverTime: 1,
      },
    ],
    ["state: 모르는 phase", { t: "state", patch: { phase: "paused" } }],
    [
      "round: players 13명",
      {
        t: "round",
        round: 1,
        gameId: "tile-grab",
        gameVersion: 1,
        seed: 1,
        difficulty: "normal",
        endsAt: 1,
        players: 13,
      },
    ],
    ["board: ack 없음", { t: "board", round: 1, s: [] }],
    ["board: ack 음수", { t: "board", round: 1, s: [], ack: { g_a: -1 } }],
    ["state: endsAt 문자열", { t: "state", patch: { endsAt: "soon" } }],
    [
      "result: record 문자열",
      {
        t: "result",
        ranking: [{ playerId: "g_a", rank: 1, value: 1, record: "9.77" }],
        scores: {},
      },
    ],
    [
      "result: rank 0",
      { t: "result", ranking: [{ playerId: "g_a", rank: 0, value: 1 }], scores: {} },
    ],
    ["클라이언트 메시지 t", { t: "start" }],
  ])("%s 거부", (_name, msg) => {
    expect(parseServerMsg(raw(msg))).toBeNull();
  });
});

describe("방 코드", () => {
  it("문자는 31자이고 헷갈리는 0·O·1·I·L이 없다", () => {
    expect(ROOM_CODE_ALPHABET).toHaveLength(31);
    expect(new Set(ROOM_CODE_ALPHABET).size).toBe(31);
    for (const c of "0O1IL") expect(ROOM_CODE_ALPHABET).not.toContain(c);
  });

  it.each([
    ["K7QM", "K7QM"],
    ["k7qm", "K7QM"],
    ["  k7qm ", "K7QM"],
  ])("%j → %j", (input, code) => {
    expect(normalizeRoomCode(input)).toBe(code);
  });

  it.each(["", "K7Q", "K7QMM", "K0QM", "KOQM", "K1QM", "KIQM", "KLQM", "K7-M", "한글코드"])(
    "%j 는 거부한다",
    (input) => {
      expect(normalizeRoomCode(input)).toBeNull();
    },
  );
});

describe("reactionsOpen (SPEC Q30, M7-14)", () => {
  it.each([
    ["lobby", true],
    ["countdown", false],
    ["playing", false],
    ["roundResult", true],
    ["final", true],
  ] as const)("%s → %s", (phase, open) => {
    expect(reactionsOpen(phase)).toBe(open);
  });
});

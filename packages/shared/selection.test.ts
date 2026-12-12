// M3-2: 라운드별 게임 결정(지정/무작위, Q14), 인원 min/max 필터, 시작 가능 여부(Q15·Q17), 경기 중 인원 감소(Q19)
import { describe, expect, it } from "vitest";
import { gameModes, type GameMode, type GameModule } from "./game";
import { createRng } from "./rng";
import {
  RANDOM_GAME,
  ROOM_DIFFICULTIES,
  blockedByExclusion,
  blockedRounds,
  difficultyFor,
  fitsPlayers,
  pickRoundGame,
  randomCandidates,
  roomDifficultiesOf,
  selectableGames,
  type GameRegistry,
} from "./selection";

/** 인원 범위만 다른 가짜 게임 (선택에는 manifest.players만 쓰인다) */
function fake(id: string, min: number, max: number, solo?: true): GameModule {
  return { manifest: { id, players: { min, max, solo } }, rules: {} } as unknown as GameModule;
}

const GAMES: GameRegistry = {
  solo: fake("solo", 1, 12), // 1인 가능
  trio: fake("trio", 3, 12), // 3명부터
  duel: fake("duel", 2, 2), // 정확히 2명
};
const R = RANDOM_GAME;

/** 할 수 있는 곳(modes)까지 있는 가짜 게임 (selectableGames는 manifest.modes만 본다). modes가 없으면 방 경기만 */
function fakeWithModes(id: string, modes?: readonly GameMode[]): GameModule {
  return {
    manifest: { id, players: { min: 1, max: 12 }, ...(modes ? { modes } : {}) },
    rules: {},
  } as unknown as GameModule;
}

describe("selectableGames (방 경기에 나오는 게임, SPEC M10-49)", () => {
  const MIXED: GameRegistry = {
    open: fakeWithModes("open"),
    daily: fakeWithModes("daily", ["daily"]),
    both: fakeWithModes("both", ["room", "daily"]),
    gone: fakeWithModes("gone", []),
  };

  it("modes가 없거나 room이 있으면 남고, 오늘의 도전 전용·내린 게임은 빠진다. 등록 순서는 그대로", () => {
    expect(Object.keys(selectableGames(MIXED))).toEqual(["open", "both"]);
  });

  it("modes가 없으면 방 경기만 (gameModes)", () => {
    expect(gameModes({ id: "a" })).toEqual(["room"]);
    expect(gameModes({ id: "a", modes: [] })).toEqual([]);
  });

  it("전부 내리면 빈 목록", () => {
    expect(selectableGames({ gone: fakeWithModes("gone", []) })).toEqual({});
  });

  it("방에 없는 게임을 지정한 라운드는 시작할 수 없다", () => {
    const open = selectableGames(MIXED);
    expect(blockedRounds(["gone", "open"], 2, open)).toEqual([0]);
    expect(blockedRounds(["daily", "both"], 2, open)).toEqual([0]);
  });

  it("무작위 라운드에서 방에 없는 게임은 어떤 시드로도 나오지 않는다", () => {
    const open = selectableGames(MIXED);
    const picked = Array.from({ length: 50 }, (_, seed) =>
      pickRoundGame([R], 0, 2, [], open, createRng(seed)),
    );
    expect(new Set(picked)).toEqual(new Set(["open", "both"]));
  });

  it("내린 게임을 지정해도 무작위로 대체된다 (저장된 옛 방 설정)", () => {
    const open = selectableGames(MIXED);
    for (const id of ["gone", "daily"]) {
      expect(pickRoundGame([id], 0, 2, [], open, createRng(1))).not.toBe(id);
    }
  });
});

describe("fitsPlayers", () => {
  it.each([
    ["trio", 2, false],
    ["trio", 3, true], // min 정확히
    ["trio", 12, true], // max 정확히
    ["trio", 13, false], // max 초과
    ["duel", 1, false],
    ["duel", 2, true],
    ["duel", 3, false],
    ["solo", 1, true],
  ])("%s, %i명 → %s", (id, n, ok) => {
    expect(fitsPlayers(GAMES[id]!, n)).toBe(ok);
  });

  // 눈치 숫자: 혼자 연습 + 3~12명, 2명 불가 (SPEC Q17, M5-63)
  it.each([
    [1, true],
    [2, false],
    [3, true],
    [12, true],
    [13, false],
  ])("players.solo인 3~12명 게임, %i명 → %s", (n, ok) => {
    expect(fitsPlayers(fake("pick", 3, 12, true), n)).toBe(ok);
  });
});

describe("blockedRounds (시작 가능 여부, Q15·Q17)", () => {
  it("지정 게임이 인원과 맞지 않는 라운드 번호(0부터)를 돌려준다", () => {
    expect(blockedRounds(["trio", R, "duel"], 2, GAMES)).toEqual([0]);
    expect(blockedRounds(["trio", R, "duel"], 3, GAMES)).toEqual([2]);
    expect(blockedRounds(["trio", "duel"], 13, GAMES)).toEqual([0, 1]);
  });

  it("모든 라운드가 맞으면 빈 배열 (시작 가능)", () => {
    expect(blockedRounds([R, R, R], 2, GAMES)).toEqual([]);
    expect(blockedRounds(["duel", "solo"], 2, GAMES)).toEqual([]);
  });

  it("1명이면 min 1인 게임만: 지정 2인 게임은 막히고 무작위는 1인 게임이 있어 통과", () => {
    expect(blockedRounds(["duel", R], 1, GAMES)).toEqual([0]);
    // 하나뿐인 1인 게임을 뒤 라운드에 지정하면 무작위 후보가 없어 그 무작위 라운드도 막힌다 (M5-74 Q14 보완)
    expect(blockedRounds(["duel", R, "solo"], 1, GAMES)).toEqual([0, 1]);
  });

  it("1인 후보 게임이 하나도 없으면 무작위 라운드도 시작 불가 (Q17)", () => {
    const noSolo: GameRegistry = { trio: GAMES.trio!, duel: GAMES.duel! };
    expect(blockedRounds([R, R], 1, noSolo)).toEqual([0, 1]);
  });

  it("players.solo 게임: 1명·3명은 지정해도 시작 가능, 2명은 막힌다 (Q17)", () => {
    const pickOnly: GameRegistry = { pick: fake("pick", 3, 12, true), duel: GAMES.duel! };
    expect(blockedRounds(["pick"], 1, pickOnly)).toEqual([]);
    expect(blockedRounds(["pick"], 2, pickOnly)).toEqual([0]);
    expect(blockedRounds(["pick"], 3, pickOnly)).toEqual([]);
  });

  it("players.solo 게임만 1인 후보면 혼자서도 무작위 라운드가 그 게임으로 나온다 (Q17)", () => {
    const pickOnly: GameRegistry = { pick: fake("pick", 3, 12, true), duel: GAMES.duel! };
    expect(blockedRounds([R], 1, pickOnly)).toEqual([]);
    expect(pickRoundGame([R], 0, 1, [], pickOnly, createRng(1))).toBe("pick");
    // 2명이면 pick은 후보가 아니다
    expect(pickRoundGame([R], 0, 2, [], pickOnly, createRng(1))).toBe("duel");
  });

  it("등록되지 않은 게임 id(배포로 빠진 게임)는 시작 불가", () => {
    expect(blockedRounds(["gone", R], 2, GAMES)).toEqual([0]);
  });
});

describe("pickRoundGame", () => {
  const rng = () => createRng(42);

  it("지정 게임은 인원이 맞으면 그대로", () => {
    expect(pickRoundGame(["duel"], 0, 2, ["duel"], GAMES, rng())).toBe("duel");
  });

  it("2명이면 무작위에서 min 3 게임을 빼고 고른다", () => {
    for (let seed = 0; seed < 50; seed++) {
      expect(["solo", "duel"]).toContain(pickRoundGame([R], 0, 2, [], GAMES, createRng(seed)));
    }
  });

  it("1명이면 1인 게임만", () => {
    for (let seed = 0; seed < 20; seed++) {
      expect(pickRoundGame([R], 0, 1, [], GAMES, createRng(seed))).toBe("solo");
    }
  });

  it("무작위는 이번 경기에서 안 나온 게임 중에서, 지정 라운드로 나온 게임도 센다 (Q14)", () => {
    for (let seed = 0; seed < 20; seed++) {
      expect(pickRoundGame([R], 0, 3, ["trio"], GAMES, createRng(seed))).toBe("solo");
    }
  });

  it("후보를 다 쓰면 다시 섞는다: 가장 덜 나온 게임들 중에서 고른다", () => {
    // 3명 후보는 solo·trio. 둘 다 한 번씩 나왔으면 다시 둘 다 후보
    const picks = new Set<string | null>();
    for (let seed = 0; seed < 50; seed++) {
      picks.add(pickRoundGame([R], 0, 3, ["solo", "trio"], GAMES, createRng(seed)));
    }
    expect(picks).toEqual(new Set(["solo", "trio"]));
    // 다시 섞인 뒤 solo가 한 번 더 나왔으면 trio만
    expect(pickRoundGame([R], 0, 3, ["solo", "trio", "solo"], GAMES, rng())).toBe("trio");
  });

  it("다섯 라운드를 무작위로 이어 뽑으면 후보가 모두 한 번씩 나오기 전에는 겹치지 않는다", () => {
    const four: GameRegistry = { ...GAMES, quad: fake("quad", 1, 12) }; // 3명 후보: solo·trio·quad
    const r = rng();
    const played: string[] = [];
    for (let i = 0; i < 5; i++) played.push(pickRoundGame([R], 0, 3, played, four, r)!);
    expect(new Set(played.slice(0, 3))).toEqual(new Set(["solo", "trio", "quad"]));
    expect(played[3]).not.toBe(played[4]);
  });

  it("같은 시드·같은 입력이면 같은 게임 (결정적)", () => {
    const a = pickRoundGame([R], 0, 2, [], GAMES, createRng(7));
    const b = pickRoundGame([R], 0, 2, [], GAMES, createRng(7));
    expect(a).toBe(b);
  });

  it("경기 중 이탈로 지정 게임 인원이 안 맞으면 맞는 게임으로 무작위 대체 (Q19)", () => {
    // trio를 지정했는데 2명이 됨 → solo·duel 중 하나, 이미 나온 duel은 피한다
    expect(pickRoundGame(["trio"], 0, 2, ["duel"], GAMES, rng())).toBe("solo");
  });

  it("등록되지 않은 지정 게임도 무작위로 대체", () => {
    expect(pickRoundGame(["gone"], 0, 1, [], GAMES, rng())).toBe("solo");
  });

  it("인원이 맞는 게임이 없으면 null: 그 라운드는 건너뛴다 (Q19)", () => {
    const noSolo: GameRegistry = { trio: GAMES.trio!, duel: GAMES.duel! };
    expect(pickRoundGame(["trio"], 0, 1, [], noSolo, rng())).toBeNull();
    expect(pickRoundGame([R], 0, 1, [], noSolo, rng())).toBeNull();
  });
});

describe("무작위 후보: 뺀 게임·뒤 라운드 지정 게임 (M5-74, Q14)", () => {
  // 셋 다 1~12명
  const ONE: GameRegistry = {
    a: fake("a", 1, 12),
    b: fake("b", 1, 12),
    c: fake("c", 1, 12),
  };

  it("뺀 게임과 이 라운드 뒤에 지정된 게임은 후보가 아니다. 앞 라운드 지정은 그대로 후보", () => {
    expect(randomCandidates([R, "b"], 0, 2, ONE)).toEqual(["a", "c"]);
    expect(randomCandidates([R, R], 0, 2, ONE, ["c"])).toEqual(["a", "b"]);
    expect(randomCandidates(["b", R], 1, 2, ONE)).toEqual(["a", "b", "c"]);
    expect(randomCandidates([R, "b"], 0, 2, ONE, ["a"])).toEqual(["c"]);
  });

  it("R1 무작위·R2 지정이면 R1에 R2 게임이 어떤 시드로도 나오지 않는다 (뺀 게임과 같은 결과)", () => {
    for (let seed = 0; seed < 300; seed++) {
      expect(pickRoundGame([R, "b"], 0, 2, [], ONE, createRng(seed))).not.toBe("b");
      expect(pickRoundGame([R, "b"], 0, 2, [], ONE, createRng(seed), ["b"])).toBe(
        pickRoundGame([R, "b"], 0, 2, [], ONE, createRng(seed)),
      );
    }
  });

  it("뺀 게임은 무작위로 나오지 않는다", () => {
    for (let seed = 0; seed < 100; seed++) {
      expect(pickRoundGame([R], 0, 2, [], ONE, createRng(seed), ["a", "b"])).toBe("c");
    }
  });

  it("지정 라운드는 뺀 게임이어도 그대로 나온다", () => {
    expect(pickRoundGame(["a"], 0, 2, [], ONE, createRng(1), ["a"])).toBe("a");
    expect(blockedRounds(["a"], 2, ONE, ["a"])).toEqual([]);
  });

  it("지정 게임을 인원 때문에 대체할 때도 뺀 게임·뒤 라운드 지정 게임은 피한다 (Q19)", () => {
    const games: GameRegistry = { ...ONE, trio: fake("trio", 3, 12) };
    for (let seed = 0; seed < 50; seed++) {
      expect(pickRoundGame(["trio", "b"], 0, 2, [], games, createRng(seed), ["a"])).toBe("c");
    }
  });

  it("후보가 없으면 그 무작위 라운드만 막히고, 경기 중이면 null (건너뜀)", () => {
    // c만 남기고 뺐는데 R2가 c → R1은 후보 없음, R2(지정)는 그대로
    expect(blockedRounds([R, "c"], 2, ONE, ["a", "b"])).toEqual([0]);
    expect(pickRoundGame([R, "c"], 0, 2, [], ONE, createRng(1), ["a", "b"])).toBeNull();
    // 전부 빼면 무작위 라운드 모두
    expect(blockedRounds([R, R, "a"], 2, ONE, ["a", "b", "c"])).toEqual([0, 1]);
  });

  it("blockedByExclusion: 인원 때문이 아니라 뺀 게임·뒤 지정 때문에 막힌 무작위 라운드만", () => {
    expect(blockedByExclusion([R, "c"], 2, ONE, ["a", "b"])).toEqual([0]);
    // 지정 게임 인원 불일치는 여기 들지 않는다
    const games: GameRegistry = { ...ONE, trio: fake("trio", 3, 12) };
    expect(blockedByExclusion(["trio", R], 2, games, ["a", "b", "c"])).toEqual([1]);
    // 인원에 맞는 게임 자체가 없으면 인원 문제
    const noSolo: GameRegistry = { trio: games.trio! };
    expect(blockedByExclusion([R], 1, noSolo)).toEqual([]);
  });
});

describe("difficultyFor", () => {
  const game = {
    manifest: { difficulties: ["easy", "normal"], defaultDifficulty: "normal" },
  } as unknown as GameModule;
  it("지원하는 난이도는 그대로, 지원하지 않는 난이도는 그 게임의 기본 난이도로 대체한다 (SPEC Q3)", () => {
    expect(difficultyFor(game, "easy")).toBe("easy");
    expect(difficultyFor(game, "hard")).toBe("normal");
  });
});

describe("방 난이도 (SPEC Q130)", () => {
  it("방에서 고를 수 있는 난이도는 보통·어려움뿐이다", () => {
    expect(ROOM_DIFFICULTIES).toEqual(["normal", "hard"]);
  });

  it("게임 난이도 중 방 난이도만 manifest 순서대로 남긴다 (매우 어려움은 오늘의 도전 전용)", () => {
    expect(roomDifficultiesOf({ difficulties: ["normal", "hard", "very-hard"] })).toEqual([
      "normal",
      "hard",
    ]);
    expect(roomDifficultiesOf({ difficulties: ["normal"] })).toEqual(["normal"]);
    expect(roomDifficultiesOf({ difficulties: ["very-hard"] })).toEqual([]);
  });
});

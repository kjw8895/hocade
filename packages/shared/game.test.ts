import { describe, expect, it } from "vitest";
import { GAME_GROUP, gameGroup, type GameManifest } from "./game";

describe("gameGroup (SPEC M5-84)", () => {
  it("문제열형·판형은 문제 풀이형(solve), 한 무대형·각자 진행형은 실시간형(live)", () => {
    expect(GAME_GROUP).toEqual({
      parallel: "solve",
      board: "solve",
      realtime: "live",
      lane: "live",
    });
  });

  it("매니페스트의 kind로 묶음을 고르고, 매니페스트가 없으면 undefined", () => {
    const of = (kind: GameManifest["kind"]) => gameGroup({ kind } as GameManifest);
    expect([of("parallel"), of("board"), of("realtime"), of("lane")]).toEqual([
      "solve",
      "solve",
      "live",
      "live",
    ]);
    expect(gameGroup(undefined)).toBeUndefined();
  });
});

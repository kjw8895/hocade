// 게임 목록. 서버·웹은 games(manifest + rules), 웹만 scenes(동적 import)를 쓴다.
import type { GameModule } from "@hocade/shared";
import { manifest as pokeOutManifest } from "./poke-out/manifest";
import { rules as pokeOutRules } from "./poke-out/rules";

export const games = {
  "poke-out": { manifest: pokeOutManifest, rules: pokeOutRules },
} satisfies Record<string, GameModule>;

/** 웹 전용: 게임별 코드 분할 (서버 번들에 Phaser가 섞이지 않게 동적 import만) */
export const scenes = {
  "poke-out": () => import("./poke-out/scene"),
};

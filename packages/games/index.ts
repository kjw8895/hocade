// 게임 목록. 서버·웹은 games(manifest + rules), 웹만 scenes(동적 import)를 쓴다.
import type { GameModule, GameScene } from "@hocade/shared";
import { i18n as gugudanI18n } from "./gugudan/i18n";
import { manifest as gugudanManifest } from "./gugudan/manifest";
import { rules as gugudanRules } from "./gugudan/rules";
import { i18n as pokeOutI18n } from "./poke-out/i18n";
import { manifest as pokeOutManifest } from "./poke-out/manifest";
import { rules as pokeOutRules } from "./poke-out/rules";

export const games = {
  gugudan: { manifest: gugudanManifest, rules: gugudanRules },
  "poke-out": { manifest: pokeOutManifest, rules: pokeOutRules },
} satisfies Record<string, GameModule>;

/** 게임 이름 등 문구 (로비 게임 선택 등). 영어·일본어는 M6-2 */
export const texts = {
  gugudan: gugudanI18n,
  "poke-out": pokeOutI18n,
} satisfies Record<keyof typeof games, { ko: { name: string } }>;

/** 웹 전용: 게임별 코드 분할 (서버 번들에 Phaser가 섞이지 않게 동적 import만) */
export const scenes = {
  gugudan: () => import("./gugudan/scene"),
  "poke-out": () => import("./poke-out/scene"),
} satisfies Record<keyof typeof games, () => Promise<{ scene: GameScene }>>;

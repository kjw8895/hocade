// 게임 목록. 서버·웹은 games(manifest + rules), 웹만 scenes(동적 import)를 쓴다.
import type { GameModule, GameScene } from "@hocade/shared";
import { i18n as cubeCountI18n } from "./cube-count/i18n";
import { manifest as cubeCountManifest } from "./cube-count/manifest";
import { rules as cubeCountRules } from "./cube-count/rules";
import { i18n as gugudanI18n } from "./gugudan/i18n";
import { manifest as gugudanManifest } from "./gugudan/manifest";
import { rules as gugudanRules } from "./gugudan/rules";
import { i18n as leftRightI18n } from "./left-right/i18n";
import { manifest as leftRightManifest } from "./left-right/manifest";
import { rules as leftRightRules } from "./left-right/rules";
import { i18n as pokeOutI18n } from "./poke-out/i18n";
import { manifest as pokeOutManifest } from "./poke-out/manifest";
import { rules as pokeOutRules } from "./poke-out/rules";
import { i18n as tenSecondsI18n } from "./ten-seconds/i18n";
import { manifest as tenSecondsManifest } from "./ten-seconds/manifest";
import { rules as tenSecondsRules } from "./ten-seconds/rules";
import { i18n as flagsI18n } from "./flags/i18n";
import { manifest as flagsManifest } from "./flags/manifest";
import { rules as flagsRules } from "./flags/rules";
import { i18n as numberOrderI18n } from "./number-order/i18n";
import { manifest as numberOrderManifest } from "./number-order/manifest";
import { rules as numberOrderRules } from "./number-order/rules";
import { i18n as patienceStairsI18n } from "./patience-stairs/i18n";
import { manifest as patienceStairsManifest } from "./patience-stairs/manifest";
import { rules as patienceStairsRules } from "./patience-stairs/rules";
import { i18n as rockPaperScissorsI18n } from "./rock-paper-scissors/i18n";
import { manifest as rockPaperScissorsManifest } from "./rock-paper-scissors/manifest";
import { rules as rockPaperScissorsRules } from "./rock-paper-scissors/rules";

export const games = {
  gugudan: { manifest: gugudanManifest, rules: gugudanRules },
  "cube-count": { manifest: cubeCountManifest, rules: cubeCountRules },
  "left-right": { manifest: leftRightManifest, rules: leftRightRules },
  "poke-out": { manifest: pokeOutManifest, rules: pokeOutRules },
  "ten-seconds": { manifest: tenSecondsManifest, rules: tenSecondsRules },
  flags: { manifest: flagsManifest, rules: flagsRules },
  "number-order": { manifest: numberOrderManifest, rules: numberOrderRules },
  "patience-stairs": { manifest: patienceStairsManifest, rules: patienceStairsRules },
  "rock-paper-scissors": { manifest: rockPaperScissorsManifest, rules: rockPaperScissorsRules },
} satisfies Record<string, GameModule>;

/**
 * 게임 문구 (로비의 게임 선택, 라운드 시작 전 설명). 영어·일본어는 M6-2.
 * name·goal·howTo는 모든 게임이 가져야 한다 — 라운드 설명 화면이 셋 다 쓴다 (M3-10)
 */
export const texts = {
  gugudan: gugudanI18n,
  "cube-count": cubeCountI18n,
  "left-right": leftRightI18n,
  "poke-out": pokeOutI18n,
  "ten-seconds": tenSecondsI18n,
  flags: flagsI18n,
  "number-order": numberOrderI18n,
  "patience-stairs": patienceStairsI18n,
  "rock-paper-scissors": rockPaperScissorsI18n,
} satisfies Record<
  keyof typeof games,
  Record<"ko" | "en", { name: string; goal: string; howTo: string }>
>;

/** 웹 전용: 게임별 코드 분할 (서버 번들에 Phaser가 섞이지 않게 동적 import만) */
export const scenes = {
  gugudan: () => import("./gugudan/scene"),
  "cube-count": () => import("./cube-count/scene"),
  "left-right": () => import("./left-right/scene"),
  "poke-out": () => import("./poke-out/scene"),
  "ten-seconds": () => import("./ten-seconds/scene"),
  flags: () => import("./flags/scene"),
  "number-order": () => import("./number-order/scene"),
  "patience-stairs": () => import("./patience-stairs/scene"),
  "rock-paper-scissors": () => import("./rock-paper-scissors/scene"),
} satisfies Record<keyof typeof games, () => Promise<{ scene: GameScene }>>;

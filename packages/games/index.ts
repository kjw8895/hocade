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
import { i18n as mazeI18n } from "./maze/i18n";
import { manifest as mazeManifest } from "./maze/manifest";
import { rules as mazeRules } from "./maze/rules";
import { i18n as oddTileI18n } from "./odd-tile/i18n";
import { manifest as oddTileManifest } from "./odd-tile/manifest";
import { rules as oddTileRules } from "./odd-tile/rules";
import { i18n as colorTrapI18n } from "./color-trap/i18n";
import { manifest as colorTrapManifest } from "./color-trap/manifest";
import { rules as colorTrapRules } from "./color-trap/rules";
import { i18n as uniquePickI18n } from "./unique-pick/i18n";
import { manifest as uniquePickManifest } from "./unique-pick/manifest";
import { rules as uniquePickRules } from "./unique-pick/rules";
import { i18n as blockRollI18n } from "./block-roll/i18n";
import { manifest as blockRollManifest } from "./block-roll/manifest";
import { rules as blockRollRules } from "./block-roll/rules";
import { i18n as tileGrabI18n } from "./tile-grab/i18n";
import { manifest as tileGrabManifest } from "./tile-grab/manifest";
import { rules as tileGrabRules } from "./tile-grab/rules";
import { i18n as pipeConnectI18n } from "./pipe-connect/i18n";
import { manifest as pipeConnectManifest } from "./pipe-connect/manifest";
import { rules as pipeConnectRules } from "./pipe-connect/rules";
import { i18n as shapeFitI18n } from "./shape-fit/i18n";
import { manifest as shapeFitManifest } from "./shape-fit/manifest";
import { rules as shapeFitRules } from "./shape-fit/rules";
import { i18n as oneStrokeI18n } from "./one-stroke/i18n";
import { manifest as oneStrokeManifest } from "./one-stroke/manifest";
import { rules as oneStrokeRules } from "./one-stroke/rules";
import { i18n as circleDrawI18n } from "./circle-draw/i18n";
import { manifest as circleDrawManifest } from "./circle-draw/manifest";
import { rules as circleDrawRules } from "./circle-draw/rules";
import { i18n as greenLightI18n } from "./green-light/i18n";
import { manifest as greenLightManifest } from "./green-light/manifest";
import { rules as greenLightRules } from "./green-light/rules";
import { i18n as bombPassI18n } from "./bomb-pass/i18n";
import { manifest as bombPassManifest } from "./bomb-pass/manifest";
import { rules as bombPassRules } from "./bomb-pass/rules";
import { i18n as sprintI18n } from "./sprint/i18n";
import { manifest as sprintManifest } from "./sprint/manifest";
import { rules as sprintRules } from "./sprint/rules";
import { i18n as eyeballI18n } from "./eyeball/i18n";
import { manifest as eyeballManifest } from "./eyeball/manifest";
import { rules as eyeballRules } from "./eyeball/rules";

export const games = {
  gugudan: { manifest: gugudanManifest, rules: gugudanRules },
  "cube-count": { manifest: cubeCountManifest, rules: cubeCountRules },
  "left-right": { manifest: leftRightManifest, rules: leftRightRules },
  "ten-seconds": { manifest: tenSecondsManifest, rules: tenSecondsRules },
  flags: { manifest: flagsManifest, rules: flagsRules },
  "number-order": { manifest: numberOrderManifest, rules: numberOrderRules },
  "patience-stairs": { manifest: patienceStairsManifest, rules: patienceStairsRules },
  "rock-paper-scissors": { manifest: rockPaperScissorsManifest, rules: rockPaperScissorsRules },
  maze: { manifest: mazeManifest, rules: mazeRules },
  "odd-tile": { manifest: oddTileManifest, rules: oddTileRules },
  "color-trap": { manifest: colorTrapManifest, rules: colorTrapRules },
  "unique-pick": { manifest: uniquePickManifest, rules: uniquePickRules },
  "block-roll": { manifest: blockRollManifest, rules: blockRollRules },
  "tile-grab": { manifest: tileGrabManifest, rules: tileGrabRules },
  "pipe-connect": { manifest: pipeConnectManifest, rules: pipeConnectRules },
  "shape-fit": { manifest: shapeFitManifest, rules: shapeFitRules },
  "one-stroke": { manifest: oneStrokeManifest, rules: oneStrokeRules },
  "circle-draw": { manifest: circleDrawManifest, rules: circleDrawRules },
  "green-light": { manifest: greenLightManifest, rules: greenLightRules },
  "bomb-pass": { manifest: bombPassManifest, rules: bombPassRules },
  sprint: { manifest: sprintManifest, rules: sprintRules },
  eyeball: { manifest: eyeballManifest, rules: eyeballRules },
} satisfies Record<string, GameModule>;

/**
 * 게임 문구 (로비의 게임 선택, 라운드 시작 전 설명). 영어·일본어는 M6-2.
 * name·howTo는 모든 게임이 가져야 한다 — 라운드 설명 화면이 둘 다 쓴다 (M3-10).
 * 한 줄 소개는 웹 메시지 `gameAbout.<id>.summary`에 있다 (M6-16)
 */
export const texts = {
  gugudan: gugudanI18n,
  "cube-count": cubeCountI18n,
  "left-right": leftRightI18n,
  "ten-seconds": tenSecondsI18n,
  flags: flagsI18n,
  "number-order": numberOrderI18n,
  "patience-stairs": patienceStairsI18n,
  "rock-paper-scissors": rockPaperScissorsI18n,
  maze: mazeI18n,
  "odd-tile": oddTileI18n,
  "color-trap": colorTrapI18n,
  "unique-pick": uniquePickI18n,
  "block-roll": blockRollI18n,
  "tile-grab": tileGrabI18n,
  "pipe-connect": pipeConnectI18n,
  "shape-fit": shapeFitI18n,
  "one-stroke": oneStrokeI18n,
  "circle-draw": circleDrawI18n,
  "green-light": greenLightI18n,
  "bomb-pass": bombPassI18n,
  sprint: sprintI18n,
  eyeball: eyeballI18n,
} satisfies Record<keyof typeof games, Record<"ko" | "en", { name: string; howTo: string }>>;

/** 웹 전용: 게임별 코드 분할 (서버 번들에 Phaser가 섞이지 않게 동적 import만) */
export const scenes = {
  gugudan: () => import("./gugudan/scene"),
  "cube-count": () => import("./cube-count/scene"),
  "left-right": () => import("./left-right/scene"),
  "ten-seconds": () => import("./ten-seconds/scene"),
  flags: () => import("./flags/scene"),
  "number-order": () => import("./number-order/scene"),
  "patience-stairs": () => import("./patience-stairs/scene"),
  "rock-paper-scissors": () => import("./rock-paper-scissors/scene"),
  maze: () => import("./maze/scene"),
  "odd-tile": () => import("./odd-tile/scene"),
  "color-trap": () => import("./color-trap/scene"),
  "unique-pick": () => import("./unique-pick/scene"),
  "block-roll": () => import("./block-roll/scene"),
  "tile-grab": () => import("./tile-grab/scene"),
  "pipe-connect": () => import("./pipe-connect/scene"),
  "shape-fit": () => import("./shape-fit/scene"),
  "one-stroke": () => import("./one-stroke/scene"),
  "circle-draw": () => import("./circle-draw/scene"),
  "green-light": () => import("./green-light/scene"),
  "bomb-pass": () => import("./bomb-pass/scene"),
  sprint: () => import("./sprint/scene"),
  eyeball: () => import("./eyeball/scene"),
} satisfies Record<keyof typeof games, () => Promise<{ scene: GameScene }>>;

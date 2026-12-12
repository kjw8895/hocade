// 서버·웹 공용 코드 (protocol, rng, game, netcode, scoring, selection, features, locale, testing)
export * from "./protocol";
export * from "./features";
export * from "./nickname";
export * from "./locale";
export { createRng } from "./rng";
export type { Rng } from "./rng";
export type * from "./game";
// game.ts는 타입이 대부분이라 type 재내보내기를 쓴다. 값은 따로 (서버·웹이 같은 카운트다운·결과 길이를 본다)
export {
  GAME_GROUP,
  gameGroup,
  gameModes,
  STAGE_READY_MS,
  COUNT_FROM_MS,
  ROUND_RESULT_MS,
  roundResultMs,
  SOUND_NAMES,
} from "./game";
export * from "./netcode";
export * from "./selection";
export * from "./scoring";
export { PLAYER_COLORS, STICKER, SCENE_UI, contrastRatio } from "./palette";
export type { PlayerColor } from "./palette";

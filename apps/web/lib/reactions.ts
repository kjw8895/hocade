// 이모지 반응 표시 (SPEC Q30). id 목록·횟수 제한·받는 페이즈는 @hocade/shared, 그림 경로는 여기.
// 그림은 시안 C "낙서 손그림"(docs/art/reaction-styles.html)을 옮긴 임시 SVG다. 사용자가 최종 PNG를 주면 파일과 경로만 바꾼다.
// 읽어 주는 이름은 언어마다 달라 messages의 reactions 묶음에 있다
import type { EmojiId } from "@hocade/shared";

export const REACTION_IMAGE: Record<EmojiId, string> = {
  tease: "/reactions/tease.svg",
  laugh: "/reactions/laugh.svg",
  scream: "/reactions/scream.svg",
  cry: "/reactions/cry.svg",
  think: "/reactions/think.svg",
  clap: "/reactions/clap.svg",
  poop: "/reactions/poop.svg",
  smirk: "/reactions/smirk.svg",
};

/** 받은 반응을 화면에 두는 시간 */
export const REACTION_SHOW_MS = 2500;
/** 한 번에 보이는 반응 수. 넘으면 오래된 것부터 뺀다 (12명 × 초당 3회가 몰려도 화면을 덮지 않게) */
export const REACTION_MAX_SHOWN = 12;

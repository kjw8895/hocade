// 이모지 반응 표시 (SPEC Q30). id 목록과 횟수 제한은 @hocade/shared, 화면 글자는 여기.
// 읽어 주는 이름은 언어마다 달라 messages의 reactions 묶음에 있다
import type { EmojiId } from "@hocade/shared";

export const REACTION_GLYPH: Record<EmojiId, string> = {
  like: "👍",
  laugh: "😂",
  scream: "😱",
  cry: "😭",
  think: "🤔",
  clap: "👏",
  poop: "💩",
  clown: "🤡",
};

/** 받은 반응을 화면에 두는 시간 */
export const REACTION_SHOW_MS = 2500;
/** 한 번에 보이는 반응 수. 넘으면 오래된 것부터 뺀다 (12명 × 초당 3회가 몰려도 화면을 덮지 않게) */
export const REACTION_MAX_SHOWN = 12;

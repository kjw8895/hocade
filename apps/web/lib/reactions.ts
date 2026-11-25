// 이모지 반응 표시 (SPEC Q30). id 목록과 횟수 제한은 @hocade/shared, 화면 글자·이름은 여기
import type { EmojiId } from "@hocade/shared";

export const REACTION_EMOJI: Record<EmojiId, { glyph: string; name: string }> = {
  like: { glyph: "👍", name: "좋아요" },
  laugh: { glyph: "😂", name: "웃겨요" },
  scream: { glyph: "😱", name: "깜짝" },
  cry: { glyph: "😭", name: "눈물" },
  think: { glyph: "🤔", name: "고민" },
  clap: { glyph: "👏", name: "박수" },
  poop: { glyph: "💩", name: "똥" },
  clown: { glyph: "🤡", name: "광대" },
};

/** 받은 반응을 화면에 두는 시간 */
export const REACTION_SHOW_MS = 2500;
/** 한 번에 보이는 반응 수. 넘으면 오래된 것부터 뺀다 (12명 × 초당 3회가 몰려도 화면을 덮지 않게) */
export const REACTION_MAX_SHOWN = 12;

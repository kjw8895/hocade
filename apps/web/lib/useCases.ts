// 용도별 소개 페이지 (SPEC M10-18·Q89, coworkers는 M10-45·M10-46·Q117). 상황별 검색어(커피 내기, MT 게임, 수업 레크리에이션,
// games to play on Zoom, games to play with coworkers)를
// 받는 정적 페이지 `/[lang]/for/<slug>`. 문구는 i18n/messages의 useCases.<slug>, 여기에는 주소와 추천 게임 순서만 둔다.
// 두 언어가 같은 목록을 가져야 hreflang으로 짝이 맞는다
import { publicGameIds } from "./gameInfo";

export const USE_CASES = [
  {
    slug: "who-pays",
    games: ["ten-seconds", "rock-paper-scissors", "number-order", "patience-stairs"],
  },
  {
    slug: "party",
    games: ["ten-seconds", "patience-stairs", "maze", "left-right", "rock-paper-scissors"],
  },
  { slug: "classroom", games: ["gugudan", "flags", "cube-count", "number-order"] },
  { slug: "video-call", games: ["ten-seconds", "flags", "cube-count", "rock-paper-scissors"] },
  { slug: "coworkers", games: ["ten-seconds", "color-trap", "odd-tile", "unique-pick"] },
] as const;

export type UseCaseSlug = (typeof USE_CASES)[number]["slug"];

export const USE_CASE_SLUGS: readonly UseCaseSlug[] = USE_CASES.map((u) => u.slug);

export function isUseCaseSlug(value: string): value is UseCaseSlug {
  return (USE_CASE_SLUGS as readonly string[]).includes(value);
}

/** 그 용도의 추천 게임. 숨긴 게임(배포 빌드에서 빠지는 게임)은 소개 페이지가 없으므로 뺀다 */
export function useCaseGames(slug: UseCaseSlug): string[] {
  const shown = new Set(publicGameIds());
  const entry = USE_CASES.find((u) => u.slug === slug)!;
  return entry.games.filter((id) => shown.has(id));
}

/** 그 게임을 추천하는 용도 (USE_CASES 순서). 게임 소개 페이지 "이럴 때 좋아요"의 링크 (SPEC M10-52) */
export function useCasesOf(id: string): UseCaseSlug[] {
  return USE_CASES.filter((u) => (u.games as readonly string[]).includes(id)).map((u) => u.slug);
}

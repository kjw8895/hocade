// M10-18: 용도별 소개 페이지의 목록과 문구
import { describe, expect, it } from "vitest";
import en from "../i18n/messages/en.json";
import ko from "../i18n/messages/ko.json";
import { publicGameIds } from "./gameInfo";
import { indexedPaths } from "./seo";
import { USE_CASES, USE_CASE_SLUGS, useCaseGames, useCasesOf } from "./useCases";

interface UseCaseText {
  label: string;
  title: string;
  description: string;
  heading: string;
  intro: string;
  points: { title: string; body: string }[];
  games: Record<string, string>;
  steps: string[];
  notes: string[];
}

const catalogs = { ko, en };

function textOf(locale: keyof typeof catalogs, slug: string): UseCaseText {
  return (catalogs[locale].useCases as unknown as Record<string, UseCaseText>)[slug]!;
}

/** 문구 안의 글 전부 */
function allText(text: UseCaseText): string[] {
  return [
    text.label,
    text.title,
    text.description,
    text.heading,
    text.intro,
    ...text.points.flatMap((p) => [p.title, p.body]),
    ...Object.values(text.games),
    ...text.steps,
    ...text.notes,
  ];
}

describe("용도별 소개 페이지", () => {
  it("추천 게임은 모두 공개 게임이고 겹치지 않는다", () => {
    const shown = new Set(publicGameIds());
    for (const { slug, games } of USE_CASES) {
      expect({ slug, hidden: games.filter((id) => !shown.has(id)) }).toEqual({ slug, hidden: [] });
      expect(new Set(games).size).toBe(games.length);
      expect(useCaseGames(slug)).toEqual([...games]);
    }
  });

  it("언어마다 추천 게임 이유가 정확히 그 게임들에 있다", () => {
    for (const { slug, games } of USE_CASES) {
      for (const locale of ["ko", "en"] as const) {
        expect({ slug, locale, ids: Object.keys(textOf(locale, slug).games).sort() }).toEqual({
          slug,
          locale,
          ids: [...games].sort(),
        });
      }
    }
  });

  it("단계·알아 둘 점·좋은 점이 비어 있지 않고 언어마다 개수가 같다", () => {
    for (const slug of USE_CASE_SLUGS) {
      const [k, e] = [textOf("ko", slug), textOf("en", slug)];
      for (const key of ["points", "steps", "notes"] as const) {
        expect(k[key].length).toBeGreaterThan(0);
        expect({ slug, key, en: e[key].length }).toEqual({ slug, key, en: k[key].length });
      }
    }
  });

  // CLAUDE.md "화면 문구"(엠대시 금지), RESEARCH·M6-11(음주 표현 금지: 광고 정책), 도박으로 읽히는 표현
  it("엠대시와 음주·벌칙 표현을 쓰지 않는다", () => {
    // 한국어는 낱말 경계가 없어 "술"만 찾으면 "부술"도 걸린다. 술이 들어간 표현을 낱말로 적는다
    const banned =
      /—|술게임|술자리|술 마시|음주|원샷|벌칙|\b(drink\w*|alcohol|beer|shots?|gambl\w*)\b/i;
    for (const slug of USE_CASE_SLUGS) {
      for (const locale of ["ko", "en"] as const) {
        const hits = allText(textOf(locale, slug)).filter((line) => banned.test(line));
        expect({ slug, locale, hits }).toEqual({ slug, locale, hits: [] });
      }
    }
  });

  it("sitemap(색인 목록)에 용도 페이지가 모두 들어간다", () => {
    const paths = indexedPaths();
    for (const slug of USE_CASE_SLUGS) expect(paths).toContain(`/for/${slug}`);
  });
});

describe("useCasesOf (M10-52)", () => {
  it("그 게임을 추천하는 용도를 USE_CASES 순서로 돌려준다", () => {
    expect(useCasesOf("ten-seconds")).toEqual(["who-pays", "party", "video-call", "coworkers"]);
    expect(useCasesOf("gugudan")).toEqual(["classroom"]);
  });

  it("어느 용도에도 없는 게임이나 모르는 id면 빈 목록", () => {
    expect(useCasesOf("block-roll")).toEqual([]);
    expect(useCasesOf("없는-게임")).toEqual([]);
  });

  it("용도 페이지의 추천 게임과 거꾸로 맞는다", () => {
    for (const id of publicGameIds()) {
      for (const slug of useCasesOf(id)) expect(useCaseGames(slug)).toContain(id);
    }
  });
});

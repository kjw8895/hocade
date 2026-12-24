// 메시지 카탈로그 (M6-1): 언어마다 키가 빠지면 화면에 키가 그대로 나오므로 여기서 막는다
import { texts } from "@hocade/games";
import { describe, expect, it } from "vitest";
import en from "../../i18n/messages/en.json";
import ko from "../../i18n/messages/ko.json";
import { publicGameIds } from "../gameInfo";
import { LOCALES } from "./locale";

/** 메시지 묶음. 규칙 본문처럼 줄 목록(배열)도 들어온다 (배열은 키가 "0"·"1"…인 묶음으로 본다) */
type Node = string | { [key: string]: Node } | Node[];
type Tree = { [key: string]: Node };

/** 배열도 { "0": …, "1": … } 로 다룬다 */
function entriesOf(node: Exclude<Node, string>): [string, Node][] {
  return Object.entries(node);
}

function flatten(tree: Exclude<Node, string>, prefix = ""): string[] {
  return entriesOf(tree).flatMap(([key, value]) =>
    typeof value === "string" ? [prefix + key] : flatten(value, `${prefix}${key}.`),
  );
}

/** `{name}` 같은 끼워 넣는 자리. ICU 복수형 `{n, plural, …}`도 같은 자리로 본다 */
function placeholders(text: string): string[] {
  return [...text.matchAll(/\{\s*(\w+)\s*[,}]/g)].map((m) => m[1]!).sort();
}

function values(tree: Exclude<Node, string>, prefix = ""): [string, string][] {
  return entriesOf(tree).flatMap(([key, value]) =>
    typeof value === "string"
      ? ([[prefix + key, value]] as [string, string][])
      : values(value, `${prefix}${key}.`),
  );
}

const catalogs: Record<string, Tree> = { ko, en };

describe("메시지 카탈로그", () => {
  it("언어 목록과 카탈로그 파일이 맞는다", () => {
    expect(Object.keys(catalogs).sort()).toEqual([...LOCALES].sort());
  });

  it("언어마다 키가 모두 같다", () => {
    const base = flatten(ko).sort();
    expect(base.length).toBeGreaterThan(50);
    for (const [locale, catalog] of Object.entries(catalogs)) {
      expect({ locale, keys: flatten(catalog).sort() }).toEqual({ locale, keys: base });
    }
  });

  it("끼워 넣는 자리({count} 등)도 언어마다 같다", () => {
    const base = new Map(values(ko).map(([key, text]) => [key, placeholders(text)]));
    for (const [locale, catalog] of Object.entries(catalogs)) {
      for (const [key, text] of values(catalog)) {
        expect({ locale, key, vars: placeholders(text) }).toEqual({
          locale,
          key,
          vars: base.get(key),
        });
      }
    }
  });

  // M10-52: 소개 페이지의 "잘하는 법"·"이럴 때 좋아요" (SPEC Q146: 3~4줄, 2~3줄). 소개 페이지가 있는 공개 게임 전부.
  // 언어마다 줄 수가 같은지는 위 "키가 모두 같다"가 본다 (배열은 0·1… 키로 펼친다)
  it("공개 게임마다 gameAbout tips 3~4줄, goodFor 2~3줄이 있다", () => {
    for (const [locale, catalog] of Object.entries(catalogs)) {
      const about = catalog.gameAbout as Record<string, { tips?: unknown; goodFor?: unknown }>;
      for (const id of publicGameIds()) {
        const lines = (v: unknown) =>
          Array.isArray(v) && v.every((s) => typeof s === "string" && s.length > 0) ? v.length : 0;
        const tips = lines(about[id]?.tips);
        const goodFor = lines(about[id]?.goodFor);
        expect({
          locale,
          id,
          tips: tips >= 3 && tips <= 4,
          goodFor: goodFor >= 2 && goodFor <= 3,
        }).toEqual({ locale, id, tips: true, goodFor: true });
      }
    }
  });

  // CLAUDE.md "화면 문구"(엠대시 금지), M6-11(음주 표현 금지: 광고 정책). 낱말 목록은 useCases.test.ts와 같다.
  // 게임 소개 글(M10-52)과 서비스 소개 페이지(M10-53)
  it("gameAbout·aboutPage 글에 엠대시와 음주·벌칙 표현을 쓰지 않는다", () => {
    const banned =
      /—|술게임|술자리|술 마시|음주|원샷|벌칙|\b(drink\w*|alcohol|beer|shots?|gambl\w*)\b/i;
    for (const [locale, catalog] of Object.entries(catalogs)) {
      const hits = (["gameAbout", "aboutPage"] as const)
        .flatMap((group) => values(catalog[group] as Tree, `${group}.`))
        .filter(([, text]) => banned.test(text))
        .map(([key]) => key);
      expect({ locale, hits }).toEqual({ locale, hits: [] });
    }
  });

  // M6-16: 라운드 시작 전 설명이 gameAbout.<id>.summary를 쓴다. 숨긴 게임도 경기에는 나오므로 등록된 게임 전부
  it("등록된 게임마다 gameAbout 소개(summary)가 있다", () => {
    for (const [locale, catalog] of Object.entries(catalogs)) {
      const about = catalog.gameAbout as Record<string, { summary?: unknown }>;
      for (const id of Object.keys(texts)) {
        expect({ locale, id, summary: typeof about[id]?.summary }).toEqual({
          locale,
          id,
          summary: "string",
        });
      }
    }
  });
});

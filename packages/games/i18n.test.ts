// M6-2: 게임 문구가 언어마다 같은 키를 갖는지. 빠지면 그 언어 화면에 키가 그대로 나온다
import { describe, expect, it } from "vitest";
import { games, texts } from "./index";

const LOCALES = ["ko", "en"] as const;

/** {이름} 자리 (GameSceneContext.t의 vars) */
function placeholders(text: string): string[] {
  return [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!).sort();
}

describe("게임 i18n", () => {
  it("등록된 게임마다 문구가 있다", () => {
    expect(Object.keys(texts).sort()).toEqual(Object.keys(games).sort());
  });

  it.each(Object.keys(texts))("%s: 언어마다 키가 같고 비어 있지 않다", (id) => {
    const entry = texts[id as keyof typeof texts] as Record<string, Record<string, string>>;
    const base = Object.keys(entry.ko!).sort();
    expect(base).toEqual(expect.arrayContaining(["name", "howTo"]));
    // 난이도 안내(note.<난이도>, M10-26)는 그 게임에 있는 난이도에만 둔다
    const difficulties: readonly string[] = games[id as keyof typeof games].manifest.difficulties;
    for (const key of base.filter((k) => k.startsWith("note."))) {
      expect({ id, key, ok: difficulties.includes(key.slice("note.".length)) }).toEqual({
        id,
        key,
        ok: true,
      });
    }
    // 터치 버튼(A·B)을 그리는 게임은 버튼 이름(touch.<액션>)을 둔다. 스크린리더가 읽는다 (SPEC M5-23)
    const input = games[id as keyof typeof games].manifest.input as {
      actions: readonly string[];
      touchButtons?: false;
    };
    const buttons =
      input.touchButtons === false
        ? []
        : input.actions.filter((a) => a === "action1" || a === "action2");
    expect({ id, touch: base.filter((k) => k.startsWith("touch.")) }).toEqual({
      id,
      touch: buttons.map((a) => `touch.${a}`),
    });
    for (const locale of LOCALES) {
      expect({ id, locale, keys: Object.keys(entry[locale]!).sort() }).toEqual({
        id,
        locale,
        keys: base,
      });
      for (const [key, text] of Object.entries(entry[locale]!)) {
        expect({ id, locale, key, empty: text.trim() === "" }).toEqual({
          id,
          locale,
          key,
          empty: false,
        });
        expect({ id, locale, key, vars: placeholders(text) }).toEqual({
          id,
          locale,
          key,
          vars: placeholders(entry.ko![key]!),
        });
      }
    }
  });
});

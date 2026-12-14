// M2-3: 닉네임 규칙 (SPEC Q29·Q35·Q36)
import { describe, expect, it } from "vitest";
import {
  BANNED_WORDS,
  NICKNAME_MAX_LENGTH,
  NICKNAME_WORDS,
  checkNickname,
  containsBannedWord,
  nicknameLength,
  pickNicknameLocale,
  randomNickname,
  shortNickname,
  type NicknameLocale,
} from "./nickname";

describe("checkNickname — 길이·문자 (Q29)", () => {
  it("앞뒤 공백을 지운 값을 돌려준다", () => {
    expect(checkNickname("  빠른 수달 ")).toEqual({ ok: true, nickname: "빠른 수달" });
  });

  it.each(["", "   ", "\t\n"])("빈 값 %j 은 empty", (input) => {
    expect(checkNickname(input)).toEqual({ ok: false, reason: "empty" });
  });

  it("12자는 통과, 13자는 tooLong", () => {
    expect(NICKNAME_MAX_LENGTH).toBe(12);
    expect(checkNickname("가".repeat(12)).ok).toBe(true);
    expect(checkNickname("가".repeat(13))).toEqual({ ok: false, reason: "tooLong" });
  });

  it("이모지·조합 문자는 보이는 글자 하나로 센다", () => {
    expect(nicknameLength("👨‍👩‍👧‍👦")).toBe(1); // ZWJ 가족 이모지
    expect(nicknameLength("🇰🇷")).toBe(1);
    expect(nicknameLength("é")).toBe(1); // e + 결합 악센트
    expect(checkNickname("👍".repeat(12)).ok).toBe(true);
    expect(checkNickname("👍".repeat(13))).toEqual({ ok: false, reason: "tooLong" });
    expect(checkNickname("👨‍👩‍👧‍👦").ok).toBe(true);
  });

  it.each([
    ["NUL", "a\u0000b"],
    ["가운데 줄바꿈", "a\nb"],
    ["탭", "a\tb"],
    ["DEL", "a\u007Fb"],
    ["줄 구분자", "a\u2028b"],
    ["폭 없는 공백", "a\u200Bb"],
    ["오른쪽→왼쪽 강제", "a\u202Eb"],
    ["BOM", "a\uFEFFb"],
  ])("%s 이 있으면 invalidChars", (_name, input) => {
    expect(checkNickname(input)).toEqual({ ok: false, reason: "invalidChars" });
  });

  it.each(["빠른 수달", "Swift Otter", "はやいカワウソ", "닉_네임-1", "😀 웃음"])(
    "%j 은 통과",
    (input) => {
      expect(checkNickname(input)).toEqual({ ok: true, nickname: input });
    },
  );
});

describe("금칙어 — 단어 전체 일치 (Q35)", () => {
  const banned = ["ugly", "나쁜말"];

  it.each([
    ["그대로", "ugly"],
    ["대문자", "UGLY"],
    ["전각 문자", "ＵＧＬＹ"],
    ["단어 중 하나", "hi ugly"],
    ["기호로 나눈 단어", "x_ugly!"],
    ["공백으로 쪼갠 전체", "ug ly"],
    ["기호로 쪼갠 전체", "u.g.l.y"],
    ["한글", "나쁜말"],
    ["한글 단어 중 하나", "정말 나쁜말"],
  ])("%s: %j 은 금칙어", (_name, input) => {
    expect(containsBannedWord(input, banned)).toBe(true);
    expect(checkNickname(input, banned)).toEqual({ ok: false, reason: "banned" });
  });

  it.each([
    ["앞에 글자를 붙임", "xugly"],
    ["뒤에 글자를 붙임", "uglys"],
    ["한글 단어 안에 포함", "나쁜말투"],
    ["일부만", "ug"],
  ])("%s: %j 은 통과 (부분 일치는 거부하지 않음)", (_name, input) => {
    expect(containsBannedWord(input, banned)).toBe(false);
    expect(checkNickname(input, banned).ok).toBe(true);
  });

  it("목록이 비어 있으면 아무것도 거부하지 않는다", () => {
    expect(containsBannedWord("anything", [])).toBe(false);
  });

  it("기본 목록은 ko·en·ja 세 언어 칸이 있고, 사용자가 M2-15에서 채운다", () => {
    expect(Object.keys(BANNED_WORDS).sort()).toEqual(["en", "ja", "ko"]);
  });
});

describe("무작위 닉네임 (Q36)", () => {
  it.each([
    ["ko-KR", "ko"],
    ["ko", "ko"],
    ["ja-JP", "ja"],
    ["en-US", "en"],
    ["fr-FR", "en"],
    ["zh-CN", "en"],
    [undefined, "en"],
  ] as const)("브라우저 언어 %j → %s", (language, locale) => {
    expect(pickNicknameLocale(language)).toBe(locale);
  });

  it.each(["ko", "en", "ja"] as const)(
    "%s: 모든 형용사 × 동물 조합이 닉네임 규칙을 통과한다",
    (locale) => {
      const { adjectives, animals, join } = NICKNAME_WORDS[locale];
      expect(adjectives.length).toBeGreaterThanOrEqual(16);
      expect(animals.length).toBeGreaterThanOrEqual(16);
      for (const a of adjectives) {
        for (const b of animals) {
          const name = `${a}${join}${b}`;
          expect(name).not.toContain(" "); // 가운데 공백 없이 붙여 쓴다 (Q29)
          expect(checkNickname(name)).toEqual({ ok: true, nickname: name });
        }
      }
    },
  );

  it("random 값에 따라 형용사와 동물을 고른다", () => {
    const seq = [0, 0.999];
    let i = 0;
    const random = () => seq[i++ % seq.length]!;
    expect(randomNickname("ko", random)).toBe("빠른너구리");
    expect(randomNickname("en", () => 0)).toBe("SwiftOtter");
    expect(randomNickname("ja", () => 0)).toBe("はやいカワウソ");
  });

  it("언어마다 단어가 겹치지 않는다", () => {
    for (const locale of ["ko", "en", "ja"] as NicknameLocale[]) {
      const { adjectives, animals } = NICKNAME_WORDS[locale];
      expect(new Set(adjectives).size).toBe(adjectives.length);
      expect(new Set(animals).size).toBe(animals.length);
    }
  });
});

describe("shortNickname — 게임 화면 이름표 (M5-107, Q141)", () => {
  it("6자 이하는 그대로", () => {
    expect(shortNickname("철수")).toBe("철수");
    expect(shortNickname("가나다라마바")).toBe("가나다라마바");
    expect(shortNickname("abcdef")).toBe("abcdef");
  });

  it("7자 이상은 앞 6자 + …", () => {
    expect(shortNickname("가나다라마바사")).toBe("가나다라마바…");
    expect(shortNickname("용감한고양이123456")).toBe("용감한고양이…");
    expect(shortNickname("BraveTiger")).toBe("BraveT…");
  });

  it("이모지·조합 문자는 한 글자로 센다 (nicknameLength와 같은 기준)", () => {
    const family = "👨‍👩‍👧";
    expect(shortNickname(`${family}가나다라마`)).toBe(`${family}가나다라마`);
    expect(shortNickname(`가나다라마${family}바`)).toBe(`가나다라마${family}…`);
  });

  it("max를 넘겨 바꿀 수 있다", () => {
    expect(shortNickname("가나다라", 3)).toBe("가나다…");
  });
});

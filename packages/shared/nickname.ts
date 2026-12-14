// 닉네임 규칙 (SPEC Q29·Q35·Q36). 웹(입력 검사)과 서버(티켓 발급·입장 검사)가 같은 함수를 쓴다

export const NICKNAME_MAX_LENGTH = 12;

export type NicknameLocale = "ko" | "en" | "ja";

export type NicknameCheck =
  | { ok: true; nickname: string }
  | { ok: false; reason: "empty" | "tooLong" | "invalidChars" | "banned" };

/**
 * 금칙어 (언어 구분 없이 모두 검사). 목록은 사용자가 제공한다 (SPEC M2-15).
 * 정규화(NFKC·소문자)한 형태로 적는다
 */
export const BANNED_WORDS: Readonly<Record<NicknameLocale, readonly string[]>> = {
  ko: [],
  en: [],
  ja: [],
};

/** 제어문자, 줄바꿈 구분자, 보이지 않는 폭·방향 제어 문자. ZWJ(U+200D)는 이모지 조합에 필요해 허용 */
const INVALID_CHARS =
  /[\p{Cc}\p{Zl}\p{Zp}\u200B\u200C\u200E\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/u;

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** 화면에 보이는 글자 수 (이모지·조합 문자 하나 = 1) */
export function nicknameLength(text: string): number {
  return Array.from(segmenter.segment(text)).length;
}

/**
 * 게임 화면 이름표용으로 줄인다: 보이는 글자(grapheme)가 max자를 넘으면 앞 max자 + "…" (SPEC M5-107, Q141).
 * 글자 수는 nicknameLength와 같은 기준이다 (이모지·조합 문자 하나 = 1)
 */
export function shortNickname(text: string, max = 6): string {
  const chars = Array.from(segmenter.segment(text), (s) => s.segment);
  return chars.length > max ? `${chars.slice(0, max).join("")}…` : text;
}

function normalizeForBan(text: string): string {
  return text.normalize("NFKC").toLowerCase();
}

/** 정규화 후 공백·기호로 나눈 각 단어, 또는 공백·기호를 뺀 전체가 금칙어와 같으면 true (SPEC Q35) */
export function containsBannedWord(
  text: string,
  banned: Iterable<string> = allBannedWords(),
): boolean {
  const set = new Set(Array.from(banned, normalizeForBan));
  if (set.size === 0) return false;
  const words = normalizeForBan(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  return words.some((w) => set.has(w)) || set.has(words.join(""));
}

function allBannedWords(): string[] {
  return [...BANNED_WORDS.ko, ...BANNED_WORDS.en, ...BANNED_WORDS.ja];
}

/** 앞뒤 공백을 지운 뒤 1~12자, 제어문자 없음, 금칙어 아님을 검사한다 (SPEC Q29) */
export function checkNickname(input: string, banned?: Iterable<string>): NicknameCheck {
  const nickname = input.trim();
  if (nickname.length === 0) return { ok: false, reason: "empty" };
  if (INVALID_CHARS.test(nickname)) return { ok: false, reason: "invalidChars" };
  if (nicknameLength(nickname) > NICKNAME_MAX_LENGTH) return { ok: false, reason: "tooLong" };
  if (containsBannedWord(nickname, banned)) return { ok: false, reason: "banned" };
  return { ok: true, nickname };
}

// ── 무작위 닉네임 ("형용사 + 동물", 공백 없이 붙여 쓴다) ──────────────────────

const WORDS: Record<
  NicknameLocale,
  { adjectives: readonly string[]; animals: readonly string[]; join: string }
> = {
  ko: {
    adjectives: [
      "빠른",
      "느긋한",
      "용감한",
      "졸린",
      "신난",
      "수줍은",
      "배고픈",
      "씩씩한",
      "조용한",
      "엉뚱한",
      "반짝이는",
      "든든한",
      "날쌘",
      "포근한",
      "당당한",
      "명랑한",
    ],
    animals: [
      "수달",
      "판다",
      "펭귄",
      "고양이",
      "강아지",
      "다람쥐",
      "부엉이",
      "고래",
      "여우",
      "토끼",
      "거북이",
      "코알라",
      "햄스터",
      "오리",
      "사슴",
      "너구리",
    ],
    join: "",
  },
  en: {
    // 형용사 5자 + 동물 6자 이하라 어떤 조합도 11자다 (공백 없이 붙여 쓴다)
    adjectives: [
      "Swift",
      "Lazy",
      "Brave",
      "Happy",
      "Shy",
      "Bold",
      "Quiet",
      "Silly",
      "Shiny",
      "Lucky",
      "Quick",
      "Cozy",
      "Proud",
      "Merry",
      "Jolly",
      "Sunny",
    ],
    animals: [
      "Otter",
      "Panda",
      "Cat",
      "Puppy",
      "Owl",
      "Whale",
      "Fox",
      "Rabbit",
      "Turtle",
      "Koala",
      "Duck",
      "Deer",
      "Moose",
      "Tiger",
      "Llama",
      "Seal",
    ],
    join: "",
  },
  ja: {
    adjectives: [
      "はやい",
      "のんびり",
      "ゆうかんな",
      "ねむい",
      "たのしい",
      "てれやの",
      "はらぺこ",
      "げんきな",
      "しずかな",
      "ふしぎな",
      "きらきら",
      "たのもしい",
      "すばやい",
      "ふわふわ",
      "まじめな",
      "ほがらかな",
    ],
    animals: [
      "カワウソ",
      "パンダ",
      "ペンギン",
      "ネコ",
      "コイヌ",
      "リス",
      "フクロウ",
      "クジラ",
      "キツネ",
      "ウサギ",
      "カメ",
      "コアラ",
      "ハムスター",
      "アヒル",
      "シカ",
      "タヌキ",
    ],
    join: "",
  },
};

/** 브라우저 언어(navigator.language)가 ko·ja면 그 언어, 그 밖은 en (SPEC Q36) */
export function pickNicknameLocale(language: string | undefined): NicknameLocale {
  const base = language?.toLowerCase().split("-")[0];
  return base === "ko" || base === "ja" ? base : "en";
}

/** random은 [0, 1) 값을 내는 함수 (기본 Math.random) */
export function randomNickname(locale: NicknameLocale, random: () => number = Math.random): string {
  const { adjectives, animals, join } = WORDS[locale];
  const pick = (list: readonly string[]) => list[Math.floor(random() * list.length)] ?? list[0]!;
  return `${pick(adjectives)}${join}${pick(animals)}`;
}

/** 테스트용: 언어별 단어 목록 */
export const NICKNAME_WORDS = WORDS;

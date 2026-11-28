// 화면 언어 (SPEC Q5·Q61). 정적 내보내기라 서버가 언어를 협상할 수 없어 브라우저에서 고른다.
// 주소에 lang이 있는 페이지는 그 값을 쓰고, 방 화면(/K7QM)처럼 없는 곳은 currentLocale()을 쓴다

export const LOCALES = ["ko", "en"] as const;

export type Locale = (typeof LOCALES)[number];

/** next-intl의 defaultLocale (문구가 빠졌을 때 기준). localePrefix는 always라 주소에는 늘 lang이 붙는다 */
export const DEFAULT_LOCALE: Locale = "ko";

/** 고른 언어를 기억하는 자리. 홈에서 바꾸면 방 화면도 같은 언어가 된다 */
export const LOCALE_KEY = "hocade.lang";

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (LOCALES as readonly string[]).includes(value);
}

/** 사용자가 고른 언어. 고른 적이 없으면 null */
export function storedLocale(): Locale | null {
  try {
    const saved = localStorage.getItem(LOCALE_KEY);
    return isLocale(saved) ? saved : null;
  } catch {
    return null; // 쿠키·저장소를 막아 둔 브라우저
  }
}

export function rememberLocale(locale: Locale): void {
  try {
    localStorage.setItem(LOCALE_KEY, locale);
  } catch {
    // 저장하지 못해도 이번 화면은 그대로 쓴다
  }
}

/** 브라우저 언어. ko면 ko, 그 밖(ja 포함, SPEC Q5)은 en */
export function browserLocale(): Locale {
  if (typeof navigator === "undefined") return DEFAULT_LOCALE;
  const tags = navigator.languages?.length ? navigator.languages : [navigator.language];
  return tags.some((tag) => tag.toLowerCase().startsWith("ko")) ? "ko" : "en";
}

/** 지금 보여 줄 언어: 고른 값 → 브라우저 언어 */
export function currentLocale(): Locale {
  return storedLocale() ?? browserLocale();
}

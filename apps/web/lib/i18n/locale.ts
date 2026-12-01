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

/**
 * 언어 없는 화면(`/`, 방 셸, 404)에서 고를 언어가 기본(ko)과 다르면 문구를 다 바꿀 때까지 `<html>`에 붙여
 * 화면을 가리는 클래스 (SPEC M10-15). 빌드 HTML은 ko로 그려져 있어 그대로 보이면 영어 사용자에게 한국어가 먼저 뜬다.
 * 가리는 CSS는 globals.css, 떼는 곳은 ClientIntlProvider
 */
export const LOCALE_PENDING_CLASS = "locale-pending";

/**
 * 첫 그림 전에 도는 인라인 스크립트. currentLocale()과 같은 순서(저장값 → 브라우저 언어)로 고르고,
 * ko가 아니면 LOCALE_PENDING_CLASS를 단다. 번들을 받기 전에 돌아야 해서 import 없이 문자열로 둔다 —
 * currentLocale과 어긋나지 않는지는 locale.test.ts가 같은 입력으로 비교한다
 */
export const LOCALE_GATE_SCRIPT = `(function(){try{var s=null;try{s=localStorage.getItem(${JSON.stringify(LOCALE_KEY)})}catch(e){}var l=s==="ko"||s==="en"?s:null;if(!l){var t=navigator.languages&&navigator.languages.length?navigator.languages:[navigator.language];l="en";for(var i=0;i<t.length;i++){if(String(t[i]).toLowerCase().indexOf("ko")===0){l="ko";break}}}if(l!==${JSON.stringify(DEFAULT_LOCALE)})document.documentElement.classList.add(${JSON.stringify(LOCALE_PENDING_CLASS)})}catch(e){}})()`;

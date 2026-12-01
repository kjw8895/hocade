// 화면 언어 (SPEC Q5·Q61·Q88). 주소에 lang이 있는 페이지는 그 값을 쓰고, 방 화면(/K7QM)처럼 없는 곳은
// currentLocale()을 쓴다. 고르는 규칙은 Worker의 `/` 이동과 같은 @hocade/shared의 locale.ts다
import {
  FALLBACK_LOCALE,
  isLocale,
  LOCALE_COOKIE,
  LOCALE_COOKIE_MAX_AGE_SEC,
  LOCALES,
  localeFromCookie,
  matchLocale,
  type Locale,
} from "@hocade/shared";

export { isLocale, LOCALES, type Locale };

/** next-intl의 defaultLocale (문구가 빠졌을 때 기준). localePrefix는 always라 주소에는 늘 lang이 붙는다 */
export const DEFAULT_LOCALE: Locale = "ko";

/** 고른 언어를 기억하는 자리. 홈에서 바꾸면 방 화면도 같은 언어가 된다 */
export const LOCALE_KEY = "hocade.lang";

/** 사용자가 고른 언어. 고른 적이 없으면 null */
export function storedLocale(): Locale | null {
  try {
    const saved = localStorage.getItem(LOCALE_KEY);
    return isLocale(saved) ? saved : null;
  } catch {
    return null; // 쿠키·저장소를 막아 둔 브라우저
  }
}

/**
 * 고른 언어를 저장한다. 브라우저 쪽 원본은 localStorage이고, Worker가 `/`에서 볼 수 있게 쿠키에도 적는다 (SPEC M10-16)
 */
export function rememberLocale(locale: Locale): void {
  try {
    localStorage.setItem(LOCALE_KEY, locale);
  } catch {
    // 저장하지 못해도 이번 화면은 그대로 쓴다
  }
  writeLocaleCookie(locale);
}

function writeLocaleCookie(locale: Locale): void {
  try {
    const secure = window.location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${LOCALE_COOKIE}=${locale}; Path=/; Max-Age=${LOCALE_COOKIE_MAX_AGE_SEC}; SameSite=Lax${secure}`;
  } catch {
    // 쿠키를 막아 둔 브라우저. `/`는 브라우저 언어로 간다
  }
}

/**
 * 저장된 언어가 있는데 쿠키가 없거나 다르면 쿠키를 맞춘다. 쿠키를 쓰기 전(M10-16 전)에 언어를 고른 사람도
 * 다음 `/` 방문부터 고른 언어로 가게 한다. 모든 페이지의 GuestInit이 부른다
 */
export function syncLocaleCookie(): void {
  const stored = storedLocale();
  if (!stored) return;
  try {
    if (localeFromCookie(document.cookie) === stored) return;
  } catch {
    return;
  }
  writeLocaleCookie(stored);
}

/** 브라우저 언어: 선호 순서에서 처음 나오는 지원 언어, 없으면 FALLBACK_LOCALE(en) — Worker와 같은 규칙 */
export function browserLocale(): Locale {
  if (typeof navigator === "undefined") return DEFAULT_LOCALE;
  const tags = navigator.languages?.length ? navigator.languages : [navigator.language];
  return matchLocale(tags) ?? FALLBACK_LOCALE;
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
export const LOCALE_GATE_SCRIPT = `(function(){try{var L=${JSON.stringify(LOCALES)};var s=null;try{s=localStorage.getItem(${JSON.stringify(LOCALE_KEY)})}catch(e){}var l=L.indexOf(s)>=0?s:null;if(!l){var t=navigator.languages&&navigator.languages.length?navigator.languages:[navigator.language];for(var i=0;i<t.length&&!l;i++){var p=String(t[i]).trim().toLowerCase().split("-")[0];if(L.indexOf(p)>=0)l=p}if(!l)l=${JSON.stringify(FALLBACK_LOCALE)}}if(l!==${JSON.stringify(DEFAULT_LOCALE)})document.documentElement.classList.add(${JSON.stringify(LOCALE_PENDING_CLASS)})}catch(e){}})()`;

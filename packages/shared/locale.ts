// 화면 언어 고르기 (SPEC Q5·Q61·Q88). Worker(`/` 302)와 브라우저(언어 없는 화면, 첫 그림 전 스크립트)가
// 같은 규칙을 쓴다. 언어를 늘리면 LOCALES만 고친다

export const LOCALES = ["ko", "en"] as const;

export type Locale = (typeof LOCALES)[number];

/** 지원하지 않는 언어만 적은 브라우저에 보여 줄 언어 (예: fr, ja → en) */
export const FALLBACK_LOCALE: Locale = "en";

/** 사용자가 고른 언어를 Worker가 볼 수 있게 담는 쿠키 (SPEC Q88). 브라우저 쪽 원본은 localStorage다 */
export const LOCALE_COOKIE = "hocade_lang";

/** 쿠키 유효 기간: 1년 (SPEC Q88) */
export const LOCALE_COOKIE_MAX_AGE_SEC = 60 * 60 * 24 * 365;

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (LOCALES as readonly string[]).includes(value);
}

/**
 * 언어 태그 목록(선호 순서)에서 처음 나오는 지원 언어. `ko-KR`처럼 지역이 붙어도 앞부분으로 본다.
 * 지원 언어가 하나도 없으면 null
 */
export function matchLocale(tags: readonly string[]): Locale | null {
  for (const tag of tags) {
    const primary = String(tag).trim().toLowerCase().split("-")[0];
    if (isLocale(primary)) return primary;
  }
  return null;
}

/**
 * `Accept-Language` 헤더를 선호 순서(q 높은 순, 같으면 적힌 순)의 태그 목록으로 바꾼다.
 * q=0(거부)과 `*`는 뺀다. 헤더가 없거나 비면 빈 목록
 */
export function parseAcceptLanguage(header: string | null | undefined): string[] {
  if (!header) return [];
  const entries: { tag: string; q: number; index: number }[] = [];
  header.split(",").forEach((part, index) => {
    const [rawTag, ...params] = part.split(";");
    const tag = rawTag?.trim() ?? "";
    if (!tag || tag === "*") return;
    let q = 1;
    for (const param of params) {
      const [key, value] = param.split("=").map((s) => s.trim());
      if (key === "q") {
        const parsed = Number(value);
        q = Number.isFinite(parsed) ? parsed : 0;
      }
    }
    if (q > 0) entries.push({ tag, q, index });
  });
  entries.sort((a, b) => b.q - a.q || a.index - b.index);
  return entries.map((e) => e.tag);
}

/** `Cookie` 헤더에서 고른 언어. 없거나 지원하지 않는 값이면 null */
export function localeFromCookie(header: string | null | undefined): Locale | null {
  if (!header) return null;
  for (const pair of header.split(";")) {
    const eq = pair.indexOf("=");
    if (eq < 0) continue;
    if (pair.slice(0, eq).trim() !== LOCALE_COOKIE) continue;
    const value = pair.slice(eq + 1).trim();
    if (isLocale(value)) return value;
  }
  return null;
}

/**
 * 요청만 보고 언어를 고른다: 고른 언어(쿠키) → 브라우저 언어(`Accept-Language`, 지원 언어가 없으면 FALLBACK_LOCALE).
 * 둘 다 없으면 판단할 수 없어 null. 이때 `/`는 링크 미리보기 봇에만 정적 페이지를 주고 나머지는 FALLBACK_LOCALE로 보낸다 (SPEC Q88·M10-50)
 */
export function negotiateLocale(request: {
  cookie: string | null | undefined;
  acceptLanguage: string | null | undefined;
}): Locale | null {
  const picked = localeFromCookie(request.cookie);
  if (picked) return picked;
  const tags = parseAcceptLanguage(request.acceptLanguage);
  if (tags.length === 0) return null;
  return matchLocale(tags) ?? FALLBACK_LOCALE;
}

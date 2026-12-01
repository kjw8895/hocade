// SPEC M10-16·Q88: Worker와 브라우저가 같이 쓰는 언어 고르기
import { describe, expect, it } from "vitest";
import {
  FALLBACK_LOCALE,
  LOCALE_COOKIE,
  localeFromCookie,
  matchLocale,
  negotiateLocale,
  parseAcceptLanguage,
} from "./locale";

describe("parseAcceptLanguage", () => {
  it("q 높은 순, 같으면 적힌 순", () => {
    expect(parseAcceptLanguage("en-US,en;q=0.9,ko;q=0.95")).toEqual(["en-US", "ko", "en"]);
    expect(parseAcceptLanguage("ko-KR, en-US;q=0.8, en;q=0.8")).toEqual(["ko-KR", "en-US", "en"]);
  });

  it("q=0과 *는 뺀다, 잘못된 q는 0으로 본다", () => {
    expect(parseAcceptLanguage("ko;q=0, en, *;q=0.5")).toEqual(["en"]);
    expect(parseAcceptLanguage("ko;q=abc, en;q=0.1")).toEqual(["en"]);
  });

  it("없거나 비면 빈 목록", () => {
    expect(parseAcceptLanguage(null)).toEqual([]);
    expect(parseAcceptLanguage(undefined)).toEqual([]);
    expect(parseAcceptLanguage("")).toEqual([]);
    expect(parseAcceptLanguage(" , *")).toEqual([]);
  });
});

describe("matchLocale", () => {
  it("선호 순서에서 처음 나오는 지원 언어, 지역·대소문자는 무시", () => {
    expect(matchLocale(["ko-KR", "en-US"])).toBe("ko");
    expect(matchLocale(["en-US", "ko"])).toBe("en");
    expect(matchLocale(["ja-JP", "KO"])).toBe("ko");
    expect(matchLocale(["EN-gb"])).toBe("en");
  });

  it("지원 언어가 없으면 null", () => {
    expect(matchLocale(["ja-JP", "fr"])).toBeNull();
    expect(matchLocale([])).toBeNull();
    expect(matchLocale(["kok"])).toBeNull(); // 콘칸어. 앞부분이 정확히 ko여야 한다
  });
});

describe("localeFromCookie", () => {
  it("언어 쿠키 값을 읽는다", () => {
    expect(localeFromCookie(`${LOCALE_COOKIE}=en`)).toBe("en");
    expect(localeFromCookie(`a=1; ${LOCALE_COOKIE}=ko; b=2`)).toBe("ko");
  });

  it("없거나 지원하지 않는 값이면 null", () => {
    expect(localeFromCookie(null)).toBeNull();
    expect(localeFromCookie("a=1")).toBeNull();
    expect(localeFromCookie(`${LOCALE_COOKIE}=ja`)).toBeNull();
    expect(localeFromCookie(`x${LOCALE_COOKIE}=en`)).toBeNull();
    expect(localeFromCookie(LOCALE_COOKIE)).toBeNull();
  });
});

describe("negotiateLocale", () => {
  it("쿠키가 브라우저 언어보다 먼저다", () => {
    expect(negotiateLocale({ cookie: `${LOCALE_COOKIE}=en`, acceptLanguage: "ko-KR" })).toBe("en");
  });

  it("쿠키가 없거나 잘못됐으면 브라우저 언어", () => {
    expect(negotiateLocale({ cookie: null, acceptLanguage: "ko-KR,en;q=0.5" })).toBe("ko");
    expect(negotiateLocale({ cookie: `${LOCALE_COOKIE}=xx`, acceptLanguage: "en" })).toBe("en");
  });

  it("브라우저 언어에 지원 언어가 없으면 FALLBACK_LOCALE", () => {
    expect(negotiateLocale({ cookie: null, acceptLanguage: "fr-FR,ja;q=0.8" })).toBe(
      FALLBACK_LOCALE,
    );
  });

  it("쿠키도 브라우저 언어도 없으면 판단하지 않는다 (null)", () => {
    expect(negotiateLocale({ cookie: null, acceptLanguage: null })).toBeNull();
    expect(negotiateLocale({ cookie: "a=1", acceptLanguage: "*" })).toBeNull();
  });
});

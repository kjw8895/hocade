// M10-15: 첫 그림 전 인라인 스크립트가 currentLocale()과 같은 언어를 고르는지
// M10-16: 브라우저 언어는 선호 순서의 첫 지원 언어, 고른 언어는 쿠키에도 적는다
import { LOCALE_COOKIE } from "@hocade/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  browserLocale,
  currentLocale,
  LOCALE_GATE_SCRIPT,
  LOCALE_KEY,
  LOCALE_PENDING_CLASS,
  rememberLocale,
  syncLocaleCookie,
} from "./locale";

interface Env {
  stored: string | null | "throw";
  languages: string[];
  language: string;
}

function fakeStorage(stored: Env["stored"]) {
  return {
    getItem: (key: string) => {
      if (stored === "throw") throw new Error("blocked");
      return key === LOCALE_KEY ? stored : null;
    },
  };
}

/** 인라인 스크립트를 돌려 클래스가 붙었는지 */
function runGate(env: Env): boolean {
  const classes = new Set<string>();
  const document = { documentElement: { classList: { add: (c: string) => classes.add(c) } } };
  const navigator = { languages: env.languages, language: env.language };
  new Function("document", "localStorage", "navigator", LOCALE_GATE_SCRIPT)(
    document,
    fakeStorage(env.stored),
    navigator,
  );
  return classes.has(LOCALE_PENDING_CLASS);
}

afterEach(() => vi.unstubAllGlobals());

const cases: Env[] = [
  { stored: null, languages: ["ko-KR", "en-US"], language: "ko-KR" },
  { stored: null, languages: ["en-US", "ko"], language: "en-US" },
  { stored: null, languages: ["en-US"], language: "en-US" },
  { stored: null, languages: ["ja-JP"], language: "ja-JP" },
  { stored: null, languages: ["ja-JP", "ko-KR"], language: "ja-JP" },
  { stored: null, languages: [" EN-gb", "ko"], language: "en-GB" },
  { stored: null, languages: ["kok", "ko"], language: "kok" },
  { stored: null, languages: [], language: "ko" },
  { stored: null, languages: [], language: "fr" },
  { stored: "en", languages: ["ko-KR"], language: "ko-KR" },
  { stored: "ko", languages: ["en-US"], language: "en-US" },
  { stored: "ja", languages: ["en-US"], language: "en-US" },
  { stored: "ja", languages: ["KO"], language: "KO" },
  { stored: "throw", languages: ["en-US"], language: "en-US" },
  { stored: "throw", languages: ["ko-KR"], language: "ko-KR" },
];

describe("LOCALE_GATE_SCRIPT", () => {
  it.each(cases)("저장 $stored · 브라우저 $languages / $language", (env) => {
    vi.stubGlobal("localStorage", fakeStorage(env.stored));
    vi.stubGlobal("navigator", { languages: env.languages, language: env.language });
    const pending = runGate(env);
    // ko면 가리지 않고, 그 밖의 언어면 가린다
    expect({ locale: currentLocale(), pending }).toEqual({
      locale: pending ? "en" : "ko",
      pending,
    });
  });

  it("고를 언어가 ko면 가리지 않고 en이면 가린다", () => {
    expect(runGate({ stored: null, languages: ["ko-KR"], language: "ko-KR" })).toBe(false);
    expect(runGate({ stored: null, languages: ["en-US"], language: "en-US" })).toBe(true);
  });
});

describe("browserLocale", () => {
  it.each([
    [["ko-KR", "en-US"], "ko"],
    [["en-US", "ko"], "en"], // 선호 순서가 먼저 (M10-16 전에는 목록 어디든 ko면 ko였다)
    [["ja-JP", "ko-KR"], "ko"],
    [["fr-FR"], "en"],
  ])("%o → %s", (languages, locale) => {
    vi.stubGlobal("navigator", { languages, language: languages[0] });
    expect(browserLocale()).toBe(locale);
  });
});

/** document.cookie처럼 쓰면 한 쌍씩 쌓이고 읽으면 "이름=값; …"인 가짜 */
function fakeCookies(protocol: "https:" | "http:") {
  const jar = new Map<string, string>();
  const writes: string[] = [];
  const memory = new Map<string, string>();
  vi.stubGlobal("window", { location: { protocol } });
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => memory.get(k) ?? null,
    setItem: (k: string, v: string) => memory.set(k, v),
  });
  vi.stubGlobal("document", {
    get cookie() {
      return [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
    },
    set cookie(line: string) {
      writes.push(line);
      const [pair] = line.split(";");
      const [k, v] = pair!.split("=");
      jar.set(k!, v!);
    },
  });
  return { writes, memory };
}

describe("언어 쿠키", () => {
  it("rememberLocale은 저장소와 쿠키에 같이 적는다 (https는 Secure)", () => {
    const { writes, memory } = fakeCookies("https:");
    rememberLocale("en");
    expect(memory.get(LOCALE_KEY)).toBe("en");
    expect(writes).toEqual([`${LOCALE_COOKIE}=en; Path=/; Max-Age=31536000; SameSite=Lax; Secure`]);
  });

  it("http(로컬 개발)에서는 Secure를 붙이지 않는다", () => {
    const { writes } = fakeCookies("http:");
    rememberLocale("ko");
    expect(writes).toEqual([`${LOCALE_COOKIE}=ko; Path=/; Max-Age=31536000; SameSite=Lax`]);
  });

  it("syncLocaleCookie: 고른 언어가 있고 쿠키가 다를 때만 적는다", () => {
    const { writes, memory } = fakeCookies("https:");
    syncLocaleCookie(); // 고른 적 없음
    expect(writes).toEqual([]);
    memory.set(LOCALE_KEY, "en");
    syncLocaleCookie(); // 쿠키 없음 → 적는다
    syncLocaleCookie(); // 이미 같다 → 그대로
    expect(writes).toHaveLength(1);
    expect(document.cookie).toBe(`${LOCALE_COOKIE}=en`);
  });
});

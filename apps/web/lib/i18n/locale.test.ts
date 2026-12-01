// M10-15: 첫 그림 전 인라인 스크립트가 currentLocale()과 같은 언어를 고르는지
import { afterEach, describe, expect, it, vi } from "vitest";
import { currentLocale, LOCALE_GATE_SCRIPT, LOCALE_KEY, LOCALE_PENDING_CLASS } from "./locale";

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

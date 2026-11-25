// M2-3: 닉네임 기억하기
import { describe, expect, it } from "vitest";
import { NICKNAME_STORAGE_KEY, initialNickname, saveNickname } from "./nickname";

function memoryStorage(initial?: string) {
  const map = new Map<string, string>();
  if (initial !== undefined) map.set(NICKNAME_STORAGE_KEY, initial);
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    map,
  };
}

describe("initialNickname", () => {
  it("저장된 닉네임이 있으면 그것", () => {
    expect(initialNickname(memoryStorage("수달왕"), "ko-KR")).toEqual({
      nickname: "수달왕",
      saved: true,
    });
  });

  it("없으면 브라우저 언어로 무작위 닉네임", () => {
    expect(initialNickname(memoryStorage(), "ko-KR", () => 0)).toEqual({
      nickname: "빠른 수달",
      saved: false,
    });
    expect(initialNickname(memoryStorage(), "ja", () => 0)).toEqual({
      nickname: "はやいカワウソ",
      saved: false,
    });
    expect(initialNickname(memoryStorage(), "de-DE", () => 0)).toEqual({
      nickname: "Swift Otter",
      saved: false,
    });
  });

  it("저장된 값이 규칙에 어긋나면 무작위 닉네임으로 바꾼다", () => {
    expect(initialNickname(memoryStorage("가".repeat(13)), "en", () => 0)).toEqual({
      nickname: "Swift Otter",
      saved: false,
    });
  });
});

describe("saveNickname", () => {
  it("규칙에 맞으면 앞뒤 공백을 지워 저장한다", () => {
    const storage = memoryStorage();
    expect(saveNickname("  수달 ", storage)).toEqual({ ok: true, nickname: "수달" });
    expect(storage.map.get(NICKNAME_STORAGE_KEY)).toBe("수달");
  });

  it("규칙에 어긋나면 저장하지 않는다", () => {
    const storage = memoryStorage("이전값");
    expect(saveNickname("", storage)).toEqual({ ok: false, reason: "empty" });
    expect(storage.map.get(NICKNAME_STORAGE_KEY)).toBe("이전값");
  });
});

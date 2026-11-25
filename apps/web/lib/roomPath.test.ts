// M2-10: 주소에서 방 코드 읽기
import { describe, expect, it } from "vitest";
import { readRoomCode } from "./roomPath";

describe("readRoomCode", () => {
  it.each([
    ["/K7QM", "K7QM"],
    ["/k7qm", "K7QM"],
    ["/K7QM/", "K7QM"],
  ])("%s → %s", (path, code) => {
    expect(readRoomCode(path)).toBe(code);
  });

  it.each(["/", "/room", "/K0QM", "/ABCDE", ""])("%j → null", (path) => {
    expect(readRoomCode(path)).toBeNull();
  });
});

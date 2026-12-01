// M10-25: 효과음·배경음악의 음소거와 음량. 막대는 음소거면 0, 0으로 내리면 음소거
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  isMuted,
  levelOf,
  MUSIC_CHANNEL,
  onChannelChange,
  resetVolumeForTest,
  setLevel,
  setMuted,
  SOUND_CHANNEL,
  volumeOf,
} from "./volume";

function fakeStorage(blocked = false) {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k: string) => {
      if (blocked) throw new Error("blocked");
      return data.get(k) ?? null;
    },
    setItem: (k: string, v: string) => {
      if (blocked) throw new Error("blocked");
      data.set(k, v);
    },
  };
}

beforeEach(() => resetVolumeForTest());
afterEach(() => vi.unstubAllGlobals());

describe("기본값", () => {
  it("저장값이 없으면 효과음 100%, 배경음악 50%, 둘 다 켜짐", () => {
    vi.stubGlobal("localStorage", fakeStorage());
    expect(levelOf(SOUND_CHANNEL)).toBe(1);
    expect(levelOf(MUSIC_CHANNEL)).toBe(0.5);
    expect(isMuted(SOUND_CHANNEL)).toBe(false);
    expect(isMuted(MUSIC_CHANNEL)).toBe(false);
  });

  it("범위를 벗어나거나 숫자가 아닌 저장 음량은 기본값으로 읽는다", () => {
    const storage = fakeStorage();
    vi.stubGlobal("localStorage", storage);
    for (const bad of ["0", "-0.2", "1.5", "abc", ""]) {
      storage.data.set(MUSIC_CHANNEL.volumeKey, bad);
      expect(volumeOf(MUSIC_CHANNEL)).toBe(0.5);
    }
    storage.data.set(MUSIC_CHANNEL.volumeKey, "0.3");
    expect(volumeOf(MUSIC_CHANNEL)).toBe(0.3);
  });

  it("효과음 음소거 자리는 M10-5의 켜고 끄기(hocade.sound)를 그대로 읽는다", () => {
    const storage = fakeStorage();
    storage.data.set("hocade.sound", "off");
    vi.stubGlobal("localStorage", storage);
    expect(isMuted(SOUND_CHANNEL)).toBe(true);
    expect(levelOf(SOUND_CHANNEL)).toBe(0);
  });
});

describe("음소거 버튼과 막대", () => {
  it("음소거하면 막대가 0, 풀면 음소거 전 음량으로 돌아간다", () => {
    const storage = fakeStorage();
    vi.stubGlobal("localStorage", storage);
    setLevel(MUSIC_CHANNEL, 0.7);
    setMuted(MUSIC_CHANNEL, true);
    expect(levelOf(MUSIC_CHANNEL)).toBe(0);
    expect(storage.data.get(MUSIC_CHANNEL.muteKey)).toBe("off");
    setMuted(MUSIC_CHANNEL, false);
    expect(levelOf(MUSIC_CHANNEL)).toBe(0.7);
  });

  it("막대를 0으로 내리면 음소거, 풀면 기본 음량", () => {
    vi.stubGlobal("localStorage", fakeStorage());
    setLevel(MUSIC_CHANNEL, 0.8);
    setLevel(MUSIC_CHANNEL, 0);
    expect(isMuted(MUSIC_CHANNEL)).toBe(true);
    expect(levelOf(MUSIC_CHANNEL)).toBe(0);
    setMuted(MUSIC_CHANNEL, false);
    expect(levelOf(MUSIC_CHANNEL)).toBe(0.5);
  });

  it("음소거 중에 막대를 올리면 음소거가 풀린다", () => {
    vi.stubGlobal("localStorage", fakeStorage());
    setMuted(SOUND_CHANNEL, true);
    setLevel(SOUND_CHANNEL, 0.4);
    expect(isMuted(SOUND_CHANNEL)).toBe(false);
    expect(levelOf(SOUND_CHANNEL)).toBe(0.4);
  });

  it("막대 값은 0~1로 자르고 0.01 단위로 맞춘다", () => {
    vi.stubGlobal("localStorage", fakeStorage());
    setLevel(SOUND_CHANNEL, 1.7);
    expect(levelOf(SOUND_CHANNEL)).toBe(1);
    setLevel(SOUND_CHANNEL, 0.333);
    expect(levelOf(SOUND_CHANNEL)).toBe(0.33);
    setLevel(SOUND_CHANNEL, -1);
    expect(isMuted(SOUND_CHANNEL)).toBe(true);
  });

  it("효과음과 배경음악은 서로 영향을 주지 않는다", () => {
    vi.stubGlobal("localStorage", fakeStorage());
    setMuted(MUSIC_CHANNEL, true);
    setLevel(SOUND_CHANNEL, 0.6);
    expect(levelOf(MUSIC_CHANNEL)).toBe(0);
    expect(levelOf(SOUND_CHANNEL)).toBe(0.6);
  });

  it("저장소를 막아 둔 브라우저도 이번 화면에서는 바꾼 대로 읽힌다", () => {
    vi.stubGlobal("localStorage", fakeStorage(true));
    expect(() => setMuted(MUSIC_CHANNEL, true)).not.toThrow();
    expect(isMuted(MUSIC_CHANNEL)).toBe(true);
  });

  it("바꿀 때마다 바뀐 쪽을 알린다", () => {
    vi.stubGlobal("localStorage", fakeStorage());
    const seen: string[] = [];
    const off = onChannelChange((c) => seen.push(c.id));
    setMuted(SOUND_CHANNEL, true);
    setLevel(MUSIC_CHANNEL, 0.2);
    off();
    setLevel(MUSIC_CHANNEL, 0.3);
    expect(seen).toEqual(["sound", "music"]);
  });
});

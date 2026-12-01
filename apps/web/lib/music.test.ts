// M10-24: 배경음악 곡(음표 문자열)과 트는 곳 판단(화면이 원함 · 음소거 아님 · 탭이 보임 · 사용자 동작 뒤)
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { compile, LOBBY_SONG, midi, resetMusicForTest, wantMusic, type Song } from "./music";
import { resetSoundForTest } from "./sound";
import { MUSIC_CHANNEL, setLevel, setMuted } from "./volume";

const song = (pattern: string, bars = 1): Song => ({
  id: "t",
  bpm: 120,
  bars,
  tracks: [{ inst: "marimba", div: 2, pattern }],
});

describe("음표 문자열", () => {
  it("음 이름을 MIDI 번호로 바꾼다 (C4 = 60, 올림·내림, 음이 아니면 null)", () => {
    expect(midi("C4")).toBe(60);
    expect(midi("A4")).toBe(69);
    expect(midi("F#5")).toBe(78);
    expect(midi("Bb3")).toBe(58);
    expect(midi("k")).toBeNull();
    expect(midi("H4")).toBeNull();
  });

  it("끌기(-)는 앞 음 길이를 늘리고, 쉼 뒤의 끌기는 무시한다", () => {
    expect(compile(song("C4 - - . - E4+G4 k ."))).toEqual([
      { step: 0, len: 6, hits: [60], track: 0 },
      { step: 10, len: 2, hits: [64, 67], track: 0 },
      { step: 12, len: 2, hits: ["k"], track: 0 },
    ]);
  });

  it("칸 수가 마디 수와 맞지 않으면, 모르는 토큰이 있으면 던진다", () => {
    expect(() => compile(song("C4 D4"))).toThrow(/칸 2개, 8개여야/);
    expect(() => compile(song("C4 . . . . . . X9"))).toThrow(/모르는 토큰 "X9"/);
  });
});

describe("통통 대기실 (Q93)", () => {
  it("모든 트랙이 칸 수가 맞고 소리를 내며, 사건이 곡 안에 있다", () => {
    const events = compile(LOBBY_SONG);
    const total = LOBBY_SONG.bars * 16;
    for (const ev of events) {
      expect(ev.step).toBeGreaterThanOrEqual(0);
      expect(ev.step + ev.len).toBeLessThanOrEqual(total);
    }
    expect(new Set(events.map((e) => e.track)).size).toBe(LOBBY_SONG.tracks.length);
  });

  it("120bpm 8마디 = 16초마다 되풀이한다", () => {
    expect((LOBBY_SONG.bars * 4 * 60) / LOBBY_SONG.bpm).toBe(16);
  });
});

// ── 트는 곳 ──────────────────────────────────────────

/** addEventListener·dispatch만 있는 이벤트 대상 */
function target<T extends object>(extra: T) {
  const map = new Map<string, Set<() => void>>();
  return Object.assign(extra, {
    addEventListener: (type: string, fn: () => void) => {
      if (!map.has(type)) map.set(type, new Set());
      map.get(type)!.add(fn);
    },
    removeEventListener: (type: string, fn: () => void) => map.get(type)?.delete(fn),
    dispatch: (type: string) => {
      for (const fn of map.get(type) ?? []) fn();
    },
  });
}

/** AudioContext 대역: 곡을 몇 번 틀었는지(compressors)와 잦아들게 한 수(fades) */
function fakeAudio() {
  const counts = { compressors: 0, oscillators: 0, fades: 0 };
  const param = () => ({
    value: 1,
    setValueAtTime() {},
    exponentialRampToValueAtTime() {},
    linearRampToValueAtTime() {},
    cancelScheduledValues() {
      counts.fades++;
    },
  });
  const node = () => ({ connect: (n: unknown) => n, disconnect() {} });
  class FakeContext {
    state = "running";
    currentTime = 0;
    sampleRate = 8;
    destination = {};
    resume() {
      return Promise.resolve();
    }
    createGain() {
      return { ...node(), gain: param() };
    }
    createDynamicsCompressor() {
      counts.compressors++;
      return node();
    }
    createOscillator() {
      counts.oscillators++;
      return { ...node(), type: "", frequency: param(), start() {}, stop() {} };
    }
    createBiquadFilter() {
      return { ...node(), type: "", frequency: param() };
    }
    createBuffer() {
      return { getChannelData: () => new Float32Array(8) };
    }
    createBufferSource() {
      return { ...node(), buffer: null, start() {}, stop() {} };
    }
  }
  return { counts, AudioContext: FakeContext };
}

// 음악 모듈은 처음 원할 때 한 번만 window·document에 귀를 붙이므로 대역은 파일 내내 같은 것을 쓴다
const audio = fakeAudio();
const win = target({ AudioContext: audio.AudioContext });
const doc = target({
  visibilityState: "visible",
  documentElement: { dataset: {} as DOMStringMap },
});
const nav = { userActivation: { hasBeenActive: true } };
const music = () => doc.documentElement.dataset.music;

describe("트는 곳 (M10-24)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("window", win);
    vi.stubGlobal("document", doc);
    vi.stubGlobal("navigator", nav);
    vi.stubGlobal("localStorage", { getItem: () => null, setItem() {} });
    resetSoundForTest();
    resetMusicForTest();
    doc.visibilityState = "visible";
    nav.userActivation.hasBeenActive = true;
    Object.assign(audio.counts, { compressors: 0, oscillators: 0, fades: 0 });
  });
  afterEach(() => {
    resetMusicForTest();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("화면이 원하면 틀고, 거두면 잦아들며 멈춘다", () => {
    const release = wantMusic();
    vi.advanceTimersByTime(0);
    expect(music()).toBe("on");
    expect(audio.counts.compressors).toBe(1);
    expect(audio.counts.oscillators).toBeGreaterThan(0);

    release();
    vi.advanceTimersByTime(0);
    expect(music()).toBe("off");
    expect(audio.counts.fades).toBeGreaterThan(0);
  });

  it("화면이 바뀌며 거두고 바로 다시 원하면(최종 결과 → 로비) 끊지 않고 이어 튼다", () => {
    const fromResult = wantMusic();
    vi.advanceTimersByTime(0);
    fromResult();
    const lobby = wantMusic();
    vi.advanceTimersByTime(0);
    expect(music()).toBe("on");
    expect(audio.counts.compressors).toBe(1);
    lobby();
  });

  it("음소거면 틀지 않고, 트는 중에 음소거하면 바로 그치며, 풀면 다시 튼다", () => {
    setMuted(MUSIC_CHANNEL, true);
    const release = wantMusic();
    vi.advanceTimersByTime(0);
    expect(music()).toBe("off");
    expect(audio.counts.compressors).toBe(0);

    setMuted(MUSIC_CHANNEL, false);
    expect(music()).toBe("on");
    // 막대를 0으로 내리는 것도 음소거다
    setLevel(MUSIC_CHANNEL, 0);
    expect(music()).toBe("off");
    release();
  });

  it("사용자가 아직 누르지 않았으면 기다렸다가 첫 동작에 튼다 (홈)", () => {
    nav.userActivation.hasBeenActive = false;
    const release = wantMusic();
    vi.advanceTimersByTime(0);
    expect(music()).toBe("off");
    win.dispatch("pointerdown");
    expect(music()).toBe("on");
    release();
  });

  it("탭이 뒤로 가면 멈추고 돌아오면 다시 튼다", () => {
    const release = wantMusic();
    vi.advanceTimersByTime(0);
    doc.visibilityState = "hidden";
    doc.dispatch("visibilitychange");
    vi.advanceTimersByTime(0);
    expect(music()).toBe("off");
    doc.visibilityState = "visible";
    doc.dispatch("visibilitychange");
    vi.advanceTimersByTime(0);
    expect(music()).toBe("on");
    release();
  });
});

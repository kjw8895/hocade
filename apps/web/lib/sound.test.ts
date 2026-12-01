// M10-5: 효과음 값과 켜고 끄기 저장. M10-21: 배경 소리(두근두근)
import { SOUND_NAMES } from "@hocade/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  playBed,
  playSound,
  recipeDuration,
  resetSoundForTest,
  setSoundEnabled,
  SOUND_KEY,
  soundEnabled,
  SOUNDS,
} from "./sound";
import { setLevel, SOUND_CHANNEL } from "./volume";

/** localStorage 대역. blocked면 읽기·쓰기가 모두 던진다 (저장소를 막아 둔 브라우저) */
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

/** AudioContext 대역: 만든 수와 발진기 수, 배경 소리를 잦아들게 한 수(fades)를 센다 */
function fakeAudio() {
  const counts = { contexts: 0, oscillators: 0, fades: 0 };
  const param = () => ({
    value: 1,
    setValueAtTime() {},
    exponentialRampToValueAtTime() {},
    linearRampToValueAtTime() {},
    cancelScheduledValues() {
      counts.fades++;
    },
  });
  class FakeContext {
    state = "running";
    currentTime = 0;
    destination = {};
    constructor() {
      counts.contexts++;
    }
    resume() {
      return Promise.resolve();
    }
    createOscillator() {
      counts.oscillators++;
      return { type: "", frequency: param(), connect: (n: unknown) => n, start() {}, stop() {} };
    }
    createGain() {
      return { gain: param(), connect: (n: unknown) => n, disconnect() {} };
    }
  }
  return { counts, AudioContext: FakeContext };
}

beforeEach(() => resetSoundForTest());
afterEach(() => vi.unstubAllGlobals());

describe("SOUNDS", () => {
  it.each(SOUND_NAMES.map((name) => ({ name })))(
    "$name: 들리는 범위의 음표이고 1.5초 안에 끝난다",
    ({ name }) => {
      const recipe = SOUNDS[name];
      expect(recipe.length).toBeGreaterThan(0);
      for (const tone of recipe) {
        expect(tone.at).toBeGreaterThanOrEqual(0);
        expect(tone.dur).toBeGreaterThan(0);
        // exponentialRamp는 0을 받지 않는다: 주파수·크기가 모두 양수여야 한다
        for (const freq of [tone.freq, tone.to ?? tone.freq]) {
          expect(freq).toBeGreaterThanOrEqual(60);
          expect(freq).toBeLessThanOrEqual(4000);
        }
        expect(tone.gain ?? 1).toBeGreaterThan(0);
        expect(tone.gain ?? 1).toBeLessThanOrEqual(1);
      }
      expect(recipeDuration(recipe)).toBeLessThanOrEqual(1.5);
    },
  );

  it("카운트다운 틱은 1초 간격 안에 끝난다", () => {
    expect(recipeDuration(SOUNDS.tick)).toBeLessThan(0.2);
  });
});

describe("켜고 끄기", () => {
  it("기본은 켜짐이고, 끈 것을 기억한다", () => {
    const storage = fakeStorage();
    vi.stubGlobal("localStorage", storage);
    expect(soundEnabled()).toBe(true);
    setSoundEnabled(false);
    expect(storage.data.get(SOUND_KEY)).toBe("off");
    expect(soundEnabled()).toBe(false);
    setSoundEnabled(true);
    expect(storage.data.get(SOUND_KEY)).toBe("on");
    expect(soundEnabled()).toBe(true);
  });

  it("저장소를 막아 둔 브라우저는 켜짐으로 보고 던지지 않는다", () => {
    vi.stubGlobal("localStorage", fakeStorage(true));
    expect(soundEnabled()).toBe(true);
    expect(() => setSoundEnabled(false)).not.toThrow();
  });

  it("끄면 소리를 하나도 만들지 않고, 켜면 음표 수만큼 만든다", () => {
    const audio = fakeAudio();
    vi.stubGlobal("window", { AudioContext: audio.AudioContext });
    vi.stubGlobal("localStorage", fakeStorage());

    setSoundEnabled(false);
    for (const name of SOUND_NAMES) playSound(name);
    expect(audio.counts).toEqual({ contexts: 0, oscillators: 0, fades: 0 });

    setSoundEnabled(true);
    playSound("correct");
    expect(audio.counts).toEqual({ contexts: 1, oscillators: SOUNDS.correct.length, fades: 0 });
  });
});

describe("배경 소리 (M10-21)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("localStorage", fakeStorage());
  });
  afterEach(() => vi.useRealTimers());

  /** 두근두근 한 번 = "두"·"근" 두 박 × (낮은 음 + 배음) = 발진기 4개 */
  const PER_BEAT = 4;

  it("꺼져 있으면 아무것도 만들지 않고, 멈춤 함수는 불러도 된다", () => {
    const audio = fakeAudio();
    vi.stubGlobal("window", { AudioContext: audio.AudioContext });
    setSoundEnabled(false);
    const stop = playBed("heartbeat", 15);
    expect(() => stop()).not.toThrow();
    expect(audio.counts).toEqual({ contexts: 0, oscillators: 0, fades: 0 });
  });

  it("남은 시간이 0 이하면 깔지 않는다 (제한시간이 지난 뒤 씬이 만들어진 경우)", () => {
    const audio = fakeAudio();
    vi.stubGlobal("window", { AudioContext: audio.AudioContext });
    playBed("heartbeat", 0);
    playBed("heartbeat", -1);
    expect(audio.counts.oscillators).toBe(0);
  });

  it("2.8초마다 일정하게 뛴다: 15초 동안 0·2.8·5.6·8.4·11.2·14.0초에 6번 (Q92)", () => {
    const audio = fakeAudio();
    vi.stubGlobal("window", { AudioContext: audio.AudioContext });
    playBed("heartbeat", 15);
    expect(audio.counts.oscillators).toBe(6 * PER_BEAT);
  });

  it("멈춤 함수는 한 번만 잦아들게 한다", () => {
    const audio = fakeAudio();
    vi.stubGlobal("window", { AudioContext: audio.AudioContext });
    const stop = playBed("heartbeat", 15);
    stop();
    stop();
    expect(audio.counts.fades).toBe(1);
  });

  it("깔린 뒤에 소리를 끄면 바로 그친다", () => {
    const audio = fakeAudio();
    vi.stubGlobal("window", { AudioContext: audio.AudioContext });
    const stop = playBed("heartbeat", 15);
    setSoundEnabled(false);
    expect(audio.counts.fades).toBe(1);
    // 씬이 나중에 멈춤 함수를 불러도 다시 하지 않는다
    stop();
    expect(audio.counts.fades).toBe(1);
  });

  it("설정 창에서 효과음 막대를 0으로 내려도 바로 그친다 (M10-25)", () => {
    const audio = fakeAudio();
    vi.stubGlobal("window", { AudioContext: audio.AudioContext });
    vi.stubGlobal("localStorage", fakeStorage());
    playBed("heartbeat", 15);
    setLevel(SOUND_CHANNEL, 0);
    expect(soundEnabled()).toBe(false);
    expect(audio.counts.fades).toBe(1);
  });

  it("제한시간이 지나 저절로 끝난 소리는 끌 때 건드리지 않는다", () => {
    const audio = fakeAudio();
    vi.stubGlobal("window", { AudioContext: audio.AudioContext });
    playBed("heartbeat", 15);
    vi.advanceTimersByTime(15_300);
    setSoundEnabled(false);
    expect(audio.counts.fades).toBe(0);
  });
});

// 효과음 (SPEC M10-5·M10-20, ARCHITECTURE §5.4). 소리 파일 없이 Web Audio 발진기로 그 자리에서 만든다 — 새 의존성·라이선스가 없다 (Q84).
// 소리 하나 = 음표(Tone) 몇 개. 음표마다 발진기 하나를 짧게 울리고 소리 크기를 빠르게 줄여 끝낸다.
// 씬은 GameSceneContext.sound로 정답·오답을, 방 화면은 페이즈에 맞춰 나머지를 낸다.
// 음소거·음량은 설정 창이 바꾸고 브라우저에 남는다 (lib/volume.ts, M10-25). 음소거면 AudioContext도 만들지 않는다.
// 10초세기 플레이 중에는 배경 소리(두근두근, playBed)를 깐다 (M10-21).
// 청취 페이지: app/(shell)/dev/sound
import type { BedName, SoundName } from "@hocade/shared";
import {
  isMuted,
  onChannelChange,
  resetVolumeForTest,
  setMuted,
  SOUND_CHANNEL,
  volumeOf,
} from "./volume";

export type { BedName, SoundName };

/** 음표 하나 */
export interface Tone {
  /** 소리 시작부터 이 음표가 시작할 때까지 (초) */
  at: number;
  /** 길이 (초) */
  dur: number;
  /** 시작 주파수 (Hz) */
  freq: number;
  /** 있으면 길이 동안 이 주파수까지 미끄러진다 (Hz) */
  to?: number;
  wave: OscillatorType;
  /** 상대 크기 0~1. 없으면 1 */
  gain?: number;
}

export type Recipe = readonly Tone[];

/** 음 이름 → 주파수 (평균율, A4 = 440Hz) */
const NOTE = {
  C5: 523.25,
  E5: 659.25,
  G5: 783.99,
  A5: 880,
  C6: 1046.5,
  E6: 1318.51,
  G6: 1567.98,
} as const;

/** 같은 파형으로 음을 차례로 잇는다. 마지막 음은 last초로 길게 */
function melody(
  wave: OscillatorType,
  freqs: readonly number[],
  step: number,
  last: number,
): Tone[] {
  return freqs.map((freq, i) => ({
    at: i * step,
    dur: i === freqs.length - 1 ? last : step,
    freq,
    wave,
  }));
}

/**
 * 소리 7개 (Q84: 청취 후보 A "부드러운 톤"으로 확정, 2026-12-01). 사인·삼각파라 소리 끝이 둥글다 —
 * 둥근 캐릭터·스티커 테두리·부푼 버튼(docs/ART.md)과 결이 같고, 20초에 수십 번 울려도 덜 거슬린다
 */
export const SOUNDS: Record<SoundName, Recipe> = {
  // 카운트다운 숫자 하나
  tick: [{ at: 0, dur: 0.09, freq: NOTE.A5, wave: "sine" }],
  // 플레이 시작
  go: melody("triangle", [NOTE.C5, NOTE.E5, NOTE.G5, NOTE.C6], 0.07, 0.3),
  // 맞힘: 올라가는 두 음
  correct: [
    { at: 0, dur: 0.08, freq: NOTE.A5, wave: "sine" },
    { at: 0.08, dur: 0.2, freq: NOTE.E6, wave: "sine" },
  ],
  // 틀림: 내려가는 낮은 소리
  wrong: [{ at: 0, dur: 0.28, freq: 330, to: 196, wave: "triangle" }],
  // 멈춤 (10초세기, M10-20): 높은 "찰"에 짧게 떨어지는 "칵"
  stop: [
    { at: 0, dur: 0.035, freq: 2093, wave: "sine", gain: 0.6 },
    { at: 0.03, dur: 0.14, freq: NOTE.C6, to: NOTE.G5, wave: "triangle" },
  ],
  // 라운드 끝: 종소리 같은 화음
  roundEnd: [
    { at: 0, dur: 0.6, freq: NOTE.C6, wave: "sine", gain: 0.7 },
    { at: 0, dur: 0.6, freq: NOTE.G6, wave: "sine", gain: 0.4 },
  ],
  // 최종 1위: 짧은 팡파르
  win: [
    ...melody("triangle", [NOTE.C5, NOTE.E5, NOTE.G5], 0.11, 0.11),
    { at: 0.33, dur: 0.7, freq: NOTE.C6, wave: "triangle" },
    { at: 0.33, dur: 0.7, freq: NOTE.E6, wave: "sine", gain: 0.5 },
  ],
};

/** 전체 소리 크기. 효과음이 대화·음악보다 크지 않게 */
const MASTER_GAIN = 0.25;
/** 음표 시작이 딸깍거리지 않게 크기를 올리는 시간 (초) */
const ATTACK = 0.005;

/** 음소거를 기억하는 자리. 값은 "off"일 때만 음소거 — 없거나 읽을 수 없으면 켜짐 (Q84) */
export const SOUND_KEY = SOUND_CHANNEL.muteKey;

/** 효과음이 켜져 있는가 (음소거가 아닌가) */
export function soundEnabled(): boolean {
  return !isMuted(SOUND_CHANNEL);
}

export function setSoundEnabled(on: boolean): void {
  setMuted(SOUND_CHANNEL, !on);
}

// 설정 창에서 효과음을 바꾸면(음소거 버튼·막대) 여기서 받는다
onChannelChange((channel) => {
  if (channel !== SOUND_CHANNEL) return;
  // 켠 순간도 사용자 동작(버튼·막대) 안이라 여기서 깨워 둔다
  if (soundEnabled()) audio();
  // 음소거하면 깔려 있던 배경 소리도 바로 그친다
  else for (const stop of [...activeBeds]) stop();
});

let context: AudioContext | null = null;

/**
 * 브라우저 하나에 AudioContext 하나. 모바일은 사용자 동작(터치·키) 안에서 만들거나 resume해야 소리가 난다 —
 * unlockSoundOnGesture가 입장·시작 버튼 같은 동작 때 깨워 둔다
 */
export function audio(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!context) {
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    context = new Ctor();
  }
  if (context.state === "suspended") void context.resume();
  return context;
}

/**
 * 사용자 동작이 있을 때마다 소리를 깨운다 (켜져 있을 때만). 방 셸이 붙인다 — 손님은 입장 버튼,
 * 방장은 시작 버튼을 누르므로 첫 소리(카운트다운) 전에 동작이 있다. 떼는 함수를 돌려준다
 */
export function unlockSoundOnGesture(): () => void {
  const wake = () => {
    if (soundEnabled()) audio();
  };
  window.addEventListener("pointerdown", wake, true);
  window.addEventListener("keydown", wake, true);
  return () => {
    window.removeEventListener("pointerdown", wake, true);
    window.removeEventListener("keydown", wake, true);
  };
}

/** 소리 하나를 설정 음량으로 지금 울린다. 음소거면 아무것도 만들지 않는다 */
export function playSound(name: SoundName): void {
  if (!soundEnabled()) return;
  playRecipe(SOUNDS[name], volumeOf(SOUND_CHANNEL));
}

/** 음표를 지금 울린다 (음소거와 상관없이 — 청취 페이지). volume은 0 초과 1 이하 */
export function playRecipe(recipe: Recipe, volume = 1): void {
  const ctx = audio();
  if (!ctx) return;
  const t0 = ctx.currentTime + 0.01;
  for (const tone of recipe) {
    const start = t0 + tone.at;
    const end = start + tone.dur;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = tone.wave;
    osc.frequency.setValueAtTime(tone.freq, start);
    if (tone.to !== undefined) osc.frequency.exponentialRampToValueAtTime(tone.to, end);
    const peak = MASTER_GAIN * volume * (tone.gain ?? 1);
    amp.gain.setValueAtTime(0.0001, start);
    amp.gain.exponentialRampToValueAtTime(peak, start + ATTACK);
    amp.gain.exponentialRampToValueAtTime(0.0001, end);
    osc.connect(amp).connect(ctx.destination);
    osc.start(start);
    osc.stop(end + 0.02);
  }
}

// ── 배경 소리 ─────────────────────────────────────────

/** 배경 소리 크기 (청취 페이지에서 고른 크기 그대로, Q91) */
const BED_GAIN = 0.5;

/** 깔려 있는 배경 소리를 멈추는 함수들. 소리를 끄면 모두 부른다 */
const activeBeds = new Set<() => void>();

/** 짧은 음 하나를 bus로 (배경 소리용: 크기는 절대값) */
function blip(
  ctx: AudioContext,
  bus: AudioNode,
  at: number,
  dur: number,
  freq: number,
  to: number,
  wave: OscillatorType,
  peak: number,
) {
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  osc.type = wave;
  osc.frequency.setValueAtTime(freq, at);
  osc.frequency.exponentialRampToValueAtTime(to, at + dur);
  amp.gain.setValueAtTime(0.0001, at);
  amp.gain.exponentialRampToValueAtTime(peak, at + 0.005);
  amp.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  osc.connect(amp).connect(bus);
  osc.start(at);
  osc.stop(at + dur + 0.02);
}

/** 두근두근 간격 (초). /dev/sound에서 0.6~2.8초 후보를 들어 보고 고른 값 (M10-23, Q92) */
const HEARTBEAT_INTERVAL = 2.8;

/**
 * 두근두근 (10초세기 긴장 소리, M10-21·Q91). 낮은 "두-근"이 HEARTBEAT_INTERVAL마다 **일정하게** 난다.
 * 간격이 길어 10초 동안 3.6박뿐이라 박을 세어 10초를 정확히 맞히기는 어렵다 (4번째 박 8.4초, 5번째 11.2초).
 * 휴대폰 스피커는 아주 낮은 소리를 못 내서 배음(2배)을 함께 깐다. t0부터 end 전까지 미리 예약한다
 */
function scheduleHeartbeat(ctx: AudioContext, bus: AudioNode, t0: number, end: number) {
  for (let t = t0; t < end; t += HEARTBEAT_INTERVAL) {
    for (const [dt, peak] of [
      [0, 0.9],
      [0.14, 0.6],
    ] as const) {
      blip(ctx, bus, t + dt, 0.16, 120, 60, "sine", peak);
      blip(ctx, bus, t + dt, 0.12, 240, 120, "triangle", peak * 0.35);
    }
  }
}

/**
 * 배경 소리를 seconds초 동안 깐다. 돌려받은 함수를 부르면 그 자리에서 잦아들며 멈춘다
 * (10초세기: 멈춤을 누르거나 씬이 내려갈 때). 음소거면 아무것도 만들지 않고, 깔린 뒤에 음소거하면 바로 그친다.
 * 크기는 깔 때의 효과음 음량을 따른다
 */
export function playBed(name: BedName, seconds: number): () => void {
  if (!soundEnabled() || seconds <= 0) return () => {};
  const ctx = audio();
  if (!ctx) return () => {};
  const bus = ctx.createGain();
  bus.gain.value = BED_GAIN * volumeOf(SOUND_CHANNEL);
  bus.connect(ctx.destination);
  const t0 = ctx.currentTime + 0.05;
  if (name === "heartbeat") scheduleHeartbeat(ctx, bus, t0, t0 + seconds);

  const timer = setTimeout(() => activeBeds.delete(stop), seconds * 1000 + 200);
  function stop() {
    if (!activeBeds.delete(stop)) return;
    clearTimeout(timer);
    const now = ctx!.currentTime;
    bus.gain.cancelScheduledValues(now);
    bus.gain.setValueAtTime(bus.gain.value, now);
    bus.gain.linearRampToValueAtTime(0, now + 0.08);
    // 예약해 둔 음은 소리 없이 끝까지 돈다 (짧고 몇 개 안 된다). 잦아든 뒤 떼어 낸다
    setTimeout(() => bus.disconnect(), 150);
  }
  activeBeds.add(stop);
  return stop;
}

/** 소리 하나의 길이 (초) */
export function recipeDuration(recipe: Recipe): number {
  return Math.max(0, ...recipe.map((tone) => tone.at + tone.dur));
}

/** 테스트용: 만들어 둔 AudioContext와 깔린 배경 소리, 이번 화면에서 바꾼 설정을 잊는다 */
export function resetSoundForTest(): void {
  context = null;
  activeBeds.clear();
  resetVolumeForTest();
}

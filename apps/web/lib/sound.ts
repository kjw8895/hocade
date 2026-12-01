// 효과음 (SPEC M10-5, ARCHITECTURE §5.4). 소리 파일 없이 Web Audio 발진기로 그 자리에서 만든다 — 새 의존성·라이선스가 없다 (Q84).
// 소리 하나 = 음표(Tone) 몇 개. 음표마다 발진기 하나를 짧게 울리고 소리 크기를 빠르게 줄여 끝낸다.
// 씬은 GameSceneContext.sound로 정답·오답을, 방 화면은 페이즈에 맞춰 나머지를 낸다.
// 켜고 끄기는 브라우저에 저장하고(기본 켜짐), 꺼져 있으면 AudioContext도 만들지 않는다.
// 청취 페이지: app/(shell)/dev/sound
import type { SoundName } from "@hocade/shared";

export type { SoundName };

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
 * 소리 6개 (Q84: 청취 후보 A "부드러운 톤"으로 확정, 2026-12-01). 사인·삼각파라 소리 끝이 둥글다 —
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

/** 켜고 끄기를 기억하는 자리. 값은 "off"일 때만 꺼짐 — 없거나 읽을 수 없으면 켜짐 (Q84) */
export const SOUND_KEY = "hocade.sound";

export function soundEnabled(): boolean {
  try {
    return localStorage.getItem(SOUND_KEY) !== "off";
  } catch {
    return true; // 저장소를 막아 둔 브라우저. 끌 수는 없어도 이번 화면은 그대로 쓴다
  }
}

export function setSoundEnabled(on: boolean): void {
  try {
    localStorage.setItem(SOUND_KEY, on ? "on" : "off");
  } catch {
    // 저장하지 못해도 화면은 그대로 쓴다
  }
  // 켠 순간도 사용자 동작(버튼) 안이라 여기서 깨워 둔다
  if (on) audio();
}

let context: AudioContext | null = null;

/**
 * 브라우저 하나에 AudioContext 하나. 모바일은 사용자 동작(터치·키) 안에서 만들거나 resume해야 소리가 난다 —
 * unlockSoundOnGesture가 입장·시작 버튼 같은 동작 때 깨워 둔다
 */
function audio(): AudioContext | null {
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

/** 소리 하나를 지금 울린다. 꺼져 있으면 아무것도 만들지 않는다 */
export function playSound(name: SoundName): void {
  if (!soundEnabled()) return;
  playRecipe(SOUNDS[name]);
}

/** 음표를 지금 울린다 (켜고 끄기와 상관없이 — 청취 페이지) */
export function playRecipe(recipe: Recipe): void {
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
    const peak = MASTER_GAIN * (tone.gain ?? 1);
    amp.gain.setValueAtTime(0.0001, start);
    amp.gain.exponentialRampToValueAtTime(peak, start + ATTACK);
    amp.gain.exponentialRampToValueAtTime(0.0001, end);
    osc.connect(amp).connect(ctx.destination);
    osc.start(start);
    osc.stop(end + 0.02);
  }
}

/** 소리 하나의 길이 (초) */
export function recipeDuration(recipe: Recipe): number {
  return Math.max(0, ...recipe.map((tone) => tone.at + tone.dur));
}

/** 테스트용: 만들어 둔 AudioContext를 잊는다 */
export function resetSoundForTest(): void {
  context = null;
}

// 배경음악 (SPEC M10-24, Q93). 효과음(lib/sound.ts)처럼 소리 파일 없이 Web Audio 발진기로 그 자리에서 만든다.
// 곡 = 트랙 몇 개. 트랙 = 악기 하나 + 음표 문자열. 시퀀서가 곡을 끝없이 되풀이해 연주한다.
// 곡은 겟앰프드 BGM의 분위기(밝고 통통 튀는 신스)만 참고해 새로 지었다. 멜로디·진행을 가져오지 않는다.
// 트는 곳: 홈·로비·최종 결과 (화면이 useBackgroundMusic으로 알린다). 음소거·음량은 설정 창 (lib/volume.ts).
// 청취 페이지: app/(shell)/dev/music
import { useEffect } from "react";
import { audio } from "./sound";
import { isMuted, MUSIC_CHANNEL, onChannelChange, volumeOf } from "./volume";

// ── 음표 문자열 ─────────────────────────────────────────
//
// 공백으로 나눈 토큰 하나가 한 칸이다. 칸 길이는 트랙의 div(한 박에 몇 칸: 2 = 8분음표, 4 = 16분음표)로 정한다.
//   "C4", "F#5", "Bb3"  음 하나          "C4+E4+G4"  화음
//   "."                 쉼               "-"         앞 음을 한 칸 더 끈다
//   "k" "s" "h"         드럼: 킥·스네어·하이햇 ("k+h"처럼 겹칠 수 있다)

const NOTE_RE = /^([A-G])(#|b)?(-?\d)$/;
const SEMITONE: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
export const DRUMS = ["k", "s", "h"] as const;
export type Drum = (typeof DRUMS)[number];

/** 음 이름 → MIDI 번호 (C4 = 60). 음이 아니면 null */
export function midi(name: string): number | null {
  const m = NOTE_RE.exec(name);
  if (!m) return null;
  const acc = m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0;
  return (Number(m[3]) + 1) * 12 + SEMITONE[m[1]!]! + acc;
}

const freqOf = (n: number) => 440 * 2 ** ((n - 69) / 12);

/** 마디 문자열들을 하나로 잇는다 */
const join = (...bars: string[]) => bars.join(" ");

// ── 곡 ─────────────────────────────────────────────

export type Instrument = "marimba" | "pluck" | "bounceBass" | "drums";

export interface Track {
  inst: Instrument;
  /** 한 박에 몇 칸 (2 = 8분음표, 4 = 16분음표) */
  div: 2 | 4;
  pattern: string;
}

export interface Song {
  id: string;
  bpm: number;
  /** 4/4 마디 수. 모든 트랙 칸 수 = bars × 4 × div */
  bars: number;
  tracks: Track[];
}

// 통통 대기실 (Q93: 청취 후보 A로 결정). C장조 C–Am–F–G 두 바퀴, 통통 튀는 옥타브 베이스와 마림바
const CHORDS = ["C4+E4+G4", "A3+C4+E4", "A3+C4+F4", "B3+D4+G4"];
const ROOTS: [string, string][] = [
  ["C2", "C3"],
  ["A1", "A2"],
  ["F1", "F2"],
  ["G1", "G2"],
];
const bounce = ([lo, hi]: [string, string]) => `${lo} . ${hi} ${lo} . ${lo} ${hi} .`;
const offbeat = (chord: string) => `. ${chord} . ${chord} . ${chord} . ${chord}`;

export const LOBBY_SONG: Song = {
  id: "lobby",
  bpm: 120,
  bars: 8,
  tracks: [
    {
      inst: "marimba",
      div: 2,
      pattern: join(
        "E5 G5 . E5 D5 C5 D5 E5",
        "C5 - A4 . . C5 E5 .",
        "F5 E5 F5 A5 - G5 F5 .",
        "D5 - G4 . B4 C5 D5 .",
        "E5 G5 . E5 D5 C5 D5 E5",
        "C5 - A4 . C5 E5 A5 .",
        "G5 F5 E5 F5 D5 E5 C5 D5",
        "B4 - G4 . D5 - . .",
      ),
    },
    { inst: "pluck", div: 2, pattern: join(...[...CHORDS, ...CHORDS].map(offbeat)) },
    { inst: "bounceBass", div: 2, pattern: join(...[...ROOTS, ...ROOTS].map(bounce)) },
    { inst: "drums", div: 4, pattern: join(...Array(8).fill("k . h . s . h . k . h k s . h .")) },
  ],
};

// ── 음표 문자열 → 사건 ───────────────────────────────────

export interface NoteEvent {
  /** 곡 시작부터 16분음표 몇 칸째 */
  step: number;
  /** 16분음표 몇 칸 동안 */
  len: number;
  /** 음 (MIDI 번호) 또는 드럼 */
  hits: (number | Drum)[];
  track: number;
}

/** 곡을 사건 목록(시작 칸 순)으로 바꾼다. 칸 수가 틀리거나 모르는 토큰이 있으면 던진다 */
export function compile(song: Song): NoteEvent[] {
  const events: NoteEvent[] = [];
  song.tracks.forEach((track, ti) => {
    const tokens = track.pattern.trim().split(/\s+/);
    const want = song.bars * 4 * track.div;
    if (tokens.length !== want) {
      throw new Error(`${song.id} 트랙 ${ti}: 칸 ${tokens.length}개, ${want}개여야 한다`);
    }
    const unit = 4 / track.div;
    let last: NoteEvent | null = null;
    tokens.forEach((tok, i) => {
      if (tok === "-") {
        if (last) last.len += unit;
        return;
      }
      last = null;
      if (tok === ".") return;
      const hits = tok.split("+").map((part) => {
        if ((DRUMS as readonly string[]).includes(part)) return part as Drum;
        const n = midi(part);
        if (n === null) throw new Error(`${song.id} 트랙 ${ti}: 모르는 토큰 "${part}"`);
        return n;
      });
      last = { step: i * unit, len: unit, hits, track: ti };
      events.push(last);
    });
  });
  return events.sort((a, b) => a.step - b.step);
}

// ── 악기 ─────────────────────────────────────────────

/** 음량 100%일 때 배경음악 전체 크기 (효과음보다 작게) */
const MUSIC_GAIN = 0.35;

interface Voice {
  t: number;
  dur: number;
  freq: number;
  wave: OscillatorType;
  peak: number;
  /** 있으면 저역 통과 필터: 시작 → 끝 차단 주파수 */
  cutoff?: [number, number];
  /** 음높이를 이 주파수까지 미끄러뜨린다 (킥) */
  slideTo?: number;
}

function voice(ctx: AudioContext, out: AudioNode, v: Voice) {
  const osc = ctx.createOscillator();
  osc.type = v.wave;
  osc.frequency.setValueAtTime(v.freq, v.t);
  if (v.slideTo) osc.frequency.exponentialRampToValueAtTime(v.slideTo, v.t + v.dur);
  const amp = ctx.createGain();
  amp.gain.setValueAtTime(0.0001, v.t);
  amp.gain.exponentialRampToValueAtTime(v.peak, v.t + 0.005);
  amp.gain.exponentialRampToValueAtTime(0.0001, v.t + Math.max(v.dur, 0.02));
  let node: AudioNode = osc;
  if (v.cutoff) {
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(v.cutoff[0], v.t);
    lp.frequency.exponentialRampToValueAtTime(v.cutoff[1], v.t + Math.max(v.dur, 0.02));
    node = node.connect(lp);
  }
  node.connect(amp).connect(out);
  osc.start(v.t);
  osc.stop(v.t + v.dur + 0.05);
}

const noiseBuffers = new WeakMap<BaseAudioContext, AudioBuffer>();
function noise(ctx: AudioContext): AudioBuffer {
  let buf = noiseBuffers.get(ctx);
  if (!buf) {
    buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    noiseBuffers.set(ctx, buf);
  }
  return buf;
}

function hiss(
  ctx: AudioContext,
  out: AudioNode,
  t: number,
  dur: number,
  peak: number,
  filter: BiquadFilterType,
  freq: number,
) {
  const src = ctx.createBufferSource();
  src.buffer = noise(ctx);
  const f = ctx.createBiquadFilter();
  f.type = filter;
  f.frequency.value = freq;
  const amp = ctx.createGain();
  amp.gain.setValueAtTime(peak, t);
  amp.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(amp).connect(out);
  src.start(t);
  src.stop(t + dur + 0.02);
}

function drum(ctx: AudioContext, out: AudioNode, t: number, d: Drum) {
  if (d === "k") {
    voice(ctx, out, { t, dur: 0.22, freq: 150, slideTo: 45, wave: "sine", peak: 0.9 });
  } else if (d === "s") {
    hiss(ctx, out, t, 0.15, 0.45, "bandpass", 1800);
    voice(ctx, out, { t, dur: 0.08, freq: 190, wave: "triangle", peak: 0.3 });
  } else {
    hiss(ctx, out, t, 0.04, 0.22, "highpass", 7000);
  }
}

function play(
  ctx: AudioContext,
  out: AudioNode,
  inst: Instrument,
  t: number,
  dur: number,
  ev: NoteEvent,
) {
  for (const hit of ev.hits) {
    if (typeof hit === "string") {
      drum(ctx, out, t, hit);
      continue;
    }
    const freq = freqOf(hit);
    if (inst === "marimba") {
      voice(ctx, out, { t, dur: 0.35, freq, wave: "sine", peak: 0.45 });
      voice(ctx, out, { t, dur: 0.05, freq: freq * 4, wave: "sine", peak: 0.12 });
    } else if (inst === "pluck") {
      voice(ctx, out, { t, dur: 0.12, freq, wave: "triangle", peak: 0.12 });
    } else if (inst === "bounceBass") {
      voice(ctx, out, { t, dur: dur * 0.9, freq, wave: "square", peak: 0.3, cutoff: [900, 250] });
    }
  }
}

// ── 연주 ─────────────────────────────────────────────

/** 이만큼 앞까지 미리 예약한다 (초). 타이머가 늦게 와도 소리가 끊기지 않게 */
const LOOKAHEAD = 0.3;
const TICK_MS = 50;

export interface Playing {
  /** 잦아들며 멈춘다. 여러 번 불러도 된다 */
  stop(): void;
  /** 음량을 바꾼다 (0 초과 1 이하) */
  setVolume(volume: number): void;
}

/**
 * 곡을 처음부터 끝없이 되풀이해 연주한다. 음소거와 상관없이 울린다 (청취 페이지·아래 setMusicWanted가 판단한다).
 * AudioContext가 아직 잠겨 있으면(첫 사용자 동작 전) 시계가 서 있어 첫 칸만 예약해 두고 기다린다
 */
export function playSong(song: Song, volume = 1): Playing | null {
  const ctx = audio();
  const events = compile(song);
  if (!ctx || events.length === 0) return null;
  const out = ctx.createGain();
  out.gain.value = MUSIC_GAIN * volume;
  const comp = ctx.createDynamicsCompressor();
  out.connect(comp).connect(ctx.destination);

  const step = 60 / song.bpm / 4;
  const loopLen = song.bars * 16 * step;
  let loopStart = ctx.currentTime + 0.1;
  let i = 0;
  const tick = () => {
    const horizon = ctx.currentTime + LOOKAHEAD;
    for (;;) {
      if (i >= events.length) {
        i = 0;
        loopStart += loopLen;
      }
      const ev = events[i]!;
      const t = loopStart + ev.step * step;
      if (t >= horizon) break;
      // 탭이 뒤에 있어 타이머가 밀렸으면 지난 음은 건너뛴다 (한꺼번에 몰아 울리지 않게)
      if (t >= ctx.currentTime - 0.02) {
        play(ctx, out, song.tracks[ev.track]!.inst, t, ev.len * step, ev);
      }
      i++;
    }
  };
  tick();
  const timer = setInterval(tick, TICK_MS);

  let stopped = false;
  return {
    stop() {
      if (stopped) return;
      stopped = true;
      clearInterval(timer);
      const now = ctx.currentTime;
      out.gain.cancelScheduledValues(now);
      out.gain.setValueAtTime(out.gain.value, now);
      out.gain.linearRampToValueAtTime(0, now + 0.3);
      setTimeout(() => comp.disconnect(), 400);
    },
    setVolume(v) {
      if (stopped) return;
      const now = ctx.currentTime;
      out.gain.cancelScheduledValues(now);
      out.gain.setValueAtTime(out.gain.value, now);
      out.gain.linearRampToValueAtTime(MUSIC_GAIN * v, now + 0.05);
    },
  };
}

// ── 트는 곳 ──────────────────────────────────────────
//
// 화면은 "지금 음악이 나와야 하는가"만 알린다. 실제로 트는 것은 아래 셋이 모두 맞을 때다:
// 화면이 원함 · 배경음악 음소거가 아님 · 탭이 보임. 그리고 브라우저가 소리를 허락한 뒤(첫 사용자 동작)부터 튼다.
// 화면이 바뀔 때(로비 → 경기, 최종 결과 → 로비) 끄고 켜는 알림이 연달아 오므로 한 박자 모아서 판단한다 —
// 그래야 최종 결과 → 로비에서 음악이 끊겼다 처음부터 다시 나오지 않는다

let wanted = 0;
let current: Playing | null = null;
let pending: ReturnType<typeof setTimeout> | null = null;
let watching = false;

/** 사용자가 이 페이지에서 한 번이라도 눌렀는가 (그 전에는 브라우저가 소리를 막는다) */
function activated(): boolean {
  const ua = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } })
    .userActivation;
  return gestured || (ua?.hasBeenActive ?? false);
}
let gestured = false;
/** 소리를 허락받는 사용자 동작. 터치는 누를 때가 아니라 뗄 때(pointerup) 허락된다 */
const GESTURES = ["pointerdown", "pointerup", "keydown"] as const;

function shouldPlay(): boolean {
  return wanted > 0 && !isMuted(MUSIC_CHANNEL) && document.visibilityState === "visible";
}

function sync() {
  pending = null;
  const on = shouldPlay() && activated();
  if (on && !current) current = playSong(LOBBY_SONG, volumeOf(MUSIC_CHANNEL));
  else if (!on && current) {
    current.stop();
    current = null;
  }
  document.documentElement.dataset.music = current ? "on" : "off";
}

function schedule() {
  if (pending === null) pending = setTimeout(sync, 0);
}

function watch() {
  if (watching) return;
  watching = true;
  // 첫 사용자 동작에 맞춰 튼다. 동작 안에서 AudioContext를 깨워야 모바일에서 소리가 난다 —
  // 누를 때 잠긴 채로 시작했으면 뗄 때 다시 깨운다
  const onGesture = () => {
    gestured = true;
    if (!shouldPlay()) return;
    if (current) audio();
    else sync();
  };
  for (const type of GESTURES) window.addEventListener(type, onGesture, true);
  document.addEventListener("visibilitychange", schedule);
  onChannelChange((channel) => {
    if (channel !== MUSIC_CHANNEL) return;
    // 설정 창에서 바꾼 것: 음소거는 바로 그치고, 음량은 그 자리에서 바뀐다 (버튼·막대가 사용자 동작이라 바로 판단)
    current?.setVolume(volumeOf(MUSIC_CHANNEL));
    sync();
  });
}

/** 화면이 음악을 원한다고 알린다. 돌려받은 함수로 거둔다 */
export function wantMusic(): () => void {
  watch();
  wanted++;
  schedule();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    wanted--;
    schedule();
  };
}

/** on인 동안 이 화면에서 배경음악을 튼다 (홈·로비·최종 결과) */
export function useBackgroundMusic(on: boolean): void {
  useEffect(() => (on ? wantMusic() : undefined), [on]);
}

/** 테스트용: 연주와 원함을 모두 잊는다 */
export function resetMusicForTest(): void {
  current?.stop();
  current = null;
  wanted = 0;
  if (pending !== null) clearTimeout(pending);
  pending = null;
  gestured = false;
}

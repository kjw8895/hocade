// 소리 설정 (SPEC M10-25, Q93): 효과음과 배경음악이 음소거·음량을 따로 갖는다.
// 설정 창(components/Settings.tsx)이 바꾸고, 효과음(lib/sound.ts)과 배경음악(lib/music.ts)이 읽는다.
//
// 음소거와 음량은 따로 저장한다. 화면의 막대는 음소거면 0, 아니면 음량을 보인다.
// - 음소거를 풀면 음소거 전 음량으로 돌아간다
// - 막대를 0까지 내리면 음소거가 되고, 그때 저장 음량은 기본값으로 되돌려 둔다 (풀면 기본 음량)
// - 막대를 0보다 크게 올리면 음소거가 풀린다

export interface AudioChannel {
  id: "sound" | "music";
  /** "off"면 음소거. 없거나 다른 값이면 켜짐 */
  muteKey: string;
  /** 0 초과 1 이하 숫자. 없거나 틀리면 defaultVolume */
  volumeKey: string;
  defaultVolume: number;
}

/** 효과음. 음소거 자리는 M10-5의 켜고 끄기(`hocade.sound`)를 그대로 쓴다 */
export const SOUND_CHANNEL: AudioChannel = {
  id: "sound",
  muteKey: "hocade.sound",
  volumeKey: "hocade.soundVolume",
  defaultVolume: 1,
};

export const MUSIC_CHANNEL: AudioChannel = {
  id: "music",
  muteKey: "hocade.music",
  volumeKey: "hocade.musicVolume",
  defaultVolume: 0.5,
};

/**
 * 이번 화면에서 바꾼 값. 저장소를 막아 둔 브라우저도 이번 화면에서는 바꾼 대로 동작한다
 * (저장소만 읽으면 음소거를 눌러도 다시 켜짐으로 읽힌다)
 */
const memory = new Map<string, string>();

function read(key: string): string | null {
  if (memory.has(key)) return memory.get(key)!;
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  memory.set(key, value);
  try {
    localStorage.setItem(key, value);
  } catch {
    // 저장하지 못해도 이번 화면은 memory로 그대로 쓴다
  }
}

const listeners = new Set<(channel: AudioChannel) => void>();

/** 설정이 바뀔 때마다 부른다. 떼는 함수를 돌려준다 */
export function onChannelChange(fn: (channel: AudioChannel) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function notify(channel: AudioChannel) {
  for (const fn of [...listeners]) fn(channel);
}

export function isMuted(channel: AudioChannel): boolean {
  return read(channel.muteKey) === "off";
}

/** 음소거를 풀었을 때의 음량 (0 초과 1 이하) */
export function volumeOf(channel: AudioChannel): number {
  const v = Number(read(channel.volumeKey));
  return Number.isFinite(v) && v > 0 && v <= 1 ? v : channel.defaultVolume;
}

/** 지금 실제로 나는 크기. 음소거면 0 (설정 창 막대가 보이는 값) */
export function levelOf(channel: AudioChannel): number {
  return isMuted(channel) ? 0 : volumeOf(channel);
}

export function setMuted(channel: AudioChannel, muted: boolean): void {
  write(channel.muteKey, muted ? "off" : "on");
  notify(channel);
}

/** 막대를 옮긴다 (0~1, 0.01 단위). 0이면 음소거, 0보다 크면 음소거를 풀고 그 음량 */
export function setLevel(channel: AudioChannel, level: number): void {
  const v = Math.round(Math.min(1, Math.max(0, Number.isFinite(level) ? level : 0)) * 100) / 100;
  if (v === 0) {
    write(channel.volumeKey, String(channel.defaultVolume));
    write(channel.muteKey, "off");
  } else {
    write(channel.volumeKey, String(v));
    write(channel.muteKey, "on");
  }
  notify(channel);
}

/** 테스트용: 이번 화면에서 바꾼 값을 잊는다 (구독은 모듈이 처음 읽힐 때 붙으므로 그대로 둔다) */
export function resetVolumeForTest(): void {
  memory.clear();
}

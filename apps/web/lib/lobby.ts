// 로비 설정 화면용 계산. 서버(room/lobby.ts)가 최종 검사하고, 화면은 고를 수 있는 값만 보여 준다 (SPEC Q12·Q13·Q37)
import { games, texts } from "@hocade/games";
import {
  MAX_PLAYERS,
  MAX_ROUNDS,
  MIN_CAPACITY,
  RANDOM_GAME,
  type RoomSettings,
} from "@hocade/shared";

/** 라운드 게임 선택지: 무작위 + 등록된 게임 */
export const GAME_OPTIONS: { id: string; name: string }[] = [
  { id: RANDOM_GAME, name: "무작위" },
  ...Object.keys(games).map((id) => ({ id, name: texts[id as keyof typeof texts].ko.name })),
];

const DIFFICULTY_NAMES: Record<string, string> = { easy: "쉬움", normal: "보통", hard: "어려움" };

/** 난이도 선택지: 등록된 게임들이 가진 값 */
export const DIFFICULTY_OPTIONS: { id: string; name: string }[] = [
  ...new Set(Object.values(games).flatMap((g) => g.manifest.difficulties)),
].map((id) => ({ id, name: DIFFICULTY_NAMES[id] ?? id }));

/**
 * 난이도가 하나뿐인 게임은 방 설정을 무시하고 늘 그 값으로 한다 (SPEC Q3, shared의 difficultyFor).
 * 무작위 라운드는 어느 게임이 나올지 라운드 시작 때 정해지므로 알 수 없다 → false
 */
export function isDifficultyFixed(gameId: string): boolean {
  const game = games[gameId as keyof typeof games];
  return game !== undefined && game.manifest.difficulties.length === 1;
}

/**
 * badSettings를 받은 설정에서 무엇이 걸렸는지. 서버 settingsAllowed와 같은 것을 같은 순서로 본다
 * (정원 → 라운드 게임 → 난이도). 셋 다 맞는데 거부됐으면 null (서버가 더 아는 경우)
 */
export function badSettingsReason(
  settings: RoomSettings,
  playerCount: number,
): "capacity" | "rounds" | "difficulty" | null {
  if (settings.capacity < playerCount) return "capacity";
  if (!settings.rounds.every((id) => GAME_OPTIONS.some((o) => o.id === id))) return "rounds";
  if (!DIFFICULTY_OPTIONS.some((o) => o.id === settings.difficulty)) return "difficulty";
  return null;
}

/** 정원 선택지 2~12. 현재 인원보다 작은 값은 고를 수 없다 (SPEC Q12) */
export function capacityOptions(playerCount: number): { value: number; disabled: boolean }[] {
  return Array.from({ length: MAX_PLAYERS - MIN_CAPACITY + 1 }, (_, i) => {
    const value = MIN_CAPACITY + i;
    return { value, disabled: value < playerCount };
  });
}

export const ROUND_COUNTS = Array.from({ length: MAX_ROUNDS }, (_, i) => i + 1);

/** 라운드 수를 바꾼다. 늘어난 라운드는 무작위, 줄면 뒤에서 자른다 */
export function withRoundCount(settings: RoomSettings, count: number): RoomSettings {
  const rounds = settings.rounds.slice(0, count);
  while (rounds.length < count) rounds.push(RANDOM_GAME);
  return { ...settings, rounds };
}

export function withRoundGame(settings: RoomSettings, round: number, gameId: string): RoomSettings {
  return { ...settings, rounds: settings.rounds.map((g, i) => (i === round ? gameId : g)) };
}

export function gameName(id: string): string {
  return GAME_OPTIONS.find((g) => g.id === id)?.name ?? id;
}

/**
 * 씬 문구 함수 (GameSceneContext.t): 게임 i18n의 한국어 문구, 없으면 키 그대로.
 * 영어·일본어는 M6-2에서 언어를 받아 고른다
 */
export function gameT(id: string): (key: string) => string {
  const ko = texts[id as keyof typeof texts]?.ko as Record<string, string> | undefined;
  return (key) => ko?.[key] ?? key;
}

/** 라운드 시작 전 설명 (M3-10). 무작위·미등록 id면 null */
export function gameIntro(id: string): { goal: string; howTo: string } | null {
  const text = texts[id as keyof typeof texts];
  return text ? { goal: text.ko.goal, howTo: text.ko.howTo } : null;
}

export function difficultyName(id: string): string {
  return DIFFICULTY_NAMES[id] ?? id;
}

// 로비 설정 화면용 계산. 서버(room/lobby.ts)가 최종 검사하고, 화면은 고를 수 있는 값만 보여 준다 (SPEC Q12·Q13·Q37)
import { games, texts } from "@hocade/games";
import {
  MAX_PLAYERS,
  MAX_ROUNDS,
  MIN_CAPACITY,
  RANDOM_GAME,
  roomDifficultiesOf,
  selectableGames,
  type RoomSettings,
} from "@hocade/shared";
import { SHOW_HIDDEN_GAMES } from "./gameInfo";
import { DEFAULT_LOCALE, type Locale } from "./i18n/locale";

/**
 * 고를 수 있는 게임 (숨김 제외, M5-28). 서버 ctx.games와 같은 기준이다.
 * 이름·설명·난이도 고정 표시는 아래에서 전체 목록을 쓴다 — 저장된 설정이나 진행 중 라운드에
 * 숨김 게임이 남아 있을 수 있다
 */
export const SELECTABLE_GAMES = selectableGames(games, SHOW_HIDDEN_GAMES);

/** 라운드 게임 선택지 id: 무작위 + 고를 수 있는 게임. 보이는 이름은 화면이 붙인다 (무작위는 UI 문구) */
export const GAME_OPTION_IDS: string[] = [RANDOM_GAME, ...Object.keys(SELECTABLE_GAMES)];

/** 난이도 선택지 id: 고를 수 있는 게임들이 가진 값 중 방 난이도(보통·어려움, SPEC Q130). 서버 settingsAllowed와 같은 기준 */
export const DIFFICULTY_IDS: string[] = [
  ...new Set(Object.values(SELECTABLE_GAMES).flatMap((g) => roomDifficultiesOf(g.manifest))),
];

/** 게임 i18n 한 벌. name·howTo는 모든 게임이 갖고, 씬 전용 키가 더 있을 수 있다 */
type GameText = { name: string; howTo: string; [key: string]: string };

/** 게임 문구 한 벌. 그 언어가 아직 없으면 기본 언어로 (게임별 en은 M6-2에서 채운다) */
function textOf(id: string, lang: Locale): GameText | undefined {
  const entry = texts[id as keyof typeof texts] as Partial<Record<Locale, GameText>> | undefined;
  return entry?.[lang] ?? entry?.[DEFAULT_LOCALE];
}

/**
 * 방에서 고를 수 있는 난이도가 하나뿐인 게임은 방 설정을 무시하고 늘 그 값으로 한다 (SPEC Q3, shared의 difficultyFor).
 * 오늘의 도전 전용 난이도(매우 어려움, Q130)는 세지 않는다.
 * 무작위 라운드는 어느 게임이 나올지 라운드 시작 때 정해지므로 알 수 없다 → false
 */
export function isDifficultyFixed(gameId: string): boolean {
  const game = games[gameId as keyof typeof games];
  return game !== undefined && roomDifficultiesOf(game.manifest).length <= 1;
}

/**
 * badSettings를 받은 설정에서 무엇이 걸렸는지. 서버 settingsAllowed와 같은 것을 같은 순서로 본다
 * (정원 → 라운드 게임 → 난이도 → 뺀 게임). 모두 맞는데 거부됐으면 null (서버가 더 아는 경우)
 */
export function badSettingsReason(
  settings: RoomSettings,
  playerCount: number,
): "capacity" | "rounds" | "difficulty" | "excluded" | null {
  if (settings.capacity < playerCount) return "capacity";
  if (!settings.rounds.every((id) => GAME_OPTION_IDS.includes(id))) return "rounds";
  if (!DIFFICULTY_IDS.includes(settings.difficulty)) return "difficulty";
  const { excluded } = settings;
  if (!excluded.every((id) => id in SELECTABLE_GAMES) || new Set(excluded).size !== excluded.length)
    return "excluded";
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

/**
 * 무작위에서 뺄 게임을 하나 넣거나 뺀다 (SPEC M5-74). 고를 수 있는 게임 순서로 정렬해 두어
 * 같은 묶음이면 같은 설정이 된다 (room-store sameSettings가 순서대로 비교한다)
 */
export function withExcludedToggle(settings: RoomSettings, gameId: string): RoomSettings {
  const set = new Set(settings.excluded);
  if (set.has(gameId)) set.delete(gameId);
  else set.add(gameId);
  return { ...settings, excluded: Object.keys(SELECTABLE_GAMES).filter((id) => set.has(id)) };
}

/** 등록된 게임인가 (숨김 포함). 무작위와 지워진 게임 id는 false */
export function isRegisteredGame(id: string): boolean {
  return id in games;
}

/**
 * 로비 게임 고르기의 선 그림 아이콘 (SPEC M5-57). `public/games/icons/<id>.svg`, 무작위는 `random.svg`.
 * 미등록 id(지워진 게임이 저장된 설정에 남은 경우)도 무작위 그림으로 보여 준다
 */
export function gameIconSrc(id: string): string {
  return `/games/icons/${isRegisteredGame(id) ? id : RANDOM_GAME}.svg`;
}

/** 게임 이름. 미등록 id(무작위 포함)는 id 그대로 — 무작위 문구는 화면이 붙인다 */
export function gameName(id: string, lang: Locale): string {
  return textOf(id, lang)?.name ?? id;
}

/**
 * 터치 버튼(A·B)이 하는 일의 이름. 스크린리더가 읽는 버튼 이름이다 (게임 i18n의 `touch.action1`·`touch.action2`,
 * SPEC M5-23). 키가 없으면 그 버튼은 빠지고, 화면이 "A 버튼"처럼 일반 이름을 쓴다
 */
export function touchLabels(
  id: string,
  lang: Locale,
): Partial<Record<"action1" | "action2", string>> {
  const text = textOf(id, lang);
  const labels: Partial<Record<"action1" | "action2", string>> = {};
  for (const action of ["action1", "action2"] as const) {
    const label = text?.[`touch.${action}`];
    if (label) labels[action] = label;
  }
  return labels;
}

/**
 * 씬 문구 함수 (GameSceneContext.t): 그 언어의 게임 i18n, 없는 키는 키 그대로.
 * `{이름}` 자리는 vars로 채운다 — 자리만 바꾸므로 언어마다 어순이 달라도 된다
 */
export function gameT(
  id: string,
  lang: Locale,
): (key: string, vars?: Record<string, string | number>) => string {
  const text = textOf(id, lang);
  return (key, vars) => {
    const template = text?.[key] ?? key;
    return vars
      ? template.replace(/\{(\w+)\}/g, (all, name: string) => `${vars[name] ?? all}`)
      : template;
  };
}

/**
 * 라운드 시작 전 설명의 조작법 (M3-10)과 그 난이도에만 붙는 안내(게임 i18n의 선택 키 `note.<난이도>`,
 * M10-26. 지금은 한붓그리기 매우 어려움의 끝 칸 안내뿐이고 오늘의 도전 안내에 보인다, M5-99). 무작위·미등록 id면 null.
 * 한 줄 소개는 소개 페이지와 같은 `gameAbout.<id>.summary`를 화면이 붙인다 (M6-16)
 */
export function gameIntro(
  id: string,
  lang: Locale,
  difficulty: string,
): { howTo: string; note?: string } | null {
  const text = textOf(id, lang);
  if (!text) return null;
  const note = text[`note.${difficulty}`];
  return note ? { howTo: text.howTo, note } : { howTo: text.howTo };
}

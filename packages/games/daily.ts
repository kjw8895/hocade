// 오늘의 도전 (SPEC M10-9): 매일 같은 게임·시드·난이도로 혼자 풀고 가장 빠른 기록을 겨룬다.
// 그날의 게임·시드는 서버가 그날 첫 요청 때 이 파일의 규칙으로 만들어 D1(daily_challenges)에 고정하고,
// 그 뒤로는 D1 값을 쓴다 (미리 넣어 둔 행이 있으면 그 값). 웹은 서버가 준 값으로 판을 만든다
import { createRng, gameModes, type BoardRules } from "@hocade/shared";
import { solve, type BlockRollBoard } from "./block-roll/rules";
import { games } from "./index";
import type { OneStrokeBoard } from "./one-stroke/rules";
import { solution, type ShapeFitBoard } from "./shape-fit/rules";

type GameId = keyof typeof games;

/** 매니페스트 modes에 "daily"가 있는 게임 id (타입). 매니페스트가 `as const`라 리터럴로 뽑힌다 */
export type DailyGameId = {
  [K in GameId]: (typeof games)[K]["manifest"] extends { modes: readonly (infer M)[] }
    ? "daily" extends M
      ? K
      : never
    : never;
}[GameId];

/**
 * 순환 목록: 매니페스트 modes에 "daily"가 있는 게임을 games 등록 순서대로 (SPEC M10-49).
 * 지난 도전 게임의 다음 게임이 나온다 (nextDailyGame). 게임을 등록 끝에 더하면 순서가 이어진다.
 * 조건: 판형, 1명 가능, 매우 어려움 난이도, 시간 채점 (daily.test.ts가 지킨다).
 * 그날의 도전으로 정해진 게임을 그날 목록에서 빼면 challengeOf가 날짜로 다른 게임을 고르고, 시작한 판의 runToken도 거부된다
 */
export const DAILY_GAMES: readonly DailyGameId[] = (Object.keys(games) as GameId[]).filter(
  (id): id is DailyGameId => gameModes(games[id].manifest).includes("daily"),
);

/** 제한시간 10분. 일반 경기의 manifest.durationSec과 별개다 */
export const DAILY_DURATION_SEC = 600;
/** 매우 어려움: 방에서는 고를 수 없고 오늘의 도전에서만 쓴다 (SPEC Q130·M10-47-4, 처음에는 어려움) */
export const DAILY_DIFFICULTY = "very-hard";

/** 하루가 바뀌는 기준: 한국 시각 00:00 */
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface DailyChallenge {
  /** YYYY-MM-DD (한국 날짜) */
  date: string;
  gameId: DailyGameId;
  seed: number;
  difficulty: string;
  durationSec: number;
}

/** 시각(ms) → 그 순간의 한국 날짜 YYYY-MM-DD */
export function dailyDateKey(nowMs: number): string {
  return new Date(nowMs + KST_OFFSET_MS).toISOString().slice(0, 10);
}

/** 다음 도전이 열리는 시각(ms). 메인 화면의 남은 시간 표시용 */
export function nextDailyAt(nowMs: number): number {
  return (Math.floor((nowMs + KST_OFFSET_MS) / DAY_MS) + 1) * DAY_MS - KST_OFFSET_MS;
}

/** YYYY-MM-DD 모양이고 실제 있는 날짜인가 */
export function isDateKey(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  return new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
}

/** 날짜 문자열 → 32비트 시드 (FNV-1a) */
export function dailySeed(date: string): number {
  let h = 0x811c9dc5;
  for (const ch of `daily:${date}`) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

export function isDailyGame(id: string): id is DailyGameId {
  return (DAILY_GAMES as readonly string[]).includes(id);
}

/**
 * 새 날의 게임: 지난 도전 게임의 다음 (목록 끝이면 처음). 지난 도전이 없거나 목록에서 빠진 게임이면
 * 날짜로 정한다 (1970-01-01부터 지난 일수 % 길이)
 */
export function nextDailyGame(date: string, previous: string | null): DailyGameId {
  if (previous !== null && isDailyGame(previous)) {
    return DAILY_GAMES[(DAILY_GAMES.indexOf(previous) + 1) % DAILY_GAMES.length]!;
  }
  const days = Math.floor(Date.parse(`${date}T00:00:00Z`) / DAY_MS);
  return DAILY_GAMES[days % DAILY_GAMES.length]!;
}

/** 게임·시드로 오늘의 도전 (난이도·제한시간은 모든 날 같다) */
export function dailyChallenge(date: string, gameId: DailyGameId, seed: number): DailyChallenge {
  if (!isDateKey(date)) throw new RangeError(`dailyChallenge(): 날짜가 아님 (${date})`);
  return { date, gameId, seed, difficulty: DAILY_DIFFICULTY, durationSec: DAILY_DURATION_SEC };
}

/** 오늘의 도전 판의 규칙 (판형 공통 모양으로) */
export function dailyRules(gameId: DailyGameId): BoardRules {
  return games[gameId].rules as unknown as BoardRules;
}

/**
 * 수 목록을 처음부터 다시 둬서 끝까지 풀었는지 본다 (서버 기록 검증).
 * 시간은 서버가 따로 재므로 atMs는 쓰지 않는다. 받을 수 없는 수는 규칙이 무시하고, 규칙이 던지면 실패로 본다
 */
export function replayDaily(challenge: DailyChallenge, moves: readonly unknown[]): boolean {
  const rules = dailyRules(challenge.gameId);
  const cfg = rules.config(challenge.difficulty);
  try {
    const board = rules.board(createRng(challenge.seed), cfg, 1);
    let play = rules.start(board, cfg);
    for (const m of moves) play = rules.move(board, play, m, 0, cfg);
    return rules.done?.(board, play, cfg) ?? false;
  } catch {
    return false;
  }
}

/** 그날 판의 정답 수 목록 (테스트·E2E용). 목록에 게임을 더하면 여기에도 더한다 (타입이 빠진 게임을 알려 준다) */
export function dailyAnswer(challenge: DailyChallenge): unknown[] {
  const rules = dailyRules(challenge.gameId);
  const board = rules.board(createRng(challenge.seed), rules.config(challenge.difficulty), 1);
  const answers: Record<DailyGameId, () => unknown[]> = {
    "block-roll": () => solve(board as BlockRollBoard) ?? [],
    "shape-fit": () => solution(board as ShapeFitBoard),
    // 완성한 줄을 한 번에 보낸다 (SPEC Q133)
    "one-stroke": () => [{ path: (board as OneStrokeBoard).path }],
  };
  return answers[challenge.gameId]();
}

// 오늘의 도전 API 호출과 시간 글 (SPEC M10-9). 서버는 apps/server/daily.ts
import type { DailyChallenge } from "@hocade/games/daily";

export interface DailyInfo extends DailyChallenge {
  /** 다음 도전이 열리는 시각(ms) */
  nextAt: number;
}

export interface DailyRankRow {
  nickname: string;
  timeMs: number;
}

/** 내 기록. timeMs가 null이면 시작했지만 못 풀었다 */
export interface DailyMine {
  timeMs: number | null;
  rank: number | null;
  finishers: number;
}

export interface DailyBoard {
  challenge: DailyInfo;
  top: DailyRankRow[];
}

export type DailyStart =
  | { mode: "ranked"; challenge: DailyInfo; serverNow: number; runToken: string; mine: null }
  | { mode: "practice"; challenge: DailyInfo; serverNow: number; mine: DailyMine | null };

/** 실패 이유. 화면 문구 키(daily.error.*)와 같다 */
export type DailyError =
  | "network"
  | "rate_limited"
  | "bad_nickname"
  | "time_over"
  | "not_solved"
  | "already_finished"
  | "unknown";

export class DailyRequestError extends Error {
  constructor(
    readonly reason: DailyError,
    /** bad_nickname일 때 checkNickname 이유 */
    readonly detail?: string,
  ) {
    super(reason);
  }
}

const KNOWN: readonly DailyError[] = [
  "rate_limited",
  "bad_nickname",
  "time_over",
  "not_solved",
  "already_finished",
];

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, init);
  } catch {
    throw new DailyRequestError("network");
  }
  const body = (await res.json().catch(() => null)) as
    (T & { error?: string; reason?: string }) | null;
  if (res.ok && body) return body;
  const error = body?.error as DailyError | undefined;
  throw new DailyRequestError(error && KNOWN.includes(error) ? error : "unknown", body?.reason);
}

const post = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export const fetchDaily = () => call<DailyBoard>("/api/daily");

export const startDaily = (guestToken: string, nickname: string) =>
  call<DailyStart>("/api/daily/start", post({ guestToken, nickname }));

export const finishDaily = (runToken: string, moves: unknown[]) =>
  call<{ mine: DailyMine }>("/api/daily/finish", post({ runToken, moves }));

/** 풀이 시간 글: 1:12.40 (분:초.1/100초). 1/100초 아래는 버린다 */
export function formatDailyTime(ms: number): string {
  const cs = Math.floor(Math.max(0, ms) / 10);
  const min = Math.floor(cs / 6000);
  const sec = Math.floor(cs / 100) % 60;
  return `${min}:${String(sec).padStart(2, "0")}.${String(cs % 100).padStart(2, "0")}`;
}

/** 남은 시간 글: 8:48:03 (시:분:초) */
export function formatCountdown(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${Math.floor(s / 3600)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;
}

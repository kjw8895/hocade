// 라운드 점수와 최종 순위 (ARCHITECTURE §6.4). 점수 계산은 이 파일에만 있다 (게임은 순위만 낸다)
import type { BoardResult, BoardRules, LaneEntry, PlayerId, RankEntry } from "./game";

/**
 * 라운드 점수: 순위표 인원 N명 기준 점수 = N - rank. 1등 N-1점 … 꼴등 0점.
 * 동점자는 같은 rank라 높은 쪽 점수를 함께 받는다 (예: 4명 공동 1등 2명 → 3·3·1·0, 공동 꼴등 2명 → 3·2·1·1, SPEC Q45).
 * 1인 경기는 늘 0점이라 화면은 게임 기록(value)을 보여 준다 (SPEC Q17)
 */
export function roundScores(ranking: readonly RankEntry[]): Record<PlayerId, number> {
  const n = ranking.length;
  return Object.fromEntries(ranking.map((e) => [e.playerId, Math.max(0, n - e.rank)]));
}

/**
 * 게임이 낸 값(value)으로 라운드 순위를 매긴다. order가 desc면 큰 값이 앞.
 * 같은 값의 처리는 게임의 `scoring.tieBreak`이 정한다 (SPEC Q47):
 * - `shared`(기본): 공동 순위 (구구단·10초세기·인내의 계단)
 * - `earliest`: 먼저 도달한 사람이 위 (카드 짝맞추기·만국기). 기준 시각은 `atMs`이고, 없으면 가장 뒤다.
 *   atMs까지 같으면 그때는 공동 순위다
 *
 * value·record는 순위표에 그대로 실린다 (atMs는 순서를 가르는 데만 쓰고 내보내지 않는다).
 * record는 보여 주기만 하는 기록이라 순서에 쓰지 않는다. `noRecord`(보여 줄 기록 없음, 판형 result)도
 * 그대로 싣기만 한다. 같은 순위 안에서는 entries 순서를 지킨다.
 *
 * `eliminated`(탈락, SPEC Q94)는 value와 상관없이 **rank = 인원 수(공동 꼴찌)** 라 0점이다 —
 * 동점자가 높은 쪽 점수를 받는 규칙(Q45)의 예외로, rankByFinish의 못 끝낸 사람과 같다.
 * 탈락하지 않은 사람끼리만 value로 순위를 매긴다
 */
export function rankByValue(
  entries: readonly {
    playerId: PlayerId;
    value: number;
    atMs?: number;
    record?: number;
    noRecord?: true;
    eliminated?: true;
  }[],
  order: "desc" | "asc",
  tieBreak: "shared" | "earliest" = "shared",
): RankEntry[] {
  const at = (e: { atMs?: number }) => e.atMs ?? Number.POSITIVE_INFINITY;
  const ahead = (o: { value: number; atMs?: number }, e: { value: number; atMs?: number }) => {
    if (o.value !== e.value) return order === "desc" ? o.value > e.value : o.value < e.value;
    return tieBreak === "earliest" && at(o) < at(e);
  };
  const alive = entries.filter((e) => !e.eliminated);
  return entries
    .map((e) => ({
      playerId: e.playerId,
      rank: e.eliminated ? entries.length : 1 + alive.filter((o) => ahead(o, e)).length,
      value: e.value,
      ...(e.record === undefined ? {} : { record: e.record }),
      ...(e.noRecord ? { noRecord: true as const } : {}),
      ...(e.eliminated ? { eliminated: true as const } : {}),
    }))
    .sort((a, b) => a.rank - b.rank);
}

/**
 * 각자 진행형(lane)의 "먼저 끝낸 순" 순위 (SPEC Q70·Q71). 끝낸 걸음 수가 적을수록 앞이고, 같으면 공동 순위.
 * value는 끝낸 시각(ms) = 걸음 × dtMs. **못 끝낸 사람은 모두 rank = 인원 수(공동 꼴찌)** 라 0점이다 —
 * 동점자가 높은 쪽 점수를 받는 규칙(Q45)의 예외로, 게임이 꼴찌 순위를 준다. 못 끝낸 사람은 `noRecord`(화면은 순위만, value 0)
 */
export function rankByFinish(entries: readonly LaneEntry[], dtMs: number): RankEntry[] {
  const step = (e: LaneEntry) => e.finishedStep ?? Number.POSITIVE_INFINITY;
  return entries
    .map((e) => ({
      playerId: e.playerId,
      rank:
        e.finishedStep === undefined
          ? entries.length
          : 1 + entries.filter((o) => step(o) < step(e)).length,
      // ms 정수로: 걸음이 1000/60ms면 1800걸음 × 16.666…이 30000.000000000004가 된다 (SPEC M5-52)
      value: e.finishedStep === undefined ? 0 : Math.round(e.finishedStep * dtMs),
      ...(e.finishedStep === undefined ? { noRecord: true as const } : {}),
    }))
    .sort((a, b) => a.rank - b.rank);
}

/**
 * 최종 순위. value는 총점이고, rank는 총점 → 1위 횟수 → 마지막 라운드 순위 순으로 비교해 정한다.
 * 모두 같으면 공동 순위 (SPEC Q45). 마지막 라운드에 순위가 없는 사람은 그 비교에서 가장 뒤다.
 * 한 번이라도 순위에 오른 사람만 들어가고, 같은 순위 안에서는 먼저 순위에 오른 순서를 지킨다
 *
 * @param rounds 경기에서 한 라운드들의 순위표 (순서대로)
 * @returns ranking과 총점(scores)
 */
export function finalRanking(rounds: readonly (readonly RankEntry[])[]): {
  ranking: RankEntry[];
  scores: Record<PlayerId, number>;
} {
  const scores: Record<PlayerId, number> = {};
  const wins: Record<PlayerId, number> = {};
  /** 처음 순위에 오른 순서 (숫자 모양 id는 객체 키 순서가 바뀌므로 따로 둔다) */
  const ids: PlayerId[] = [];
  for (const round of rounds) {
    const points = roundScores(round);
    for (const e of round) {
      if (scores[e.playerId] === undefined) ids.push(e.playerId);
      scores[e.playerId] = (scores[e.playerId] ?? 0) + points[e.playerId]!;
      wins[e.playerId] = (wins[e.playerId] ?? 0) + (e.rank === 1 ? 1 : 0);
    }
  }
  const last = rounds.at(-1) ?? [];
  const lastRank = (id: PlayerId) =>
    last.find((e) => e.playerId === id)?.rank ?? Number.POSITIVE_INFINITY;
  /** a가 b보다 앞이면 음수, 같으면 0 */
  const compare = (a: PlayerId, b: PlayerId) =>
    scores[b]! - scores[a]! || wins[b]! - wins[a]! || cmp(lastRank(a), lastRank(b));

  const ranking = ids
    .map((id) => ({
      playerId: id,
      rank: 1 + ids.filter((other) => compare(other, id) < 0).length,
      value: scores[id]!,
    }))
    .sort((a, b) => a.rank - b.rank);
  return { ranking, scores };
}

/** Infinity끼리도 0이 되게 비교한다 (Infinity - Infinity는 NaN) */
function cmp(a: number, b: number): number {
  return a === b ? 0 : a < b ? -1 : 1;
}

/** boardEntries가 내는 한 줄 = rankByValue의 입력 */
export interface BoardEntry {
  playerId: PlayerId;
  value: number;
  atMs?: number;
  record?: number;
  noRecord?: true;
  eliminated?: true;
}

/**
 * 판형 라운드 끝: 참가자마다 결과를 받아 rankByValue에 넣을 줄로 만든다. 서버(boardRound)와 혼자 플레이 로컬 루프가
 * 같은 함수를 써서 채점이 어긋나지 않는다 (ARCHITECTURE §5.2b).
 * - 게임에 `settle`이 있으면 모두의 play를 한꺼번에 넘기고, 없으면 사람마다 `result`를 부른다 (SPEC M5-61).
 *   공유 판이 있는 게임은 끝난 공유 판(`shared`)도 settle에 넘긴다 (SPEC M5-85)
 * - play가 없는 참가자(수를 두지 않음)는 `start`의 play로 채운다
 * - 훅이 던지면 그 결과는 value 0이다 (`settle`은 한 번 부르므로 모두 0). 결과에서 빠진 사람도 value 0
 * - 유한하지 않은 수는 버린다 (value는 0, atMs·record는 뺀다)
 */
export function boardEntries<Cfg, Board, Play, Shared = unknown>(
  rules: BoardRules<Cfg, Board, Play, Shared>,
  board: Board,
  participants: readonly PlayerId[],
  plays: Readonly<Record<PlayerId, Play | undefined>>,
  cfg: Cfg,
  endMs: number,
  shared?: Shared,
): BoardEntry[] {
  const full: Record<PlayerId, Play> = {};
  for (const id of participants) full[id] = plays[id] ?? rules.start(board, cfg);
  let results: Readonly<Record<PlayerId, BoardResult | undefined>>;
  if (rules.settle) {
    try {
      results = rules.settle(board, full, cfg, endMs, shared);
    } catch {
      results = {};
    }
  } else {
    const each: Record<PlayerId, BoardResult | undefined> = {};
    for (const id of participants) {
      try {
        each[id] = rules.result(board, full[id]!, cfg, endMs);
      } catch {
        each[id] = undefined;
      }
    }
    results = each;
  }
  const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
  return participants.map((playerId) => {
    const r = results[playerId];
    return {
      playerId,
      value: finite(r?.value) ? r.value : 0,
      ...(finite(r?.atMs) ? { atMs: r.atMs } : {}),
      ...(finite(r?.record) ? { record: r.record } : {}),
      ...(r?.noRecord === true ? { noRecord: true as const } : {}),
      ...(r?.eliminated === true ? { eliminated: true as const } : {}),
    };
  });
}

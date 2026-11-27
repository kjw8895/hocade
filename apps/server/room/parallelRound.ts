// A형 라운드 (ARCHITECTURE §6.1, §7): 모두 같은 시드로 같은 문제를 순서대로 풀고, 서버가 같은 generate·check로 채점한다.
// 시드는 match가 카운트다운 시작 때 round 메시지로 보낸다 (SPEC Q44). 라운드는 제한시간(endsAt)에 끝난다
import {
  createRng,
  difficultyFor,
  rankByValue,
  type AnswerResult,
  type GameModule,
  type ParallelRules,
  type Rng,
} from "@hocade/shared";
import type { RoomContext } from "./context";
import type { RoundRunner } from "./match";

/**
 * 답안은 메모리에 바로 반영하고 Storage에는 이 간격으로 묶어 저장한다 (SPEC Q48, ADR-13).
 * 저장을 기다리는 타이머가 있는 동안 DO는 Hibernation에 들지 않으므로, 잃을 수 있는 것은 배포·장애로 끊긴 순간의 이 시간만큼뿐이다
 */
export const ANSWER_SAVE_DELAY_MS = 2_000;

/** 방마다 만든 문제 목록. rng를 이어 쓰며 필요한 번호까지 늘린다 (generate는 index 순서대로 같은 rng를 쓴다) */
interface PuzzleCache {
  key: string;
  rng: Rng;
  puzzles: unknown[];
}
const puzzleCaches = new WeakMap<RoomContext, PuzzleCache>();
const pendingSaves = new WeakMap<RoomContext, ReturnType<typeof setTimeout>>();

function parallelRules(game: GameModule): ParallelRules | null {
  return game.manifest.kind === "parallel" ? (game.rules as ParallelRules) : null;
}

/** q번 문제. 클라이언트와 같게 createRng(seed)로 0번부터 차례로 generate한다. 메모리가 지워졌으면 처음부터 다시 만든다 */
function puzzleAt(
  ctx: RoomContext,
  rules: ParallelRules,
  gameId: string,
  seed: number,
  difficulty: string,
  q: number,
): unknown {
  const key = `${gameId}:${seed}:${difficulty}`;
  let cache = puzzleCaches.get(ctx);
  if (cache?.key !== key) {
    cache = { key, rng: createRng(seed), puzzles: [] };
    puzzleCaches.set(ctx, cache);
  }
  const cfg = rules.config(difficulty);
  while (cache.puzzles.length <= q) {
    cache.puzzles.push(rules.generate(cache.rng, cfg, cache.puzzles.length));
  }
  return cache.puzzles[q];
}

/** 클라이언트가 보낸 답은 모양을 믿을 수 없다. check가 던지면 오답 */
function safeCheck(rules: ParallelRules, puzzle: unknown, answer: unknown): boolean {
  try {
    return rules.check(puzzle, answer) === true;
  } catch {
    return false;
  }
}

/** 답에서 채점에 쓸 숫자 (ParallelRules.value). 훅이 없거나 던지거나 유한한 수가 아니면 undefined */
export function safeValue(
  rules: ParallelRules,
  puzzle: unknown,
  answer: unknown,
): number | undefined {
  if (!rules.value) return undefined;
  try {
    const v = rules.value(puzzle, answer);
    return typeof v === "number" && Number.isFinite(v) ? v : undefined;
  } catch {
    return undefined;
  }
}

/** 순위표에 함께 실을 기록 (ParallelRules.record). 훅이 없거나 던지거나 유한한 수가 아니면 undefined */
export function safeRecord(
  rules: ParallelRules,
  results: readonly AnswerResult[],
  cfg: unknown,
): number | undefined {
  if (!rules.record) return undefined;
  try {
    const r = rules.record(results, cfg);
    return typeof r === "number" && Number.isFinite(r) ? r : undefined;
  } catch {
    return undefined;
  }
}

/** 저장을 기다리는 타이머가 없으면 하나 건다. 그 사이 라운드가 끝나거나 방이 정리됐으면 저장하지 않는다 */
function saveSoon(ctx: RoomContext, round: number): void {
  if (pendingSaves.has(ctx)) return;
  const timer = setTimeout(() => {
    pendingSaves.delete(ctx);
    if (ctx.state.phase !== "playing" || ctx.state.parallel?.round !== round) return;
    ctx.save().catch((err: unknown) => console.error("answer save failed", err));
  }, ANSWER_SAVE_DELAY_MS);
  pendingSaves.set(ctx, timer);
}

function cancelSave(ctx: RoomContext): void {
  clearTimeout(pendingSaves.get(ctx));
  pendingSaves.delete(ctx);
}

export const parallelRound: RoundRunner = {
  /** 플레이 시작: 지금 자리에 있는 사람을 참가자로 정하고 빈 답안지를 만든다 */
  async start(ctx, game) {
    const state = ctx.state;
    cancelSave(ctx);
    state.parallel = {
      round: state.match!.round,
      difficulty: difficultyFor(game, state.settings.difficulty),
      participants: state.players.map((p) => p.id),
      answers: {},
    };
    await ctx.save();
  },

  /**
   * answer 채점. 받는 것: 지금 라운드, 참가자, 제한시간(endsAt) 전, q = 그 사람이 지금까지 낸 답 수 (문제당 한 번, 순서대로, SPEC Q46).
   * 그 밖은 조용히 무시한다. 정답 여부는 클라이언트도 같은 check로 알 수 있어 따로 알리지 않는다.
   * atMs는 서버가 받은 시각 기준 (플레이 시작 = endsAt - 제한시간)
   */
  onMessage(ctx, game, player, msg) {
    const state = ctx.state;
    const round = state.parallel;
    const rules = parallelRules(game);
    if (msg.t !== "answer" || !round || !rules || !state.match || state.endsAt === null) return;
    if (msg.round !== round.round || round.round !== state.match.round) return;
    if (!round.participants.includes(player.playerId)) return;
    const now = Date.now();
    if (now >= state.endsAt) return;
    const answers = (round.answers[player.playerId] ??= []);
    if (msg.q !== answers.length) return;
    const puzzle = puzzleAt(
      ctx,
      rules,
      game.manifest.id,
      state.match.seed,
      round.difficulty,
      msg.q,
    );
    const playStart = state.endsAt - game.manifest.durationSec * 1000;
    const result: AnswerResult = {
      q: msg.q,
      correct: safeCheck(rules, puzzle, msg.a),
      atMs: now - playStart,
    };
    // 게임이 답에서 뽑는 값 (10초세기: 브라우저가 잰 기록). 검증은 게임 score가 atMs와 비교해 한다
    const value = safeValue(rules, puzzle, msg.a);
    if (value !== undefined) result.value = value;
    answers.push(result);
    saveSoon(ctx, round.round);
  },

  // 경기 중 이탈은 따로 처리하지 않는다: 입력이 없는 참가자와 같아 그 라운드는 그대로 집계된다 (SPEC Q19)
  onDisconnect() {},

  /**
   * 제한시간 끝: 참가자마다 score(답안)를 매기고 manifest.scoring.order로 순위를 정한다.
   * 같은 점수의 처리는 게임의 tieBreak이 정한다 (SPEC Q47). earliest 게임은 "먼저 도달한 사람"을
   * 마지막 답을 낸 시각(atMs)으로 가른다 — 같은 점수라면 더 일찍 끝낸 쪽이 위다.
   * 답을 하나도 내지 않은 참가자는 atMs가 없어 가장 뒤가 된다.
   * 게임에 record 훅이 있으면 순위표에 기록을 함께 싣는다 (10초세기: value 오차, record 기록).
   * B형은 rules.ranking()이 순위를 직접 내므로 이 경로를 타지 않는다.
   * 방 상태 저장은 match가 이어서 한다
   */
  end(ctx, game) {
    const state = ctx.state;
    const round = state.parallel;
    const rules = parallelRules(game);
    cancelSave(ctx);
    puzzleCaches.delete(ctx);
    state.parallel = null;
    if (!round || !rules) return [];
    const cfg = rules.config(round.difficulty);
    const entries = round.participants.map((playerId) => {
      const answers = round.answers[playerId] ?? ([] as AnswerResult[]);
      const value = rules.score(answers, cfg);
      const record = safeRecord(rules, answers, cfg);
      return {
        playerId,
        value: Number.isFinite(value) ? value : 0,
        atMs: answers.at(-1)?.atMs,
        ...(record === undefined ? {} : { record }),
      };
    });
    return rankByValue(entries, game.manifest.scoring.order, game.manifest.scoring.tieBreak);
  },
};

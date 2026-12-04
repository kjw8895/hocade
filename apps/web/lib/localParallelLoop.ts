// 혼자 플레이용 문제열형 로컬 루프. 브라우저 안에서 서버(room/parallelRound.ts) 역할을 한다:
// 같은 시드로 같은 문제를 만들고, 받은 답을 같은 규칙으로 채점한다. 씬은 GameSceneContext.net으로만
// 만나므로 멀티(M3-6)에서 서버 연결로 바꿔도 씬 코드는 그대로다.
//
// 한 무대형 localLoop.ts와 달리 틱이 없다. 라운드는 제한시간 타이머 하나로 끝난다.
import type {
  AnswerResult,
  GameManifest,
  GameSceneContext,
  ParallelRules,
  PlayerId,
  RankEntry,
} from "@hocade/shared";
import { createRng } from "@hocade/shared";

/** peek()이 돌려주는 진행 상황 (디버그·E2E용) */
export interface ParallelProgress {
  /** 다음에 받을 문제 번호 = 지금까지 낸 답 수 */
  q: number;
  results: readonly AnswerResult[];
  score: number;
  /** 플레이 종료 시각. start() 전에는 null */
  endsAt: number | null;
  over: boolean;
}

export interface LocalParallelLoop {
  net: GameSceneContext["net"];
  start(): void;
  stop(): void;
  peek(): ParallelProgress;
}

export interface LocalParallelLoopOptions<Cfg, Puzzle> {
  manifest: GameManifest;
  rules: ParallelRules<Cfg, Puzzle, unknown>;
  difficulty: string;
  seed: number;
  me: PlayerId;
  onEnd(ranking: RankEntry[]): void;
}

export function createLocalParallelLoop<Cfg, Puzzle>(
  opts: LocalParallelLoopOptions<Cfg, Puzzle>,
): LocalParallelLoop {
  const { manifest, rules, me } = opts;
  const cfg = rules.config(opts.difficulty);
  // 서버 puzzleAt과 같은 규약: 시드 하나로 만든 Rng를 0번부터 차례로 이어 쓴다
  const rng = createRng(opts.seed);
  const puzzles: Puzzle[] = [];
  const results: AnswerResult[] = [];
  const listeners = new Set<(s: unknown) => void>();
  let startedAt: number | null = null;
  let endsAt: number | null = null;
  let over = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const puzzleAt = (q: number): Puzzle => {
    while (puzzles.length <= q) puzzles.push(rules.generate(rng, cfg, puzzles.length));
    return puzzles[q]!;
  };

  const progress = (): ParallelProgress => ({
    q: results.length,
    results: [...results],
    score: rules.score(results, cfg),
    endsAt,
    over,
  });

  const broadcast = () => {
    const snap = { q: results.length };
    for (const cb of listeners) cb(snap);
  };

  const finish = () => {
    if (over) return;
    over = true;
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    const record = safeRecord(rules, results, cfg);
    const eliminated = safeEliminated(rules, results, cfg);
    // 혼자라 탈락해도 rank 1(= 인원 수)이다. 화면은 eliminated로 "탈락"을 보여 준다
    opts.onEnd([
      {
        playerId: me,
        rank: 1,
        value: rules.score(results, cfg),
        ...(record === undefined ? {} : { record }),
        ...(eliminated ? { eliminated: true as const } : {}),
      },
    ]);
  };

  return {
    net: {
      /**
       * 씬이 보내는 답안. 서버 parallelRound.onMessage와 같은 조건으로만 받는다:
       * 아직 끝나지 않았고, 제한시간 전이고, q가 지금까지 낸 답 수와 같을 때 (SPEC Q46).
       * 그 밖은 조용히 무시한다
       */
      send(msg) {
        if (over || startedAt === null || endsAt === null) return;
        if (Date.now() >= endsAt) return;
        if (typeof msg !== "object" || msg === null) return;
        const m = msg as { q?: unknown; a?: unknown };
        if (typeof m.q !== "number" || m.q !== results.length) return;
        const puzzle = puzzleAt(m.q);
        const result: AnswerResult = {
          q: m.q,
          correct: safeCheck(rules, puzzle, m.a),
          atMs: Date.now() - startedAt,
        };
        const value = safeValue(rules, puzzle, m.a);
        if (value !== undefined) result.value = value;
        results.push(result);
        broadcast();
      },
      onSnapshot(cb) {
        listeners.add(cb);
        cb({ q: results.length }); // 구독 즉시 현재 진행
        return () => listeners.delete(cb);
      },
    },

    start() {
      if (startedAt !== null) return;
      startedAt = Date.now();
      endsAt = startedAt + manifest.durationSec * 1000;
      timer = setTimeout(finish, manifest.durationSec * 1000);
    },

    stop() {
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
      over = true;
    },

    peek: progress,
  };
}

/** 씬이 보낸 답은 모양을 믿을 수 없다. check가 던지면 오답 (서버 safeCheck와 같다) */
function safeCheck<Cfg, Puzzle>(
  rules: ParallelRules<Cfg, Puzzle, unknown>,
  puzzle: Puzzle,
  answer: unknown,
): boolean {
  try {
    return rules.check(puzzle, answer) === true;
  } catch {
    return false;
  }
}

/** 답에서 채점에 쓸 숫자 (서버 safeValue와 같다). 훅이 없거나 던지거나 유한한 수가 아니면 undefined */
function safeValue<Cfg, Puzzle>(
  rules: ParallelRules<Cfg, Puzzle, unknown>,
  puzzle: Puzzle,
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

/** 순위표에 함께 실을 기록 (서버 safeRecord와 같다) */
function safeRecord<Cfg, Puzzle>(
  rules: ParallelRules<Cfg, Puzzle, unknown>,
  results: readonly AnswerResult[],
  cfg: Cfg,
): number | undefined {
  if (!rules.record) return undefined;
  try {
    const r = rules.record(results, cfg);
    return typeof r === "number" && Number.isFinite(r) ? r : undefined;
  } catch {
    return undefined;
  }
}

/** 탈락인지 (서버 safeEliminated와 같다). 훅이 없거나 던지거나 true가 아니면 false */
function safeEliminated<Cfg, Puzzle>(
  rules: ParallelRules<Cfg, Puzzle, unknown>,
  results: readonly AnswerResult[],
  cfg: Cfg,
): boolean {
  if (!rules.eliminated) return false;
  try {
    return rules.eliminated(results, cfg) === true;
  } catch {
    return false;
  }
}

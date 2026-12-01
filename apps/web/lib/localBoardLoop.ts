// 혼자 플레이용 A형 판형 로컬 루프. 브라우저 안에서 서버(room/boardRound.ts) 역할을 한다:
// 같은 시드로 같은 판을 만들고, 받은 수를 같은 rules.move로 반영해 제한시간에 서버와 같은 boardEntries
// (settle이 있으면 그것, 없으면 rules.result)로 채점한다. 게임에 done 훅과 allDoneEndSec가 있으면 서버처럼
// 끝난 뒤 그 초 뒤에 채점한다 (혼자라 "모두 끝남" = 내가 끝남, SPEC M5-69).
// 씬은 GameSceneContext.net으로만 만나므로 멀티에서 서버 연결로 바꿔도 씬 코드는 그대로다.
import type {
  BoardRules,
  GameManifest,
  GameSceneContext,
  PlayerId,
  RankEntry,
} from "@hocade/shared";
import { boardEntries, createRng, rankByValue } from "@hocade/shared";

/** peek()이 돌려주는 진행 상황 (디버그·E2E용) */
export interface BoardProgress {
  /** 다음에 받을 수 번호 = 지금까지 보낸 수 */
  q: number;
  /** 내 상태 (게임 rules.move가 만든 값) */
  play: unknown;
  /** 플레이 종료 시각. start() 전에는 null. 끝나서 당겨지면 당긴 시각 (SPEC M5-69) */
  endsAt: number | null;
  over: boolean;
}

export interface LocalBoardLoop {
  net: GameSceneContext["net"];
  start(): void;
  stop(): void;
  peek(): BoardProgress;
}

export interface LocalBoardLoopOptions<Cfg, Board, Play> {
  manifest: GameManifest;
  rules: BoardRules<Cfg, Board, Play>;
  difficulty: string;
  seed: number;
  me: PlayerId;
  onEnd(ranking: RankEntry[]): void;
}

export function createLocalBoardLoop<Cfg, Board, Play>(
  opts: LocalBoardLoopOptions<Cfg, Board, Play>,
): LocalBoardLoop {
  const { manifest, rules, me } = opts;
  const cfg = rules.config(opts.difficulty);
  // 서버 boardRound와 같은 규약: 시드로 만든 Rng 하나로 판을 만든다
  const board = rules.board(createRng(opts.seed), cfg);
  const endMs = manifest.durationSec * 1000;
  let play = rules.start(board, cfg);
  let q = 0;
  let startedAt: number | null = null;
  let endsAt: number | null = null;
  let over = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<(s: unknown) => void>();

  const broadcast = () => {
    for (const cb of listeners) cb({ q });
  };

  const finish = () => {
    if (over) return;
    over = true;
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    // 서버 boardRound.end와 같은 함수로 채점한다. 혼자라 순위는 늘 1등이다
    const entries = boardEntries(rules, board, [me], { [me]: play }, cfg, endMs);
    opts.onEnd(rankByValue(entries, manifest.scoring.order, manifest.scoring.tieBreak));
  };

  /** 서버 match.finishRoundAfter와 같은 규칙: 새 마감 = min(지금 + allDoneEndSec, 지금 마감) */
  const finishSoonIfDone = () => {
    const after = manifest.allDoneEndSec;
    if (after === undefined || !rules.done || endsAt === null || over) return;
    let done: boolean;
    try {
      done = rules.done(board, play, cfg) === true;
    } catch {
      done = false;
    }
    if (!done) return;
    const at = Math.min(endsAt, Date.now() + after * 1000);
    if (at >= endsAt) return;
    endsAt = at;
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(finish, Math.max(0, at - Date.now()));
  };

  return {
    net: {
      /**
       * 씬이 보내는 수. 서버 boardRound.onMessage와 같은 조건으로만 받는다:
       * 아직 끝나지 않았고, 제한시간 전이고, q가 지금까지 보낸 수와 같을 때 (SPEC Q46).
       * 받을지(시간 전, 제출 뒤)는 게임 move가 정하고, 던지면 반영하지 않는다
       */
      send(msg) {
        if (over || startedAt === null || endsAt === null) return;
        if (Date.now() >= endsAt) return;
        if (typeof msg !== "object" || msg === null) return;
        const m = msg as { q?: unknown; a?: unknown };
        if (typeof m.q !== "number" || m.q !== q) return;
        q += 1;
        try {
          play = rules.move(board, play, m.a, Date.now() - startedAt, cfg);
        } catch {
          // 모양을 믿을 수 없는 수: 반영하지 않는다
        }
        broadcast();
        finishSoonIfDone();
      },
      onSnapshot(cb) {
        listeners.add(cb);
        cb({ q }); // 구독 즉시 현재 진행
        return () => listeners.delete(cb);
      },
    },

    start() {
      if (startedAt !== null) return;
      startedAt = Date.now();
      endsAt = startedAt + endMs;
      timer = setTimeout(finish, endMs);
    },

    stop() {
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
      over = true;
    },

    peek: () => ({ q, play, endsAt, over }),
  };
}

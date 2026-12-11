// 혼자 플레이용 판형 로컬 루프. 브라우저 안에서 서버(room/boardRound.ts) 역할을 한다:
// 같은 시드로 같은 판을 만들고, 받은 수를 같은 rules.move로 반영해 제한시간에 서버와 같은 boardEntries
// (settle이 있으면 그것, 없으면 rules.result)로 채점한다. 게임에 done 훅과 allDoneEndSec가 있으면 서버처럼
// 끝난 뒤 그 초 뒤에 채점한다 (혼자라 "모두 끝남" = 내가 끝남, SPEC M5-69).
// 공유 판이 있는 게임(rules.shared·share, SPEC M5-85)은 같은 shareMove로 공유 판에도 반영해 snapshot으로 넘기고,
// 그 판으로 채점한다. 판정이 곧 이 루프라 snapshot과 confirmed가 같다 (멀티의 boardNet과 같은 모양).
// 데모 봇(others)은 act()로 공유 판에만 수를 두고, 채점에는 시작 play로 함께 들어간다 (땅따먹기 데모, SPEC M5-86).
// 씬은 GameSceneContext.net으로만 만나므로 멀티에서 서버 연결로 바꿔도 씬 코드는 그대로다.
import type {
  BoardRules,
  GameManifest,
  GameSceneContext,
  PlayerId,
  PlayerSlot,
  RankEntry,
} from "@hocade/shared";
import { boardEntries, createRng, hasSharedBoard, rankByValue, shareMove } from "@hocade/shared";

/** peek()이 돌려주는 진행 상황 (디버그·E2E용) */
export interface BoardProgress {
  /** 다음에 받을 수 번호 = 지금까지 보낸 수 */
  q: number;
  /** 내 상태 (게임 rules.move가 만든 값) */
  play: unknown;
  /** 공유 판 (공유 판이 있는 게임만, SPEC M5-85) */
  shared?: unknown;
  /** 플레이 종료 시각. start() 전에는 null. 끝나서 당겨지면 당긴 시각 (SPEC M5-69) */
  endsAt: number | null;
  over: boolean;
}

export interface LocalBoardLoop {
  net: GameSceneContext["net"];
  start(): void;
  stop(): void;
  peek(): BoardProgress;
  /**
   * 데모 봇의 수 하나를 공유 판에 반영한다 (공유 판이 없는 게임이면 아무 일도 없다).
   * 내 수와 같은 조건(시작 뒤, 마감 전)에만 받는다
   */
  act(who: PlayerSlot, move: unknown): void;
  /** 지금까지 받은 수 (받은 순서). 오늘의 도전이 완주 확인용으로 서버에 보낸다 (SPEC M10-9) */
  moves(): unknown[];
}

export interface LocalBoardLoopOptions<Cfg, Board, Play> {
  manifest: GameManifest;
  rules: BoardRules<Cfg, Board, Play>;
  difficulty: string;
  seed: number;
  me: PlayerId;
  /** 판에 넘길 인원 (SPEC M5-85). 데모는 봇을 포함한 인원, 없으면 1 */
  playerCount?: number;
  /** 내 자리 번호 (공유 판에 적는 값). 없으면 0 */
  myIndex?: number;
  /** 함께 채점할 다른 참가자(데모 봇). play는 시작 상태 그대로라 공유 판으로 채점하는 게임에만 뜻이 있다 */
  others?: readonly PlayerId[];
  /** 제한시간(초). 없으면 manifest.durationSec. 오늘의 도전은 10분이다 (SPEC M10-9) */
  durationSec?: number;
  /** 끝나면(done) allDoneEndSec를 기다리지 않고 바로 채점한다 (오늘의 도전: 완주 시각이 곧 기록) */
  endOnDone?: boolean;
  onEnd(ranking: RankEntry[]): void;
}

export function createLocalBoardLoop<Cfg, Board, Play>(
  opts: LocalBoardLoopOptions<Cfg, Board, Play>,
): LocalBoardLoop {
  const { manifest, rules, me } = opts;
  const cfg = rules.config(opts.difficulty);
  // 서버 boardRound와 같은 규약: 시드로 만든 Rng 하나와 인원으로 판을 만든다
  const board = rules.board(createRng(opts.seed), cfg, opts.playerCount ?? 1);
  const endMs = (opts.durationSec ?? manifest.durationSec) * 1000;
  let play = rules.start(board, cfg);
  const who = { id: me, index: opts.myIndex ?? 0 };
  let shared: unknown = hasSharedBoard(rules) ? rules.shared(board, cfg) : undefined;
  let q = 0;
  const accepted: unknown[] = [];
  let startedAt: number | null = null;
  let endsAt: number | null = null;
  let over = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<(s: unknown) => void>();

  /** 공유 판이 있으면 그 판, 없으면 지금까지 보낸 수 */
  const snapshot = () => (shared !== undefined ? shared : { q });
  const broadcast = () => {
    const s = snapshot();
    for (const cb of listeners) cb(s);
  };

  const finish = () => {
    if (over) return;
    over = true;
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    // 서버 boardRound.end와 같은 함수로 채점한다. 봇이 없으면 순위는 늘 1등이다
    const others = opts.others ?? [];
    const plays: Record<PlayerId, Play> = { [me]: play };
    for (const id of others) plays[id] = rules.start(board, cfg);
    const entries = boardEntries(rules, board, [me, ...others], plays, cfg, endMs, shared);
    opts.onEnd(rankByValue(entries, manifest.scoring.order, manifest.scoring.tieBreak));
  };

  /** 서버 match.finishRoundAfter와 같은 규칙: 새 마감 = min(지금 + allDoneEndSec, 지금 마감) */
  const finishSoonIfDone = () => {
    const after = opts.endOnDone ? 0 : manifest.allDoneEndSec;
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

  /** 서버처럼 시작 뒤·마감 전에만 수를 받는다 */
  const open = () => !over && startedAt !== null && endsAt !== null && Date.now() < endsAt;

  return {
    net: {
      /**
       * 씬이 보내는 수. 서버 boardRound.onMessage와 같은 조건으로만 받는다:
       * 아직 끝나지 않았고, 제한시간 전이고, q가 지금까지 보낸 수와 같을 때 (SPEC Q46).
       * 받을지(시간 전, 제출 뒤)는 게임 move가 정하고, 던지면 반영하지 않는다
       */
      send(msg) {
        if (!open()) return;
        if (typeof msg !== "object" || msg === null) return;
        const m = msg as { q?: unknown; a?: unknown };
        if (typeof m.q !== "number" || m.q !== q) return;
        q += 1;
        accepted.push(m.a);
        const atMs = Date.now() - startedAt!;
        try {
          play = rules.move(board, play, m.a, atMs, cfg);
        } catch {
          // 모양을 믿을 수 없는 수: 반영하지 않는다
        }
        if (shared !== undefined) shared = shareMove(rules, board, shared, who, m.a, atMs, cfg);
        broadcast();
        finishSoonIfDone();
      },
      onSnapshot(cb) {
        listeners.add(cb);
        cb(snapshot()); // 구독 즉시 현재 진행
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

    act(other, move) {
      if (!open() || shared === undefined) return;
      shared = shareMove(rules, board, shared, other, move, Date.now() - startedAt!, cfg);
      broadcast();
    },

    moves: () => accepted.slice(),

    peek: () => ({ q, play, endsAt, over, ...(shared !== undefined ? { shared } : {}) }),
  };
}

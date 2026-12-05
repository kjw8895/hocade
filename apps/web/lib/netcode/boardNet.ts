// 판형 공유 판 연결 (SPEC M5-85, ADR-48, ARCHITECTURE §7). 공유 판이 있는 판형 게임(rules.shared·share)만 쓴다.
//   보내기: 씬이 보낸 {q, a}를 answer 메시지로 올리고, 아직 서버가 반영했다고 알리지 않은(ack 전) 내 수로 들고 있는다
//   받기:   서버 board 메시지(공유 판 + 사람마다 반영된 수 개수 ack)를 확인된 판으로 둔다
//   그리기: 확인된 판 위에 ack 뒤의 내 수를 같은 shareMove로 겹친 판 = snapshot, 서버 판 = confirmed
// 서버도 내 수를 같은 순서로 같은 함수에 넣으므로, 남이 같은 칸을 건드리지 않으면 내 화면은 한 번도 고쳐지지 않는다.
// 처음 판은 서버처럼 시드·경기 시작 인원으로 만든다 (처음 판은 서버가 보내지 않는다)
import {
  createRng,
  shareMove,
  type BoardRules,
  type GameSceneContext,
  type PlayerSlot,
} from "@hocade/shared";

type Listener = (snapshot: unknown, confirmed?: unknown) => void;

/** 서버 board 메시지에서 쓰는 부분 */
export interface BoardIn {
  round: number;
  s: unknown;
  ack: Readonly<Record<string, number>>;
}

export interface BoardNetOptions<Cfg, Board, Play, Shared> {
  rules: BoardRules<Cfg, Board, Play, Shared> &
    Required<Pick<BoardRules<Cfg, Board, Play, Shared>, "shared" | "share">>;
  /** 나 (자리 번호는 서버가 공유 판에 적는 값과 같아야 한다) */
  me: PlayerSlot;
  round: number;
  seed: number;
  difficulty: string;
  /** 경기 시작 인원 (round 메시지의 players) */
  playerCount: number;
  /** answer 메시지 보내기 */
  send(msg: { t: "answer"; round: number; q: number; a: unknown }): void;
  /** 플레이 시작 기준 지금 서버 시각(ms). 내 수를 겹칠 때 share의 atMs로 넘긴다 */
  nowMs(): number;
}

export interface BoardNet {
  net: GameSceneContext["net"];
  receive(msg: BoardIn): void;
  /** 디버그·E2E: 서버 판과 그릴 판, 아직 ack 전인 내 수의 개수 */
  peek(): { confirmed: unknown; drawn: unknown; pending: number };
  dispose(): void;
}

export function createBoardNet<Cfg, Board, Play, Shared>(
  opts: BoardNetOptions<Cfg, Board, Play, Shared>,
): BoardNet {
  const { rules, me } = opts;
  const cfg = rules.config(opts.difficulty);
  const board = rules.board(createRng(opts.seed), cfg, opts.playerCount);
  let confirmed: Shared = rules.shared(board, cfg);
  /** 내가 보낸 수 중 서버가 아직 반영했다고 알리지 않은 것 (q 순서) */
  let pending: { q: number; a: unknown; atMs: number }[] = [];
  let drawn: Shared = confirmed;
  const listeners = new Set<Listener>();
  let disposed = false;

  const redraw = () => {
    let sh = confirmed;
    for (const m of pending) sh = shareMove(rules, board, sh, me, m.a, m.atMs, cfg);
    drawn = sh;
    for (const cb of listeners) cb(drawn, confirmed);
  };

  return {
    net: {
      send(payload) {
        if (disposed) return;
        const m = payload as { q?: unknown; a?: unknown } | null;
        if (typeof m?.q !== "number") return;
        opts.send({ t: "answer", round: opts.round, q: m.q, a: m.a });
        pending.push({ q: m.q, a: m.a, atMs: opts.nowMs() });
        redraw();
      },
      onSnapshot(cb) {
        listeners.add(cb);
        cb(drawn, confirmed);
        return () => listeners.delete(cb);
      },
    },
    receive(msg) {
      if (disposed || msg.round !== opts.round) return;
      confirmed = msg.s as Shared;
      const acked = msg.ack[me.id] ?? 0;
      pending = pending.filter((m) => m.q >= acked);
      redraw();
    },
    peek: () => ({ confirmed, drawn, pending: pending.length }),
    dispose() {
      disposed = true;
      listeners.clear();
    },
  };
}

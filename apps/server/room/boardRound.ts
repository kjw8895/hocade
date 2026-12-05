// 판형 라운드 (ARCHITECTURE §5.2b·§7, ADR-21): 라운드에 판 하나를 모두가 같은 시드로 받고,
// 각자 수(move)를 answer 메시지로 순서대로 보낸다. 서버는 참가자별 play를 들고 같은 rules.move로 반영하고,
// 제한시간(endsAt)에 rules.result(또는 모두를 한꺼번에 보는 settle)로 순위를 낸다. 시드는 match가 카운트다운 시작 때 round로 보낸다 (SPEC Q44)
// 공유 판이 있는 게임(rules.shared·share, SPEC M5-85·ADR-48)은 받은 순서대로 공유 판에도 반영하고, 바뀌면 모아서
// BOARD_SEND_MS마다 board 메시지로 모두에게 보낸다. 판은 경기 시작 인원(match.playerCount)으로 만든다
import {
  BOARD_SEND_MS,
  boardEntries,
  createRng,
  difficultyFor,
  hasSharedBoard,
  rankByValue,
  shareMove,
  type BoardRules,
  type GameModule,
} from "@hocade/shared";
import { cancelSave, saveSoon } from "./answerSave";
import type { RoomContext } from "./context";
import { finishRoundAfter, matchPlayerCount, playStartAt, type RoundRunner } from "./match";

/** 방마다 만든 판. 메모리가 지워졌으면 저장된 시드로 다시 만든다 */
const boardCaches = new WeakMap<RoomContext, { key: string; board: unknown }>();

function boardRules(game: GameModule): BoardRules | null {
  return game.manifest.kind === "board" ? (game.rules as BoardRules) : null;
}

function boardOf(
  ctx: RoomContext,
  rules: BoardRules,
  gameId: string,
  seed: number,
  difficulty: string,
): unknown {
  const players = matchPlayerCount(ctx);
  const key = `${gameId}:${seed}:${difficulty}:${players}`;
  const cached = boardCaches.get(ctx);
  if (cached?.key === key) return cached.board;
  const board = rules.board(createRng(seed), rules.config(difficulty), players);
  boardCaches.set(ctx, { key, board });
  return board;
}

/** 공유 판을 보내려고 기다리는 타이머 (방마다 하나). 바뀐 판을 모아서 BOARD_SEND_MS 뒤에 한 번 보낸다 (SPEC Q123) */
const pendingSends = new WeakMap<RoomContext, ReturnType<typeof setTimeout>>();

/** 지금 공유 판 메시지. 공유 판이 없는 라운드면 null */
function boardMessage(ctx: RoomContext) {
  const round = ctx.state.board;
  if (!round || round.shared === undefined) return null;
  return { t: "board" as const, round: round.round, s: round.shared, ack: { ...round.moves } };
}

function sendSoon(ctx: RoomContext): void {
  if (pendingSends.has(ctx)) return;
  const timer = setTimeout(() => {
    pendingSends.delete(ctx);
    if (ctx.state.phase !== "playing") return;
    const msg = boardMessage(ctx);
    if (msg) ctx.broadcast(msg);
  }, BOARD_SEND_MS);
  pendingSends.set(ctx, timer);
}

function cancelSend(ctx: RoomContext): void {
  clearTimeout(pendingSends.get(ctx));
  pendingSends.delete(ctx);
}

/** 참가자가 모두 끝났는가 (done 훅). 훅이 던지면 끝나지 않은 것으로 본다 */
function allDone(
  rules: BoardRules,
  board: unknown,
  participants: readonly string[],
  plays: Readonly<Record<string, unknown>>,
  cfg: unknown,
): boolean {
  return participants.every((id) => {
    try {
      return rules.done!(board, plays[id] ?? rules.start(board, cfg), cfg) === true;
    } catch {
      return false;
    }
  });
}

export const boardRound: RoundRunner = {
  /** 플레이 시작: 지금 자리에 있는 사람을 참가자로 정하고 시작 play를 만든다 */
  async start(ctx, game) {
    const state = ctx.state;
    const rules = boardRules(game);
    cancelSave(ctx);
    cancelSend(ctx);
    const difficulty = difficultyFor(game, state.settings.difficulty);
    const participants = state.players.map((p) => p.id);
    const plays: Record<string, unknown> = {};
    let shared: unknown;
    if (rules) {
      const board = boardOf(ctx, rules, game.manifest.id, state.match!.seed, difficulty);
      const cfg = rules.config(difficulty);
      for (const id of participants) plays[id] = rules.start(board, cfg);
      // 처음 공유 판은 브라우저도 같은 시드·인원으로 만들 수 있어 보내지 않는다. 재접속은 resendRound가 지금 판을 보낸다
      if (hasSharedBoard(rules)) shared = rules.shared(board, cfg);
    }
    state.board = {
      round: state.match!.round,
      difficulty,
      participants,
      plays,
      moves: {},
      ...(shared !== undefined ? { shared } : {}),
    };
    await ctx.save();
  },

  /**
   * 수 하나. 받는 것: 지금 라운드, 참가자, 제한시간(endsAt) 전, q = 그 사람이 지금까지 보낸 수 (순서대로 한 번씩, SPEC Q46).
   * 그 밖은 조용히 무시한다. 수를 받을지(시간 전, 제출 뒤, 잘못된 카드)는 게임 rules.move가 정하고,
   * 던지면 그 수는 반영하지 않는다. atMs는 서버가 받은 시각 기준 (플레이 시작 = 원래 종료 시각 - 제한시간, match.playStartAt).
   * 매니페스트 lateMs가 있으면 마감 뒤 그만큼 안에 도착한 수도 받는다 (SPEC Q122, 플레이 끝 알람도 그만큼 늦다).
   * 공유 판이 있으면 같은 수를 받은 순서대로 공유 판에 반영하고 곧 모두에게 보낸다 (SPEC M5-85).
   * 게임에 done 훅과 매니페스트 allDoneEndSec가 있으면 수를 반영한 뒤 참가자가 모두 끝났는지 보고,
   * 그렇다면 그 초 뒤로 마감을 당긴다 (SPEC M5-69)
   */
  async onMessage(ctx, game, player, msg) {
    const state = ctx.state;
    const round = state.board;
    const rules = boardRules(game);
    if (msg.t !== "answer" || !round || !rules || !state.match || state.endsAt === null) return;
    if (msg.round !== round.round || round.round !== state.match.round) return;
    if (!round.participants.includes(player.playerId)) return;
    const now = Date.now();
    if (now >= state.endsAt + (game.manifest.lateMs ?? 0)) return;
    const count = round.moves[player.playerId] ?? 0;
    if (msg.q !== count) return;
    round.moves[player.playerId] = count + 1;
    const board = boardOf(ctx, rules, game.manifest.id, state.match.seed, round.difficulty);
    const playStart = playStartAt(ctx, game);
    const cfg = rules.config(round.difficulty);
    try {
      round.plays[player.playerId] = rules.move(
        board,
        round.plays[player.playerId],
        msg.a,
        now - playStart,
        cfg,
      );
    } catch {
      // 모양을 믿을 수 없는 수: 반영하지 않는다 (순번은 넘어간다)
    }
    if (round.shared !== undefined) {
      const index = state.players.find((p) => p.id === player.playerId)?.index ?? 0;
      const who = { id: player.playerId, index };
      round.shared = shareMove(rules, board, round.shared, who, msg.a, now - playStart, cfg);
    }
    // 순번(ack)이 바뀌었으니 공유 판은 그대로여도 보낸다: 브라우저가 겹쳐 그리던 내 수를 내려놓는다
    if (round.shared !== undefined) sendSoon(ctx);
    saveSoon(ctx, () => ctx.state.board?.round === round.round);
    const after = game.manifest.allDoneEndSec;
    if (
      after !== undefined &&
      rules.done &&
      allDone(rules, board, round.participants, round.plays, cfg)
    ) {
      await finishRoundAfter(ctx, round.round, after * 1000);
    }
  },

  /** 경기 중 재접속: 지금 공유 판을 바로 보낸다 (처음 판은 시드로 만들 수 있지만 그 뒤에 둔 수는 모른다, SPEC M5-85) */
  resend(ctx, _game, player) {
    if (ctx.state.phase !== "playing") return;
    const msg = boardMessage(ctx);
    if (msg) ctx.send(player.playerId, msg);
  },

  // 경기 중 이탈은 따로 처리하지 않는다: 수가 없는 참가자와 같아 그 라운드는 그대로 집계된다 (SPEC Q19)
  onDisconnect() {},

  /**
   * 제한시간 끝: 참가자마다 결과(값·기준 시각·기록·기록 없음·탈락)를 받아 manifest.scoring으로 순위를 정한다.
   * 결과는 boardEntries가 낸다: 게임에 settle이 있으면 모두의 play를 한꺼번에(눈치 숫자, SPEC M5-61), 없으면 사람마다 result.
   * earliest 동점은 result.atMs로 가른다 (만국기: 제출 시각, 미제출은 고르기 끝). 방 상태 저장은 match가 한다
   */
  end(ctx, game) {
    const state = ctx.state;
    const round = state.board;
    const rules = boardRules(game);
    cancelSave(ctx);
    // 끝난 판을 모두에게 한 번 더 보낸다: 기다리던 전송이 있었다면 결과와 같은 판으로 맞춘다
    if (pendingSends.has(ctx)) {
      cancelSend(ctx);
      const last = boardMessage(ctx);
      if (last) ctx.broadcast(last);
    }
    state.board = null;
    if (!round || !rules || !state.match) return [];
    const board = boardOf(ctx, rules, game.manifest.id, state.match.seed, round.difficulty);
    boardCaches.delete(ctx);
    const entries = boardEntries(
      rules,
      board,
      round.participants,
      round.plays,
      rules.config(round.difficulty),
      game.manifest.durationSec * 1000,
      round.shared,
    );
    return rankByValue(entries, game.manifest.scoring.order, game.manifest.scoring.tieBreak);
  },
};

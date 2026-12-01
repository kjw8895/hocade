// 라운드별 게임 결정과 시작 가능 여부 (ARCHITECTURE §6.3). 서버(match)가 판정하고, 웹은 같은 함수로 시작 버튼을 막는다
import type { GameModule } from "./game";
import type { Rng } from "./rng";

/** 무작위 게임 라운드 (SPEC Q14) */
export const RANDOM_GAME = "random";

/** 게임 id → 게임. @hocade/games의 games 또는 테스트용 가짜 목록 */
export type GameRegistry = Readonly<Record<string, GameModule>>;

/**
 * 숨김 게임(`manifest.status === "hidden"`)을 뺀 레지스트리. 로비 선택지·무작위 후보·소개 페이지가
 * 모두 이 하나를 기준으로 한다. 진행 중 라운드의 게임이나 이름 표시는 전체 레지스트리에서 찾는다 —
 * 숨기기 전에 시작된 라운드와 저장된 방 설정이 그대로 읽혀야 한다.
 * `includeHidden`은 로컬 개발·E2E에서만 true다 (서버 `HIDDEN_GAMES`, 웹 `HOCADE_HIDDEN_GAMES`)
 */
export function selectableGames(games: GameRegistry, includeHidden: boolean): GameRegistry {
  if (includeHidden) return games;
  return Object.fromEntries(
    Object.entries(games).filter(([, g]) => g.manifest.status !== "hidden"),
  );
}

/**
 * 이 인원으로 할 수 있는 게임인지: players.min ≤ 인원 ≤ players.max (조 나누기 없음, SPEC Q20).
 * 1명이면 min = 1인 게임과 players.solo인 게임 (Q17. 눈치 숫자는 1명·3~12명, 2명 불가)
 */
export function fitsPlayers(game: GameModule, playerCount: number): boolean {
  const { min, max, solo } = game.manifest.players;
  if (playerCount === 1 && solo) return true;
  return playerCount >= min && playerCount <= max;
}

/**
 * 시작할 수 없는 라운드의 번호(0부터) 목록. 비어 있으면 시작할 수 있다 (SPEC Q15·Q17).
 * 지정 게임은 등록돼 있고 인원이 맞아야 하고, 무작위 라운드는 인원이 맞는 게임이 하나라도 있어야 한다
 */
export function blockedRounds(
  rounds: readonly string[],
  playerCount: number,
  games: GameRegistry,
): number[] {
  const anyFits = Object.values(games).some((g) => fitsPlayers(g, playerCount));
  return rounds.flatMap((slot, i) => {
    const game = slot === RANDOM_GAME ? undefined : games[slot];
    const ok =
      slot === RANDOM_GAME ? anyFits : game !== undefined && fitsPlayers(game, playerCount);
    return ok ? [] : [i];
  });
}

/**
 * 라운드 게임 id. 라운드가 시작될 때(카운트다운 진입) 그때 인원으로 부른다.
 * - 지정 게임은 인원이 맞으면 그대로. 경기 중 이탈로 인원이 맞지 않게 됐으면 무작위로 대체한다 (SPEC Q19)
 * - 무작위는 인원이 맞는 게임 중 이번 경기에서 가장 덜 나온 게임들에서 고른다. 지정 라운드로 나온 게임도 센다.
 *   그래서 후보가 모두 한 번씩 나와야 다시 섞인다 (SPEC Q14)
 * - 인원이 맞는 게임이 없으면 null: 이 라운드는 건너뛴다 (SPEC Q19)
 *
 * @param played 이번 경기에서 앞 라운드들이 한 게임 id (순서대로)
 */
export function pickRoundGame(
  slot: string,
  playerCount: number,
  played: readonly string[],
  games: GameRegistry,
  rng: Rng,
): string | null {
  const designated = slot === RANDOM_GAME ? undefined : games[slot];
  if (designated && fitsPlayers(designated, playerCount)) return slot;
  const candidates = Object.keys(games).filter((id) => fitsPlayers(games[id]!, playerCount));
  if (candidates.length === 0) return null;
  const times = (id: string) => played.filter((p) => p === id).length;
  const fewest = Math.min(...candidates.map(times));
  return rng.pick(candidates.filter((id) => times(id) === fewest));
}

/** 게임이 지원하지 않는 난이도는 기본 난이도로 대체한다. 난이도가 하나뿐인 게임은 늘 그 값 (SPEC Q3) */
export function difficultyFor(game: GameModule, wanted: string): string {
  return game.manifest.difficulties.includes(wanted) ? wanted : game.manifest.defaultDifficulty;
}

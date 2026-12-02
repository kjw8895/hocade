// 게임 소개 페이지(M6-4)가 쓰는 계산. 매니페스트에서 읽으므로 게임이 늘면 페이지도 따라 늘어난다
import { games } from "@hocade/games";
import { selectableGames, type GameManifest } from "@hocade/shared";

/**
 * 숨김 게임(`manifest.status === "hidden"`)을 보여 줄지 (M5-28). 로비 선택지(lib/lobby.ts)와
 * 소개 페이지가 같은 값을 본다. 빌드 때 next.config.ts가 박아 넣고, 배포(staging·prod)만 false다.
 * 배포 없이 KV로 숨기는 원격 설정은 두지 않는다 (ARCHITECTURE ADR-44)
 */
export const SHOW_HIDDEN_GAMES = process.env.HOCADE_HIDDEN_GAMES !== "false";

/** 소개 페이지에 싣는 게임 id (등록 순서) */
export function publicGameIds(): string[] {
  return Object.keys(selectableGames(games, SHOW_HIDDEN_GAMES));
}

export function manifestOf(id: string): GameManifest | null {
  return games[id as keyof typeof games]?.manifest ?? null;
}

/** 소개 페이지의 한 줄 정보 (인원·시간·난이도·방식) */
export interface GameFacts {
  players: { min: number; max: number };
  /** 한 라운드 길이(초) */
  durationSec: number;
  /** 고를 수 있는 난이도. 하나뿐이면 방 설정과 상관없이 고정이라 "없음"으로 보여 준다 (SPEC Q3) */
  difficulties: readonly string[];
  kind: GameManifest["kind"];
  /** 혼자서도 할 수 있는가 (SPEC Q17) */
  solo: boolean;
}

export function gameFacts(manifest: GameManifest): GameFacts {
  return {
    players: manifest.players,
    durationSec: manifest.durationSec,
    difficulties: manifest.difficulties,
    kind: manifest.kind,
    solo: manifest.players.min === 1 || manifest.players.solo === true,
  };
}

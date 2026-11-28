// 게임 소개 페이지(M6-4)가 쓰는 계산. 매니페스트에서 읽으므로 게임이 늘면 페이지도 따라 늘어난다
import { games } from "@hocade/games";
import type { GameManifest } from "@hocade/shared";

/**
 * 소개 페이지에 싣는 게임 id (등록 순서).
 * `status: "hidden"`만 뺀다 — 지역별·원격 숨김은 KV 설정(M5-7)이 따로 맡는다
 */
export function visibleIds(statuses: Record<string, GameManifest["status"]>): string[] {
  return Object.entries(statuses)
    .filter(([, status]) => status !== "hidden")
    .map(([id]) => id);
}

export function publicGameIds(): string[] {
  return visibleIds(
    Object.fromEntries(
      Object.entries(games).map(([id, game]) => [id, (game.manifest as GameManifest).status]),
    ),
  );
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
    solo: manifest.players.min === 1,
  };
}

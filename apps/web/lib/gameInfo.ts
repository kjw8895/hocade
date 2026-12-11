// 게임 소개 페이지(M6-4)가 쓰는 계산. 매니페스트에서 읽으므로 게임이 늘면 페이지도 따라 늘어난다
import { games } from "@hocade/games";
import { roomDifficultiesOf, selectableGames, type GameManifest } from "@hocade/shared";
import { DEFAULT_LOCALE, type Locale } from "./i18n/locale";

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

/**
 * 게임 소개 그림 주소 (SPEC M10-39). 그림 속 안내 글자가 화면 언어를 따르므로 언어마다 따로 찍는다
 * (`pnpm --filter @hocade/web screenshots`). 기본 언어는 처음 주소 그대로 둬 이미 공유된 미리보기가 깨지지 않는다.
 * 크기는 언어와 상관없이 같은 캔버스라 `public/games/sizes.json` 하나를 같이 쓴다
 */
export function gameShotSrc(id: string, lang: Locale): string {
  return lang === DEFAULT_LOCALE ? `/games/${id}.png` : `/games/${lang}/${id}.png`;
}

/**
 * 홈 위쪽에 흐르는 작은 게임 그림 주소 (SPEC M10-40). 소개 그림을 줄여 만든다
 * (`pnpm --filter @hocade/web screenshots`). 첫 화면에서 13장을 한꺼번에 받으므로 따로 둔다
 */
export function gameThumbSrc(id: string, lang: Locale): string {
  return gameShotSrc(id, lang).replace(/([^/]+)\.png$/, "small/$1.webp");
}

/** 작은 게임 그림의 실제 픽셀 크기 (소개 그림과 같은 9:16) */
export const GAME_THUMB_SIZE = { width: 360, height: 640 } as const;

export function manifestOf(id: string): GameManifest | null {
  return games[id as keyof typeof games]?.manifest ?? null;
}

/** 소개 페이지의 한 줄 정보 (인원·시간·난이도·방식) */
export interface GameFacts {
  players: { min: number; max: number };
  /** 한 라운드 길이(초) */
  durationSec: number;
  /**
   * 방에서 고를 수 있는 난이도. 하나뿐이면 방 설정과 상관없이 고정이라 "없음"으로 보여 준다 (SPEC Q3).
   * 오늘의 도전 전용 난이도(매우 어려움)는 넣지 않는다 (SPEC Q130)
   */
  difficulties: readonly string[];
  kind: GameManifest["kind"];
  /** 혼자서도 할 수 있는가 (SPEC Q17) */
  solo: boolean;
}

export function gameFacts(manifest: GameManifest): GameFacts {
  return {
    players: manifest.players,
    durationSec: manifest.durationSec,
    difficulties: roomDifficultiesOf(manifest),
    kind: manifest.kind,
    solo: manifest.players.min === 1 || manifest.players.solo === true,
  };
}

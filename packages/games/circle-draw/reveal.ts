// 원 그리기 공개 순서·1등·자리 배치 (docs/GAMES.md "원 그리기 › 공개"). 씬이 쓰는 순수 계산이라 Phaser 없이 테스트한다.
// 라운드 순위(RankEntry)와 시드만 보고 정하므로 모든 화면이 같은 순서로 본다.
import type { PlayerId, RankEntry } from "@hocade/shared";
import { createRng } from "@hocade/shared";

/** 공개 첫 판 전 잠깐 (공개 화면이 자리 잡는 시간) */
export const REVEAL_LEAD_MS = 400;

/** 한 명 뒤집는 간격: min(0.7초, 4초 ÷ 인원). 12명이어도 4.4초 안에 다 뒤집고 왕관까지 6초 안 */
export function flipIntervalMs(count: number): number {
  return Math.min(700, 4_000 / Math.max(count, 1));
}

export interface RevealCard {
  playerId: PlayerId;
  /** 0.1% 단위 점수. 안 그렸으면 null */
  value: number | null;
}

/** 순위 한 줄 → 점수 (안 그림은 null) */
export function valueOf(entry: RankEntry): number | null {
  return entry.eliminated ? null : entry.value;
}

/**
 * 공개 순서: 안 그린 사람 → 낮은 점수 → 높은 점수. 같은 점수(와 안 그린 사람)끼리는 라운드 시드로 섞는다.
 * 받는 순위의 줄 순서와 상관없이 같은 시드면 같은 순서다
 */
export function revealOrder(ranking: readonly RankEntry[], seed: number): RevealCard[] {
  const ids = [...ranking].sort((a, b) => (a.playerId < b.playerId ? -1 : 1));
  const shuffled = createRng(seed).shuffle(ids);
  const key = (e: RankEntry) => valueOf(e) ?? -1;
  // sort는 안정 정렬이라 같은 점수끼리는 섞은 순서가 남는다
  return shuffled
    .sort((a, b) => key(a) - key(b))
    .map((e) => ({ playerId: e.playerId, value: valueOf(e) }));
}

/** 1등: rank 1이고 탈락이 아니며 0%보다 큰 사람 (같은 점수면 여럿). 없으면 빈 목록 */
export function winnersOf(ranking: readonly RankEntry[]): PlayerId[] {
  return ranking.filter((e) => e.rank === 1 && !e.eliminated && e.value > 0).map((e) => e.playerId);
}

/** 자리 줄: 4명까지 한 줄, 5명부터 두 줄(위 줄이 같거나 하나 많다. 한 줄 최대 6명). 눈치 숫자와 같다 */
export function seatRows(count: number): number[] {
  if (count <= 4) return [count];
  const top = Math.ceil(count / 2);
  return [top, count - top];
}

/** 0.1% 단위 점수 → "87.3" */
export const percent = (value: number) => (value / 10).toFixed(1);

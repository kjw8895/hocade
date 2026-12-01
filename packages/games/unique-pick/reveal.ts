// 눈치 숫자 공개 순서·겹침 도장·자리 배치 (docs/GAMES.md "눈치 숫자 › 진행 4"). 씬이 쓰는 순수 계산이라
// Phaser 없이 테스트한다. 라운드 순위(RankEntry)만 보고 정한다: 고른 숫자는 record ?? value,
// 기록 없는 탈락(eliminated, record 없음)은 고르지 않음 (rules.settle)
import type { PlayerId, RankEntry } from "@hocade/shared";
import { createRng } from "@hocade/shared";

export interface RevealCard {
  playerId: PlayerId;
  /** 고른 숫자. 고르지 않았으면 null */
  pick: number | null;
  /** 이 카드에 겹침 도장이 찍히는 공개 단계(0부터, 몇 번째 카드를 뒤집을 때). 겹치지 않으면 null */
  stampAt: number | null;
}

/** 공개 첫 카드 전 잠깐 (공개 화면이 자리 잡는 시간) */
export const REVEAL_LEAD_MS = 500;

/** 한 명 뒤집는 간격: min(1.2초, 8초 ÷ 인원) (SPEC Q97 임시값) */
export function flipIntervalMs(count: number): number {
  return Math.min(1_200, 8_000 / Math.max(count, 1));
}

/** 순위 한 줄 → 고른 숫자 (고르지 않음은 null) */
export function pickOf(entry: RankEntry): number | null {
  if (entry.eliminated && entry.record === undefined) return null;
  return entry.record ?? entry.value;
}

/**
 * 공개 순서: 고르지 않은 사람 → 작은 숫자 → 큰 숫자. 같은 숫자(와 고르지 않은 사람)끼리는 라운드 시드로 섞는다.
 * 받는 순위의 줄 순서와 상관없이 같은 시드면 같은 순서다 (모든 브라우저가 같은 순서로 본다).
 * 같은 숫자의 두 번째 카드가 열릴 때 이미 열린 같은 숫자 카드에 도장이 찍히고, 세 번째부터는 열리면서 찍힌다
 */
export function revealOrder(ranking: readonly RankEntry[], seed: number): RevealCard[] {
  const ids = [...ranking].sort((a, b) => (a.playerId < b.playerId ? -1 : 1));
  const shuffled = createRng(seed).shuffle(ids);
  const key = (e: RankEntry) => pickOf(e) ?? 0;
  // sort는 안정 정렬이라 같은 숫자끼리는 섞은 순서가 남는다
  const ordered = shuffled.sort((a, b) => key(a) - key(b));
  const cards = ordered.map((e) => ({ playerId: e.playerId, pick: pickOf(e) }));
  return cards.map((c) => {
    if (c.pick === null) return { ...c, stampAt: null };
    const same = cards.flatMap((o, i) => (o.pick === c.pick ? [i] : []));
    if (same.length < 2) return { ...c, stampAt: null };
    const self = cards.indexOf(c);
    return { ...c, stampAt: Math.max(self, same[1]!) };
  });
}

/** 1등: rank 1이고 탈락이 아닌 사람. 혼자면 고르지 않았어도 1등이다 (docs/GAMES.md "혼자 연습") */
export function winnerOf(ranking: readonly RankEntry[]): RankEntry | null {
  const first = ranking.find((e) => e.rank === 1);
  if (!first) return null;
  return !first.eliminated || ranking.length === 1 ? first : null;
}

/** 자리 줄: 4명까지 한 줄, 5명부터 두 줄(위 줄이 같거나 하나 많다. 한 줄 최대 6명) */
export function seatRows(count: number): number[] {
  if (count <= 4) return [count];
  const top = Math.ceil(count / 2);
  return [top, count - top];
}

// 최종 결과 시상대 (SPEC M10-31). 순위표 앞 3명은 시상대, 나머지는 목록.
// 받침 색·높이·왕관은 자리가 아니라 순위 숫자를 따른다: 공동 1등이 둘이면 둘 다 금색 받침에 왕관이다
import type { RankEntry } from "@hocade/shared";

/** 시상대에 올리는 사람 수 */
export const PODIUM_SIZE = 3;

export type Step = "gold" | "silver" | "bronze";

export interface PodiumSpot {
  entry: RankEntry;
  /** 화면에서 왼쪽부터 몇 번째인가 (CSS order). 순위표 순서(문서 순서)는 그대로 두고 보이는 자리만 바꾼다 */
  order: number;
  step: Step;
  /** 1등(공동 포함)이면 만세 자세 + 왕관 */
  crowned: boolean;
}

/** 보이는 자리: 2등 자리 · 1등 자리 · 3등 자리. 자리 = 순위표에서 몇 번째인가 */
const VISUAL_ORDER = [1, 0, 2] as const;

/** 순위 숫자 → 받침. 시상대 k번째 자리의 순위는 k+1 이하라 3을 넘지 않는다 */
function stepOf(rank: number): Step {
  return rank <= 1 ? "gold" : rank === 2 ? "silver" : "bronze";
}

/**
 * 순위표(rank 오름차순)를 시상대와 목록으로 나눈다. 2명이면 시상대 두 칸(왼쪽 2등, 오른쪽 1등), 1명이면 한 칸
 */
export function splitPodium(ranking: readonly RankEntry[]): {
  podium: PodiumSpot[];
  rest: RankEntry[];
} {
  const top = ranking.slice(0, PODIUM_SIZE);
  const podium = top.map((entry, k) => ({
    entry,
    order: top.length === 1 ? 0 : VISUAL_ORDER[k]!,
    step: stepOf(entry.rank),
    crowned: entry.rank === 1,
  }));
  return { podium, rest: ranking.slice(PODIUM_SIZE) };
}

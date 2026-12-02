// 10초세기 규칙 (docs/GAMES.md). 결정적 순수 함수: 시간은 넘겨받은 답안(value·atMs)만 쓴다.
//
// 풀 문제가 없다. 답은 0번 문제 하나뿐이고, 값은 **브라우저가 잰 기록(ms)**이다 —
// 통신 지연이 섞이지 않게 하는 "서버 시각 기준" 원칙의 예외다. 서버는 받은 시각(atMs)과 비교해
// 차이가 허용 범위를 넘으면 받은 시각을 기록으로 쓴다 (ARCHITECTURE ADR-18).
import type { AnswerResult, ParallelRules } from "@hocade/shared";
import { manifest, type TenSecondsDifficulty } from "./manifest";

export interface TenSecondsConfig {
  /** 맞춰야 할 시각 */
  targetMs: number;
  /** 기록과 서버가 받은 시각의 차이가 이보다 크면 받은 시각을 기록으로 쓴다 (임시값) */
  toleranceMs: number;
  /** 숫자를 가리기 시작하는 시각 (어려움 3초, 보통은 가리지 않음 M5-73). 화면에만 쓰고 채점에는 쓰지 않는다 */
  hideAfterMs: number | null;
  /** 목표 시각을 넘기거나 멈추지 않으면 탈락 (두 난이도 모두, SPEC Q94·M5-73) */
  eliminateOver: boolean;
}

const BASE = { targetMs: 10_000, toleranceMs: 2_000 } as const;

export const CONFIGS = {
  normal: { ...BASE, hideAfterMs: null, eliminateOver: true },
  hard: { ...BASE, hideAfterMs: 3_000, eliminateOver: true },
} as const satisfies Record<TenSecondsDifficulty, TenSecondsConfig>;

/** 기록은 1/100초 단위 */
const UNIT_MS = 10;
/** 기록으로 받을 수 있는 가장 큰 값 = 제한시간 */
const durationMs = manifest.durationSec * 1000;

/** 풀 문제가 없다. 모든 답이 0번 문제에 대한 것이다 */
export type TenSecondsPuzzle = Record<string, never>;

/**
 * 멈춘 기록(ms, 1/100초 반올림). 기회는 한 번이라 0번 답만 본다.
 * 브라우저 기록이 없거나 받은 시각과 허용 범위 넘게 다르면 받은 시각을 쓴다. 멈추지 않았으면 undefined
 */
export function stopRecord(
  results: readonly AnswerResult[],
  cfg: TenSecondsConfig,
): number | undefined {
  const first = results.find((r) => r.q === 0);
  if (!first) return undefined;
  const trusted =
    first.value !== undefined && Math.abs(first.value - first.atMs) <= cfg.toleranceMs;
  const raw = trusted ? first.value! : first.atMs;
  return Math.round(raw / UNIT_MS) * UNIT_MS;
}

/**
 * 멈춘 기록(1/100초 반올림 뒤)이 목표 시각을 넘었는지. 10.00초는 넘지 않음, 10.01초부터 넘음.
 * 탈락 판정과 씬의 빨간 숫자(M5-73)가 같은 경계를 쓰도록 여기 하나만 둔다
 */
export function isOver(recordMs: number, cfg: TenSecondsConfig): boolean {
  return cfg.eliminateOver && Math.round(recordMs / UNIT_MS) * UNIT_MS > cfg.targetMs;
}

export const rules = {
  config(difficulty: string): TenSecondsConfig {
    return CONFIGS[difficulty as TenSecondsDifficulty] ?? CONFIGS[manifest.defaultDifficulty];
  },

  /** 문제가 없다. rng를 쓰지 않는다 */
  generate(): TenSecondsPuzzle {
    return {};
  },

  /** 맞고 틀림이 없다. 기록으로 쓸 수 있는 숫자를 보냈는지만 본다 */
  check(puzzle: TenSecondsPuzzle, answer: unknown): boolean {
    return rules.value(puzzle, answer) !== undefined;
  },

  /** 브라우저가 잰 기록. 숫자가 아니거나 0 ~ 제한시간 밖이면 쓰지 않는다 (받은 시각으로 대신한다) */
  value(_puzzle: TenSecondsPuzzle, answer: unknown): number | undefined {
    return typeof answer === "number" && answer >= 0 && answer <= durationMs ? answer : undefined;
  },

  /** 오차 = |기록 − 목표|. 멈추지 않았으면 목표 시각만큼(10.00초) */
  score(results: readonly AnswerResult[], cfg: TenSecondsConfig): number {
    const record = stopRecord(results, cfg);
    return record === undefined ? cfg.targetMs : Math.abs(record - cfg.targetMs);
  },

  /**
   * 탈락: 기록(1/100초 반올림 뒤)이 목표 시각을 넘거나 멈추지 않았다. 10.00초는 통과, 10.01초부터 탈락.
   * 탈락자는 공동 꼴찌, 0점이다 (SPEC Q94)
   */
  eliminated(results: readonly AnswerResult[], cfg: TenSecondsConfig): boolean {
    if (!cfg.eliminateOver) return false;
    const record = stopRecord(results, cfg);
    return record === undefined || isOver(record, cfg);
  },

  /** 순위표에 함께 보여 줄 멈춘 기록 */
  record(results: readonly AnswerResult[], cfg: TenSecondsConfig): number | undefined {
    return stopRecord(results, cfg);
  },
} satisfies ParallelRules<TenSecondsConfig, TenSecondsPuzzle, unknown>;

// 시드 난수 (ARCHITECTURE §5.2·§5.3). 서버 판정과 브라우저 생성·예측이 같은 수열을 써야 하므로
// 게임 규칙은 Math.random 대신 이 Rng만 쓴다.
// 알고리즘(mulberry32)을 바꾸면 같은 시드의 결과가 달라진다 → 모든 게임의 manifest.version을 올려야 한다.

export interface Rng {
  /** [0, 1) 실수 */
  next(): number;
  /** min 이상 max 이하 정수 (양 끝 포함) */
  int(min: number, max: number): number;
  /** 배열에서 하나 고르기 (빈 배열이면 오류) */
  pick<T>(items: readonly T[]): T;
  /** 섞은 새 배열을 돌려준다 (원본은 바꾸지 않음) */
  shuffle<T>(items: readonly T[]): T[];
  /** 현재 내부 상태 (DO Storage 저장용 32비트 부호 없는 정수) */
  getState(): number;
  /** getState()로 저장한 상태에서 이어서 생성 */
  setState(state: number): void;
}

/** 시드는 32비트 부호 없는 정수로 정규화한다 (-1 → 4294967295, 1.9 → 1). */
export function createRng(seed: number): Rng {
  let state = toUint32(seed);

  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const int = (min: number, max: number): number => {
    if (!Number.isSafeInteger(min) || !Number.isSafeInteger(max)) {
      throw new RangeError(`int(): 정수가 아님 (${min}, ${max})`);
    }
    if (min > max) throw new RangeError(`int(): min > max (${min}, ${max})`);
    return min + Math.floor(next() * (max - min + 1));
  };

  return {
    next,
    int,
    pick(items) {
      if (items.length === 0) throw new RangeError("pick(): 빈 배열");
      return items[int(0, items.length - 1)] as (typeof items)[number];
    },
    shuffle(items) {
      const out = items.slice();
      for (let i = out.length - 1; i > 0; i--) {
        const j = int(0, i);
        [out[i], out[j]] = [out[j] as (typeof out)[number], out[i] as (typeof out)[number]];
      }
      return out;
    },
    getState: () => state,
    setState(s) {
      state = toUint32(s);
    },
  };
}

function toUint32(n: number): number {
  if (!Number.isFinite(n)) throw new RangeError(`시드가 유한한 수가 아님 (${n})`);
  return Math.trunc(n) >>> 0;
}

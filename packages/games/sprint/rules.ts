// 달리기 규칙 (docs/GAMES.md "달리기", SPEC M5-108·M5-109, Q142). 결정적 순수 함수: 시간은 dtMs만 쓴다.
// Math.random·Date.now·crypto 금지, Phaser·DOM import 금지 (ARCHITECTURE §4).
//
// 각자 진행형 (ARCHITECTURE §5.3b, ADR-31): 사람마다 레일 하나, 몸끼리 부딪히지 않는다. 서버는 사람마다 그 사람
// 입력 순서대로 step을 한 걸음씩 적용하고, 브라우저도 같은 step으로 내 몸을 예측한다. 공유 사건·닿음 훅은 없다.
//
// 연타: 입력은 **지금까지 누른 횟수** `{ taps }`다 (씬이 action1을 새로 누를 때마다 1씩 센다). 걸음마다 지난번보다 늘어난
// 만큼 줄(queue)에 쌓고, 최소 간격이 지났으면 한 걸음에 하나씩 꺼내 빨라진다. 걸음마다 일정 비율로 느려진다.
// "눌림 상태"로 보내면 화면 프레임이 버벅일 때 뗌이 걸음에 남지 않아 누름이 사라졌다 (2026-12-14 부하 E2E, 사용자 결정 B).
// 횟수는 프레임·걸음 타이밍과 상관없이 남는다. 클라이언트 값이라 믿지 않는다: 줄은 MAX_QUEUE까지만 쌓고(크게 보내도
// 초당 20회·최고 속도를 넘지 못하고, 손을 뗀 뒤 오래 달리지 않는다), 횟수가 줄면(씬을 새로 만든 재접속) 기준만 옮긴다.
// 감쇠는 Math.exp 대신 곱셈만 쓴다: 서버(V8)와 브라우저(Safari JavaScriptCore 등)의 exp 끝자리가 다르면 내 몸이
// 서버 몸과 어긋날 수 있다 (사칙연산은 IEEE 754로 같다, ADR-20과 같은 이유)
import {
  type LaneEntry,
  type LaneRules,
  type PlayerId,
  type PlayerSlot,
  type RankEntry,
  type Rng,
} from "@hocade/shared";
import { manifest } from "./manifest";

export interface SprintConfig {
  /** 출발선에서 도착선까지 (무대 칸, 화면에는 m) */
  length: number;
  /** 누를 때마다 더하는 속도 (칸/초) */
  accel: number;
  /** 초당 줄어드는 비율 (걸음마다 v × (1 − decay × dt)) */
  decay: number;
  /** 최고 속도 (칸/초) */
  maxSpeed: number;
  /** 누름 사이가 이보다 짧으면 무시한다 (ms, 매크로 대비) */
  minGapMs: number;
}

/** 아직 꺼내지 않은 누름을 이만큼까지만 쌓는다 (넘치면 버린다) */
export const MAX_QUEUE = 2;
/** 횟수로 받는 가장 큰 값 (이보다 크거나 정수가 아니면 무시) */
const MAX_TAPS = 1_000_000;

/** 임시값 (SPEC Q142). 난이도 없음: 보통·어려움 같음 (2026-12-14 사용자 결정) */
export const CONFIGS = {
  normal: { length: 60, accel: 1.0, decay: 1.5, maxSpeed: 8, minGapMs: 50 },
} as const satisfies Record<(typeof manifest.difficulties)[number], SprintConfig>;

export interface SprintWorld extends SprintConfig {
  /** 참가자 id (정렬, laneParticipants). 레일 순서 = 이 순서 */
  players: readonly PlayerId[];
}

export interface SprintBody {
  /** 색 (PlayerSlot.index) */
  index: number;
  /** 레일 (0부터, 위에서 아래로) */
  lane: number;
  /** 출발선에서 간 거리 (칸) */
  x: number;
  /** 속도 (칸/초) */
  v: number;
  /** 지난 걸음까지 본 누른 횟수 (입력 taps) */
  seen: number;
  /** 아직 꺼내지 않은 누름 (0~MAX_QUEUE) */
  queue: number;
  /** 마지막으로 받아들인 누름 뒤 흐른 시간 (ms, minGapMs에서 멈춘다) */
  gap: number;
}

const TICK_MS = 1000 / (manifest.tickRate ?? 20);

export const rules = {
  config(difficulty: string): SprintConfig {
    return CONFIGS[difficulty as keyof typeof CONFIGS] ?? CONFIGS[manifest.defaultDifficulty];
  },

  /** 무대에 난수는 없다 (모두 같은 곧은 레일). 참가자 순서로 레일을 나눈다 */
  world(_rng: Rng, cfg: SprintConfig, players: readonly PlayerId[] = []): SprintWorld {
    return { ...cfg, players: [...players] };
  },

  /** 참가자 순서대로 레일 하나씩, 모두 출발선에 선다. 목록에 없으면(참가자를 모르는 미리보기) 자리 순서 */
  start(world: SprintWorld, slot: PlayerSlot): SprintBody {
    const at = world.players.indexOf(slot.id);
    return {
      index: slot.index,
      lane: at >= 0 ? at : slot.index,
      x: 0,
      v: 0,
      seen: 0,
      queue: 0,
      gap: world.minGapMs,
    };
  },

  step(world: SprintWorld, body: SprintBody, input: unknown, dtMs: number): SprintBody {
    const dt = Number.isFinite(dtMs) && dtMs > 0 ? dtMs : 0;
    let { v, gap, seen, queue } = body;
    // 클라이언트가 보낸 값은 믿지 않는다: 0 이상 정수만, 없거나 이상하면 그대로
    const taps = (input as { taps?: unknown } | null | undefined)?.taps;
    if (typeof taps === "number" && Number.isInteger(taps) && taps >= 0 && taps <= MAX_TAPS) {
      if (taps > seen) queue = Math.min(MAX_QUEUE, queue + (taps - seen));
      seen = taps;
    }
    if (queue > 0 && gap >= world.minGapMs) {
      v = Math.min(world.maxSpeed, v + world.accel);
      queue -= 1;
      gap = 0;
    }
    v *= Math.max(0, 1 - (world.decay * dt) / 1000);
    return {
      index: body.index,
      lane: body.lane,
      x: body.x + (v * dt) / 1000,
      v,
      seen,
      queue,
      gap: Math.min(world.minGapMs, gap + dt),
    };
  },

  finished(world: SprintWorld, body: SprintBody): boolean {
    return body.x >= world.length;
  },

  /**
   * 도착한 사람은 먼저 닿은 걸음 순(같은 걸음이면 공동), 기록은 걸린 시간(ms).
   * 못 닿은 사람은 그 뒤에 **간 거리 순**(같은 거리면 공동), 기록 글은 없다 (2026-12-14 사용자 결정, SPEC Q142)
   */
  ranking(entries: readonly LaneEntry<SprintBody>[]): RankEntry[] {
    const done = entries.filter((e) => e.finishedStep !== undefined);
    const rest = entries.filter((e) => e.finishedStep === undefined);
    const ranked: RankEntry[] = [
      ...done.map((e) => ({
        playerId: e.playerId,
        rank: 1 + done.filter((o) => o.finishedStep! < e.finishedStep!).length,
        // ms 정수로 (rankByFinish와 같다, SPEC M5-52)
        value: Math.round(e.finishedStep! * TICK_MS),
      })),
      ...rest.map((e) => ({
        playerId: e.playerId,
        rank: done.length + 1 + rest.filter((o) => o.body.x > e.body.x).length,
        value: 0,
        noRecord: true as const,
      })),
    ];
    return ranked.sort((a, b) => a.rank - b.rank);
  },

  encode(body: SprintBody): object {
    return body;
  },

  /** 스냅샷은 네트워크에서 온 값이라 모양을 확인한다 */
  decode(data: unknown): SprintBody {
    const b = data as SprintBody;
    const nums = [b?.index, b?.lane, b?.x, b?.v, b?.seen, b?.queue, b?.gap];
    if (nums.some((n) => typeof n !== "number")) throw new Error("sprint: 잘못된 스냅샷");
    return {
      index: b.index,
      lane: b.lane,
      x: b.x,
      v: b.v,
      seen: b.seen,
      queue: b.queue,
      gap: b.gap,
    };
  },
} satisfies LaneRules<SprintConfig, SprintWorld, SprintBody, unknown>;

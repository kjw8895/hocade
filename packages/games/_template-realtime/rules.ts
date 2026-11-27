// template-realtime 규칙 (docs/GAMES.md). 결정적 순수 함수: 난수는 넘겨받은 Rng만, 시간은 dtMs·elapsedMs만 쓴다.
// Math.random·Date.now·crypto 금지, Phaser·DOM import 금지 (ARCHITECTURE §4).
//
// 뼈대 규칙: 원형 무대 안에서 움직이고, 무대 밖으로 나가면 탈락한다. 오래 버틴 순.
// State·step·ranking을 이 게임에 맞게 바꾼다. encode·decode는 스냅샷 왕복이 같아야 한다 (계약 테스트).
import {
  rankByValue,
  type PlayerId,
  type PlayerSlot,
  type RankEntry,
  type RealtimeRules,
  type Rng,
  type StandardInput,
} from "@hocade/shared";
import { manifest } from "./manifest";

export interface TemplateRealtimeConfig {
  /** 무대 반지름 (무대 단위) */
  radius: number;
  /** 초당 이동 거리 */
  speed: number;
}

export const CONFIGS = {
  normal: { radius: 5, speed: 4 },
} as const satisfies Record<(typeof manifest.difficulties)[number], TemplateRealtimeConfig>;

export interface TemplateRealtimeBody {
  id: PlayerId;
  /** 색 (PlayerSlot.index) */
  index: number;
  x: number;
  y: number;
  /**
   * 버틴 시간(ms) = 탈락한 틱 직전 시각. 살아 있으면 null.
   * 탈락한 틱의 시각을 쓰면 같은 틱에 끝난 마지막 생존자와 동점이 된다
   */
  outAt: number | null;
}

export interface TemplateRealtimeState {
  /** 라운드 경과 ms */
  t: number;
  radius: number;
  bodies: TemplateRealtimeBody[];
}

/** 클라이언트가 보낸 이동 값은 믿지 않는다: 숫자가 아니면 0, 각 축 -1~1로 자른다 */
function axis(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0;
}

export const rules = {
  config(difficulty: string): TemplateRealtimeConfig {
    return CONFIGS[difficulty as keyof typeof CONFIGS] ?? CONFIGS[manifest.defaultDifficulty];
  },

  /** 시작 위치: 무대 반지름의 절반 원 위에 고르게, 시작 각도는 시드로 */
  init(
    players: readonly PlayerSlot[],
    rng: Rng,
    cfg: TemplateRealtimeConfig,
  ): TemplateRealtimeState {
    const start = rng.next() * Math.PI * 2;
    return {
      t: 0,
      radius: cfg.radius,
      bodies: players.map((p, i) => {
        const a = start + (i / players.length) * Math.PI * 2;
        return {
          id: p.id,
          index: p.index,
          x: Math.cos(a) * cfg.radius * 0.5,
          y: Math.sin(a) * cfg.radius * 0.5,
          outAt: null,
        };
      }),
    };
  },

  step(state: TemplateRealtimeState, inputs, dtMs: number): TemplateRealtimeState {
    const t = state.t + dtMs;
    const move = (CONFIGS.normal.speed * dtMs) / 1000;
    return {
      t,
      radius: state.radius,
      bodies: state.bodies.map((b) => {
        if (b.outAt !== null) return b;
        const m = (inputs[b.id] as StandardInput | undefined)?.move;
        const x = b.x + axis(m?.x) * move;
        const y = b.y + axis(m?.y) * move;
        const out = x * x + y * y > state.radius * state.radius;
        return { ...b, x, y, outAt: out ? state.t : null };
      }),
    };
  },

  /** 제한시간이 끝나거나, 여럿이 하는데 한 명만 남으면 끝 */
  isOver(state: TemplateRealtimeState, elapsedMs: number): boolean {
    if (elapsedMs >= manifest.durationSec * 1000) return true;
    const alive = state.bodies.filter((b) => b.outAt === null).length;
    return state.bodies.length > 1 ? alive <= 1 : alive === 0;
  },

  /** 버틴 시간(ms)이 긴 순. 살아남은 사람은 지금 시각 */
  ranking(state: TemplateRealtimeState): RankEntry[] {
    return rankByValue(
      state.bodies.map((b) => ({ playerId: b.id, value: b.outAt ?? state.t })),
      manifest.scoring.order,
      manifest.scoring.tieBreak,
    );
  },

  encode(state: TemplateRealtimeState): object {
    return state;
  },

  /** 스냅샷은 네트워크에서 온 값이라 모양을 확인한다 */
  decode(data: unknown): TemplateRealtimeState {
    const s = data as TemplateRealtimeState;
    if (typeof s?.t !== "number" || typeof s.radius !== "number" || !Array.isArray(s.bodies)) {
      throw new Error("template-realtime: 잘못된 스냅샷");
    }
    return {
      t: s.t,
      radius: s.radius,
      bodies: s.bodies.map((b) => ({ id: b.id, index: b.index, x: b.x, y: b.y, outAt: b.outAt })),
    };
  },
} satisfies RealtimeRules<TemplateRealtimeConfig, TemplateRealtimeState, unknown>;

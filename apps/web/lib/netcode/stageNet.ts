// 씬에 주는 net을 카운트다운부터 고정한다 (SPEC M5-35). 실시간 게임은 카운트다운 동안 화면을 먼저 띄워
// 무대와 모두의 시작 위치를 보여 주고, 3·2·1이 끝나 playing이 되면 그때 만든 진짜 연결(realtimeNet·laneNet)에 잇는다.
// 씬과 캔버스는 처음 받은 ctx를 끝까지 쓰므로(GameCanvas는 마운트 때 씬을 만든다) net을 바꿔 끼울 자리가 필요하다.
//   카운트다운: 시작 상태(previewSnapshot)만 보낸다. 입력은 버린다 — 서버는 playing 전 입력을 쓰지 않으므로
//               보내면 브라우저 예측에만 쌓여 어긋난다
//   playing:    진짜 연결의 스냅샷을 그대로 넘기고, 입력도 그쪽으로 보낸다
import {
  createRng,
  laneParticipants,
  type GameModule,
  type GameSceneContext,
  type LaneRules,
  type PlayerSlot,
  type RealtimeRules,
} from "@hocade/shared";

type Listener = (snapshot: unknown, confirmed?: unknown, past?: unknown) => void;
type Net = GameSceneContext["net"];

export interface StageNet {
  /** 씬에 주는 net (라운드 동안 그대로) */
  net: Net;
  /** 아직 연결 전이면 이 상태를 보여 준다 */
  show(snapshot: unknown): void;
  /** 진짜 연결에 잇는다. 그 뒤로는 그쪽 스냅샷만 보낸다 */
  attach(net: Net): void;
  /** 연결을 뗀다 (라운드 끝) */
  detach(): void;
}

export function createStageNet(): StageNet {
  const listeners = new Set<Listener>();
  let target: Net | null = null;
  let unsubscribe: (() => void) | null = null;
  let preview: unknown;

  const emit: Listener = (s, c, p) => {
    for (const cb of listeners) cb(s, c, p);
  };

  return {
    net: {
      send(input) {
        target?.send(input);
      },
      onSnapshot(cb) {
        listeners.add(cb);
        if (!target && preview !== undefined) cb(preview, preview, preview);
        return () => listeners.delete(cb);
      },
      // 연결 전(카운트다운)에는 그릴 진행이 없다 → 씬은 onSnapshot으로 받은 시작 상태를 그린다 (SPEC M5-52)
      frame() {
        return target?.frame?.();
      },
    },
    show(snapshot) {
      preview = snapshot;
      if (!target) emit(snapshot, snapshot, snapshot);
    },
    attach(net) {
      unsubscribe?.();
      target = net;
      unsubscribe = net.onSnapshot(emit);
    },
    detach() {
      unsubscribe?.();
      unsubscribe = null;
      target = null;
    },
  };
}

/**
 * 플레이 시작 상태: 서버가 playing에 들어갈 때 만드는 것과 같은 규칙·시드로 만든다
 * (realtimeRound: init(자리, createRng(seed)), laneRound: 사람마다 start). 실시간 게임이 아니면 undefined
 */
export function previewSnapshot(
  game: GameModule,
  seed: number,
  difficulty: string,
  players: readonly PlayerSlot[],
): unknown {
  const slots = players.map((p) => ({ id: p.id, index: p.index }));
  if (game.manifest.kind === "realtime") {
    const rules = game.rules as RealtimeRules;
    return rules.encode(rules.init(slots, createRng(seed), rules.config(difficulty)));
  }
  if (game.manifest.kind === "lane") {
    const rules = game.rules as LaneRules;
    const cfg = rules.config(difficulty);
    const world = rules.world(createRng(seed), cfg, laneParticipants(slots.map((s) => s.id)));
    return {
      bodies: Object.fromEntries(
        slots.map((s) => [s.id, rules.encode(rules.start(world, s, cfg))]),
      ),
    };
  }
  return undefined;
}

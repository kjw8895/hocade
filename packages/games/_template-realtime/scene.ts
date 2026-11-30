// template-realtime 씬. 서버(또는 혼자 플레이 로컬 루프)가 보내는 스냅샷을 그리고, 입력은 바뀔 때만 보낸다.
// 남은 시간·게임 설명·라운드 결과는 React가 그린다 (M3-6, M3-10). 프레임마다 바뀌는 값은 React state에 넣지 않는다.
import type { GameScene, GameSceneContext, StandardInput } from "@hocade/shared";
import { SCENE_UI, DEFAULT_TICK_RATE, lerpFactor, PLAYER_COLORS } from "@hocade/shared";
import Phaser from "phaser";
import { manifest } from "./manifest";
import { rules, type TemplateRealtimeState } from "./rules";

const COLORS = {
  /** 밝은 바탕 (docs/ART.md "무대 색") */
  bg: SCENE_UI.bg.light,
  stage: 0xd8cfba,
  stageEdge: SCENE_UI.button.panel,
  me: 0x1f2433,
};

/** 짧은 변의 이만큼을 무대 지름으로 쓴다 */
const STAGE_FILL = 0.85;
const BODY_RADIUS = 0.4;

export const scene: GameScene = {
  create: (ctx: GameSceneContext) =>
    class TemplateRealtimeScene extends Phaser.Scene {
      private prev: TemplateRealtimeState | null = null;
      private curr: TemplateRealtimeState | null = null;
      private recvAt = 0;
      private lastSent = "";
      private g!: Phaser.GameObjects.Graphics;
      private unsubscribe?: () => void;

      constructor() {
        super(manifest.id);
      }

      create() {
        this.cameras.main.setBackgroundColor(COLORS.bg);
        this.g = this.add.graphics();
        // snap은 예측이라 틀릴 수 있다. 탈락처럼 되돌릴 수 없는 연출은 두 번째 인자(서버가 확인한 상태)로,
        // 다른 사람은 세 번째 인자(조금 과거의 서버 상태)로 그린다 (game.ts net, 여의봉 scene.ts compose)
        this.unsubscribe = ctx.net.onSnapshot((snap) => {
          this.prev = this.curr;
          this.curr = rules.decode(snap);
          this.recvAt = this.time.now;
        });
        this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.unsubscribe?.());
        this.events.once(Phaser.Scenes.Events.DESTROY, () => this.unsubscribe?.());
      }

      override update() {
        this.sendInput(ctx.input.read());
        const s = this.curr;
        if (!s) return;
        const { width, height } = this.scale;
        const ppu = (Math.min(width, height) * (STAGE_FILL / 2)) / s.radius;
        const cx = width / 2;
        const cy = height / 2;
        const g = this.g.clear();
        g.fillStyle(COLORS.stage, 1).fillCircle(cx, cy, s.radius * ppu);
        g.lineStyle(6, COLORS.stageEdge, 1).strokeCircle(cx, cy, s.radius * ppu);

        // 두 스냅샷 사이를 보간해 부드럽게 (shared/netcode.ts — 웹 넷코드와 같은 규칙)
        const tickMs = 1000 / (manifest.tickRate ?? DEFAULT_TICK_RATE);
        const k = this.prev ? lerpFactor(this.recvAt, this.time.now, tickMs) : 1;
        for (const b of s.bodies) {
          if (b.outAt !== null) continue;
          const p = this.prev?.bodies.find((o) => o.id === b.id) ?? b;
          const x = cx + (p.x + (b.x - p.x) * k) * ppu;
          const y = cy + (p.y + (b.y - p.y) * k) * ppu;
          const color = Phaser.Display.Color.HexStringToColor(
            PLAYER_COLORS[b.index % PLAYER_COLORS.length]!.fill,
          ).color;
          g.fillStyle(color, 1).fillCircle(x, y, BODY_RADIUS * ppu);
          if (b.id === ctx.me) g.lineStyle(4, COLORS.me, 1).strokeCircle(x, y, BODY_RADIUS * ppu);
        }
      }

      /** 입력은 바뀌었을 때만 보낸다 (ARCHITECTURE §7) */
      private sendInput(input: StandardInput) {
        const key = JSON.stringify(input);
        if (key === this.lastSent) return;
        this.lastSent = key;
        ctx.net.send(input);
      }
    },
};

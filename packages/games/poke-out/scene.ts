// 여의봉 게임 씬 (M1-9). 서버(또는 로컬 루프) 스냅샷을 그리기만 한다: 판정은 rules.ts가 한다.
// 그림 기준은 docs/ART.md, 규칙은 docs/GAMES.md.
import type { GameScene, GameSceneContext, StandardInput } from "@hocade/shared";
import Phaser from "phaser";
import { FIGURE_ORIGIN, POKE_HAND } from "./art";
import atlasJson from "./assets/atlas.json";
import { manifest } from "./manifest";
import { type Body, DEFAULT_CONFIG as C, type PokeOutState, rules } from "./rules";

const ATLAS = "poke-out";
const atlasUrl = new URL("./assets/atlas.svg", import.meta.url).href;

/** 화면 색 (테두리 없는 캐릭터가 묻히지 않는 중간 밝기 바닥, docs/ART.md) */
const COLORS = {
  void: 0x2f3647,
  floor: 0xb8c4a0,
  floorEdge: 0x8e9a76,
  danger: 0xe05d5d,
};

const W = 640;
const H = 480;
/** 걷기 프레임 전환 간격 (ms) */
const WALK_MS = 140;

interface View {
  body: Body;
  shadow: Phaser.GameObjects.Image;
  sprite: Phaser.GameObjects.Image;
  staff: Phaser.GameObjects.Image;
  stars: Phaser.GameObjects.Image;
  label: Phaser.GameObjects.Text;
  flip: boolean;
  falling: boolean;
}

export const scene: GameScene = {
  // 아틀라스는 씬의 preload()에서 직접 불러온다 (JSON은 번들에 포함)
  create: (ctx: GameSceneContext) =>
    class PokeOutScene extends Phaser.Scene {
      private prev?: PokeOutState;
      private curr?: PokeOutState;
      private recvAt = 0;
      private views = new Map<string, View>();
      private stage!: Phaser.GameObjects.Graphics;
      private timer!: Phaser.GameObjects.Text;
      private ppu = 1;
      private lastSent = "";
      private unsubscribe?: () => void;

      constructor() {
        super("poke-out");
      }

      preload() {
        // 아틀라스 JSON은 번들에 들어 있으므로 객체로 넘긴다
        this.load.atlas(ATLAS, atlasUrl, atlasJson);
      }

      create() {
        this.cameras.main.setBackgroundColor(COLORS.void);
        this.stage = this.add.graphics();
        this.timer = this.add
          .text(W / 2, 16, "", { fontFamily: "sans-serif", fontSize: "22px", color: "#ffffff" })
          .setOrigin(0.5, 0)
          .setDepth(10_000);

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
        // 화면 짧은 변의 45%가 시작 반지름이 되도록
        this.ppu = (Math.min(W, H) * 0.45) / s.startRadius;
        this.drawStage(s);

        // 두 스냅샷 사이를 보간해 부드럽게 (틱 간격 = 1000 / tickRate)
        const tickMs = 1000 / (manifest.tickRate ?? 20);
        const k = this.prev ? Math.min(1, (this.time.now - this.recvAt) / tickMs) : 1;
        for (const b of s.bodies) {
          const p = this.prev?.bodies.find((o) => o.id === b.id) ?? b;
          this.drawBody(b, p.x + (b.x - p.x) * k, p.y + (b.y - p.y) * k, p);
        }
        const left = Math.max(0, manifest.durationSec - s.t / 1000);
        this.timer.setText(String(Math.ceil(left)));
      }

      /** 입력은 바뀌었을 때만 보낸다 (ARCHITECTURE §7) */
      private sendInput(input: StandardInput) {
        const key = JSON.stringify(input);
        if (key === this.lastSent) return;
        this.lastSent = key;
        ctx.net.send(input);
      }

      private toScreen(x: number, y: number) {
        return { x: W / 2 + x * this.ppu, y: H / 2 + y * this.ppu };
      }

      private drawStage(s: PokeOutState) {
        const g = this.stage;
        const c = this.toScreen(0, 0);
        g.clear();
        g.fillStyle(COLORS.floorEdge).fillCircle(c.x, c.y, s.radius * this.ppu + 6);
        g.fillStyle(COLORS.floor).fillCircle(c.x, c.y, s.radius * this.ppu);
        if (s.radius < s.startRadius) {
          // 무대가 줄어드는 중: 원래 크기를 흐리게 보여준다
          g.lineStyle(2, COLORS.danger, 0.5).strokeCircle(c.x, c.y, s.startRadius * this.ppu);
        }
      }

      private view(b: Body): View {
        let v = this.views.get(b.id);
        if (v) return v;
        const slot = ctx.players.find((p) => p.id === b.id);
        const name = b.dummy ? ctx.t("dummy") : (slot?.nickname ?? b.id);
        // 그림의 손 높이(POKE_HAND.y px)가 규칙의 handHeight가 되게 → 맞는 범위(rules.ts staffHits)와 그림이 일치
        const scale = (C.handHeight * this.ppu) / -POKE_HAND.y;
        v = {
          body: b,
          shadow: this.add.image(0, 0, ATLAS, "shadow").setScale(scale),
          sprite: this.add
            .image(0, 0, ATLAS, this.frame(b, "idle"))
            .setOrigin(FIGURE_ORIGIN.x, FIGURE_ORIGIN.y)
            .setScale(scale),
          staff: this.add.image(0, 0, ATLAS, "staff").setOrigin(0, 0.5).setVisible(false),
          stars: this.add.image(0, 0, ATLAS, "stars").setScale(scale).setVisible(false),
          label: this.add
            .text(0, 0, name, {
              fontFamily: "sans-serif",
              fontSize: "13px",
              color: b.id === ctx.me ? "#ffffff" : "#e5e7eb",
              backgroundColor: b.id === ctx.me ? "#1f2433" : "#1f243399",
              padding: { x: 4, y: 1 },
            })
            .setOrigin(0.5, 1),
          flip: b.fx < 0,
          falling: false,
        };
        this.views.set(b.id, v);
        return v;
      }

      private frame(b: Body, pose: string) {
        if (b.dummy) return pose === "stun" ? "dummy-stun" : "dummy-idle";
        const index = ctx.players.find((p) => p.id === b.id)?.index ?? 0;
        return `p${index}-${pose}`;
      }

      private drawBody(b: Body, x: number, y: number, prev: Body) {
        const v = this.view(b);
        if (b.outAt !== null) {
          this.fall(v);
          return;
        }
        const s = this.toScreen(x, y);
        const scale = v.sprite.scaleX;
        const depth = s.y; // 아래쪽 캐릭터가 앞에 보이게

        // 바라보는 방향: 왼쪽이면 좌우 반전, 위·아래만 보면 마지막 좌우 유지
        if (b.fx < -0.01) v.flip = true;
        else if (b.fx > 0.01) v.flip = false;

        const stunned = b.stunMs > 0 || b.knockMs > 0;
        const attacking = b.attackMs > 0;
        const moving = Math.abs(b.x - prev.x) + Math.abs(b.y - prev.y) > 1e-6;
        const pose = stunned
          ? "stun"
          : attacking
            ? "poke"
            : moving && Math.floor(this.time.now / WALK_MS) % 2 === 1
              ? "walk"
              : "idle";

        v.shadow.setPosition(s.x, s.y).setDepth(depth - 1);
        v.sprite
          .setFrame(this.frame(b, pose))
          .setFlipX(v.flip)
          .setPosition(s.x, s.y)
          .setDepth(depth);
        const top = s.y - FIGURE_ORIGIN.y * v.sprite.height * scale;
        v.label.setPosition(s.x, top - 2).setDepth(10_000 - 1);
        v.stars
          .setVisible(stunned)
          .setPosition(s.x, top + 6)
          .setDepth(depth + 1);

        if (attacking) {
          // 여의봉: 판정 선분(몸 가장자리 → staffLength, 조준 보정 후 방향 ax·ay)을 그대로 그린다 (rules.ts staffHits).
          // 판정 굵기(staffHalfWidth)는 그림 굵기와 비슷하다.
          // 모든 캐릭터를 같은 높이(손 높이)만큼 올려 그리므로, 어느 방향이든 화면과 판정이 맞는다
          const elapsed = C.attackMs - b.attackMs;
          const half = C.attackMs / 2;
          const p = elapsed < half ? elapsed / half : Math.max(0, 1 - (elapsed - half) / half);
          const start = this.toScreen(x + b.ax * C.bodyRadius, y + b.ay * C.bodyRadius);
          const lengthPx = C.staffLength * this.ppu;
          v.staff
            .setVisible(p > 0)
            .setPosition(start.x, start.y - C.handHeight * this.ppu)
            .setRotation(Math.atan2(b.ay, b.ax))
            .setScale((lengthPx * p) / v.staff.width, scale * 1.2)
            .setDepth(depth + 1);
        } else {
          v.staff.setVisible(false);
        }
      }

      private fall(v: View) {
        if (v.falling) return;
        v.falling = true;
        v.staff.setVisible(false);
        v.stars.setVisible(false);
        this.tweens.add({
          targets: [v.sprite, v.shadow, v.label],
          alpha: 0,
          y: "+=24",
          duration: 400,
          ease: "Quad.easeIn",
        });
      }
    },
};

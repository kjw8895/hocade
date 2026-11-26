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
  dust: 0xf2efe4,
  hit: 0xffffff,
  heavyHit: 0xffb347,
};

const W = 640;
const H = 480;
/** 걷기 프레임 전환 간격 (ms). 달리면 절반 */
const WALK_MS = 140;
/** 달리기·미끄러짐·강한 넉백 중 발밑 먼지를 뿌리는 간격 (ms) */
const DUST_MS = 60;
/** 달리기·미끄러짐 중 앞으로 기울이는 각도 (rad) */
const LEAN = 0.18;

interface View {
  body: Body;
  shadow: Phaser.GameObjects.Image;
  sprite: Phaser.GameObjects.Image;
  staff: Phaser.GameObjects.Image;
  stars: Phaser.GameObjects.Image;
  label: Phaser.GameObjects.Text;
  flip: boolean;
  falling: boolean;
  /** 마지막으로 먼지를 뿌린 시각 */
  dustAt: number;
  /** 지금 넉백이 달리기 찌르기에 맞은 강한 넉백인지 (먼지 자국을 남긴다) */
  heavy: boolean;
}

/** 단위 벡터 */
const norm = (x: number, y: number) => {
  const len = Math.hypot(x, y) || 1;
  return { x: x / len, y: y / len };
};

/**
 * 이번 스냅샷에서 막 맞았는가. 맞은 틱에는 stunMs·knockMs가 갓 설정된 값 그대로다 (넉백 이동은 다음 틱부터, rules.ts 4단계).
 * 강한 넉백(달리기 찌르기)은 넉백 거리가 runKnockbackMul배라 넉백 속도로 구분한다
 */
function hitKind(b: Body): "none" | "normal" | "heavy" {
  if (b.outAt !== null || b.stunMs !== C.stunMs || b.knockMs !== C.knockbackMs) return "none";
  const distance = Math.hypot(b.kvx, b.kvy) * C.knockbackMs;
  return distance > C.knockbackDistance * 1.01 ? "heavy" : "normal";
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
      /** 내 쿨타임 게이지 (키보드 환경에서 발밑에 그림). 터치 환경은 hud로 찌르기 버튼에 표시 */
      private gauge!: Phaser.GameObjects.Graphics;
      /** 이번 쿨타임 전체 길이 (일반·달리기 찌르기마다 다름), 지난 스냅샷의 남은 쿨타임 */
      private cdTotal = 0;
      private cdLast = 0;
      private cdShown = 0;
      /** 내 캐릭터 화면 위치 (발) */
      private mePos?: { x: number; y: number };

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
        this.gauge = this.add.graphics();
        this.timer = this.add
          .text(W / 2, 16, "", { fontFamily: "sans-serif", fontSize: "22px", color: "#ffffff" })
          .setOrigin(0.5, 0)
          .setDepth(10_000);

        this.unsubscribe = ctx.net.onSnapshot((snap) => {
          this.prev = this.curr;
          this.curr = rules.decode(snap);
          this.recvAt = this.time.now;
          // 맞은 순간 효과는 스냅샷마다 한 번만 (프레임마다 그리는 drawBody가 아니라 여기서)
          for (const b of this.curr.bodies) {
            const kind = hitKind(b);
            if (kind !== "none") this.hitEffect(b, kind);
          }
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
        this.drawCooldown(s);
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
          dustAt: 0,
          heavy: false,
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
        if (b.id === ctx.me) this.mePos = s;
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
            : moving && Math.floor(this.time.now / (b.running ? WALK_MS / 2 : WALK_MS)) % 2 === 1
              ? "walk"
              : "idle";

        // 달리기 표시: 앞으로 기울이고 발밑에 먼지. 달리기 찌르기로 미끄러질 때도 같다.
        // 강한 넉백(달리기 찌르기에 맞음)으로 밀려날 때도 먼지 자국을 남긴다
        if (b.knockMs === 0) v.heavy = false;
        const dashing = (b.running && moving) || b.sliding;
        if ((dashing || (v.heavy && b.knockMs > 0)) && this.time.now - v.dustAt >= DUST_MS) {
          v.dustAt = this.time.now;
          // 움직이는 반대쪽(몸 뒤)에 뿌린다. 넉백은 밀려나는 방향의 반대, 달리기·미끄러짐은 바라보는 방향의 반대
          const back = v.heavy && b.knockMs > 0 ? norm(-b.kvx, -b.kvy) : { x: -b.fx, y: -b.fy };
          const off = 0.3 * this.ppu;
          this.dust(s.x + back.x * off, s.y + back.y * off, depth - 2, v.heavy ? 1.5 : 1);
        }

        v.shadow.setPosition(s.x, s.y).setDepth(depth - 1);
        v.sprite
          .setFrame(this.frame(b, pose))
          .setFlipX(v.flip)
          .setRotation(dashing ? (v.flip ? -LEAN : LEAN) : 0)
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

      /**
       * 내 찌르기 쿨타임 표시. 남은 비율 = 남은 쿨타임 ÷ 이번 쿨타임 전체 (스냅샷 사이는 경과 시간만큼 줄여 부드럽게).
       * 터치: 찌르기 버튼에 표시(hud). 키보드: 발밑에 원형 게이지가 차오르고, 다 차면 한 번 반짝
       */
      private drawCooldown(s: PokeOutState) {
        const me = s.bodies.find((b) => b.id === ctx.me);
        const g = this.gauge.clear();
        if (!me || me.outAt !== null || !this.mePos) {
          ctx.hud?.setCooldown("action1", 0);
          return;
        }
        if (me.cooldownMs > this.cdLast) this.cdTotal = me.cooldownMs; // 새 공격 시작
        this.cdLast = me.cooldownMs;
        const left = Math.max(0, me.cooldownMs - (this.time.now - this.recvAt));
        const remaining = this.cdTotal > 0 ? Math.min(1, left / this.cdTotal) : 0;
        ctx.hud?.setCooldown("action1", remaining);

        const wasCharging = this.cdShown > 0;
        this.cdShown = remaining;
        if (ctx.hud?.touch) return;
        const { x, y } = this.mePos;
        const r = 0.55 * this.ppu;
        g.setDepth(y - 1.5);
        if (remaining > 0) {
          const start = -Math.PI / 2;
          g.lineStyle(4, COLORS.void, 0.25).strokeCircle(x, y, r);
          g.lineStyle(4, COLORS.hit, 0.95)
            .beginPath()
            .arc(x, y, r, start, start + 2 * Math.PI * (1 - remaining))
            .strokePath();
        } else if (wasCharging) {
          // 다 찼다: 한 번 반짝
          const ring = this.add
            .circle(x, y, r)
            .setStrokeStyle(4, COLORS.hit, 1)
            .setDepth(y - 1.5);
          this.tweens.add({
            targets: ring,
            scale: 1.4,
            alpha: 0,
            duration: 220,
            ease: "Quad.easeOut",
            onComplete: () => ring.destroy(),
          });
        }
      }

      /** 발밑 먼지 한 점: 퍼지면서 사라진다. size는 배율 */
      private dust(x: number, y: number, depth: number, size: number) {
        const r = 0.26 * this.ppu * size;
        const puff = this.add
          .ellipse(
            x + Phaser.Math.Between(-3, 3),
            y + Phaser.Math.Between(-2, 2),
            r * 2,
            r * 1.2,
            COLORS.dust,
            0.9,
          )
          .setDepth(depth);
        this.tweens.add({
          targets: puff,
          scale: 2,
          alpha: 0,
          duration: 320,
          ease: "Quad.easeOut",
          onComplete: () => puff.destroy(),
        });
      }

      /**
       * 맞은 순간 효과. 일반: 하얗게 번쩍 + 작은 충격 고리.
       * 강한 넉백(달리기 찌르기): 더 길게 번쩍 + 주황 고리 두 겹 + 화면 흔들림 + 밀려나는 동안 먼지 자국
       */
      private hitEffect(b: Body, kind: "normal" | "heavy") {
        const v = this.view(b);
        const heavy = kind === "heavy";
        v.heavy = heavy;
        const s = this.toScreen(b.x, b.y);
        const cy = s.y - C.handHeight * this.ppu;

        v.sprite.setTint(COLORS.hit).setTintMode(Phaser.TintModes.FILL);
        this.time.delayedCall(heavy ? 140 : 100, () =>
          v.sprite.clearTint().setTintMode(Phaser.TintModes.MULTIPLY),
        );

        const rings = heavy ? [0, 70] : [0];
        for (const delay of rings) {
          const ring = this.add
            .circle(s.x, cy, (heavy ? 0.6 : 0.42) * this.ppu)
            .setStrokeStyle(heavy ? 6 : 4, heavy ? COLORS.heavyHit : COLORS.hit, 1)
            .setDepth(10_000 + 1); // 이름표·별보다 위
          this.tweens.add({
            targets: ring,
            scale: heavy ? 2.6 : 1.8,
            alpha: 0,
            delay,
            duration: heavy ? 320 : 240,
            ease: "Quad.easeOut",
            onComplete: () => ring.destroy(),
          });
        }
        if (heavy) this.cameras.main.shake(160, 0.008);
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

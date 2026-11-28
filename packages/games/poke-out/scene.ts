// 여의봉 게임 씬 (M1-9). 서버(또는 로컬 루프) 스냅샷을 그리기만 한다: 판정은 rules.ts가 한다.
// 그림 기준은 docs/ART.md, 규칙은 docs/GAMES.md.
import { SCENE_UI, CORRECTION_MS, DEFAULT_TICK_RATE, lerpFactor } from "@hocade/shared";
import type { GameScene, GameSceneContext, StandardInput } from "@hocade/shared";
import Phaser from "phaser";
import { FIGURE_ORIGIN, POKE_HAND } from "./art";
import atlasJson from "./assets/atlas.json";
import { manifest } from "./manifest";
import {
  type Body,
  DEFAULT_CONFIG as C,
  type PokeOutState,
  rules,
  stageTiles,
  type Tile,
} from "./rules";

const ATLAS = "poke-out";
const atlasUrl = new URL("./assets/atlas.svg", import.meta.url).href;

/** 화면 색 (테두리 없는 캐릭터가 묻히지 않는 중간 밝기 바닥, docs/ART.md) */
const COLORS = {
  void: SCENE_UI.bg.dark,
  floor: 0xb8c4a0,
  /** 바둑판처럼 한 칸 건너 조금 어둡게 (타일이 구분되게) */
  floorAlt: 0xafbb96,
  floorEdge: 0x8e9a76,
  /** 타일 옆면 (두께) */
  floorSide: 0x6f7a5a,
  danger: 0xe05d5d,
  dust: 0xf2efe4,
  hit: 0xffffff,
  heavyHit: 0xffb347,
  /** 내 캐릭터 표시 (발밑 링·방향 화살표) */
  me: 0xffd84d,
};

/** 무대 지름이 화면 짧은 변에서 차지하는 비율 */
const STAGE_FILL = 0.9;
/** 걷기 프레임 전환 간격 (ms). 달리면 절반 */
const WALK_MS = 140;
/** 달리기·미끄러짐·강한 넉백 중 발밑 먼지를 뿌리는 간격 (ms) */
const DUST_MS = 60;
/** 내 발밑 링 반지름 (무대 단위, 가로·세로). 그림자보다 조금 크게 */
const MARK_RX = 0.6;
const MARK_RY = 0.3;
/** 방향 화살표: 발에서의 거리, 크기 (무대 단위) */
const AIM_DIST = 1.0;
const AIM_SIZE = 0.32;
/** 달리기·미끄러짐 중 앞으로 기울이는 각도 (rad) */
const LEAN = 0.18;
/** 찌를 때 손 뒤로 남기는 손잡이 길이 (무대 단위). 쥐고 있는 모양을 만드는 장식이라 판정에는 없다 */
const STAFF_GRIP = 0.35;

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
 * 이번 스냅샷에서 막 맞았는가: 넉백 중이고 스턴이 지난 스냅샷보다 늘었다 (맞으면 stunMs가 다시 꽉 찬다).
 * 맞은 틱을 건너뛰고 몇 틱 앞을 받아도(예측, ADR-24) 한 번 잡고, 같은 틱을 다시 받아도(보정) 두 번 내지 않는다.
 * 강한 넉백(달리기 찌르기)은 넉백 거리가 runKnockbackMul배라 넉백 속도로 구분한다
 */
function hitKind(b: Body, before: Body | undefined): "none" | "normal" | "heavy" {
  if (b.outAt !== null || b.knockMs === 0 || b.stunMs <= (before?.stunMs ?? 0)) return "none";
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
      /** 예측이 고쳐질 때 상대가 보이던 자리와 새 자리의 차이. CORRECTION_MS에 걸쳐 0으로 줄인다 (ADR-24) */
      private offsets = new Map<string, { x: number; y: number }>();
      private lastFrame = 0;
      private views = new Map<string, View>();
      private stage!: Phaser.GameObjects.Graphics;
      private timer!: Phaser.GameObjects.Text;
      private ppu = 1;
      private lastSent = "";
      private unsubscribe?: () => void;
      /** 내 캐릭터 표시: 발밑 링(키보드에서는 쿨타임 게이지 겸용)과 방향 화살표 */
      private gauge!: Phaser.GameObjects.Graphics;
      /** 이번 쿨타임 전체 길이 (일반·달리기 찌르기마다 다름), 지난 스냅샷의 남은 쿨타임 */
      private cdTotal = 0;
      private cdLast = 0;
      private cdShown = 0;
      /** 내 캐릭터 화면 위치 (발, 이번 프레임 보간 위치) */
      private mePos?: { x: number; y: number };
      /** 떨어지는 효과를 이미 낸 타일 */
      private dropped = new Set<string>();
      /**
       * 서버가 떨어졌다고 확인한 몸 (SPEC M4-19). 낙사 연출은 되돌릴 수 없으므로 예측(snapshot)의 outAt이 아니라
       * 이것으로 판단한다 — 예측은 상대가 가장자리로 계속 걷는다고 보거나 빨간 타일이 먼저 사라져 틀리게 떨어뜨릴 수 있다
       */
      private outIds = new Set<string>();

      constructor() {
        super("poke-out");
      }

      preload() {
        // 아틀라스 JSON은 번들에 들어 있으므로 객체로 넘긴다
        this.load.atlas(ATLAS, atlasUrl, atlasJson);
      }

      create() {
        this.cameras.main.setBackgroundColor(COLORS.void);
        this.stage = this.add.graphics().setDepth(-2);
        this.gauge = this.add.graphics();
        // 남은 시간: 무대(원)와 겹치지 않는 왼쪽 위 모서리. 마지막 10초는 빨갛게
        this.timer = this.add
          .text(14, 12, "", {
            fontFamily: "sans-serif",
            fontSize: "26px",
            fontStyle: "bold",
            color: "#ffffff",
            backgroundColor: "#1f2433cc",
            padding: { x: 10, y: 4 },
          })
          .setOrigin(0, 0)
          .setDepth(10_000);

        this.unsubscribe = ctx.net.onSnapshot((snap, confirmed) => {
          const next = rules.decode(snap);
          // 로컬 루프는 confirmed가 없다: 그릴 상태가 곧 판정이다
          const server = confirmed === undefined ? next : rules.decode(confirmed);
          for (const b of server.bodies) if (b.outAt !== null) this.outIds.add(b.id);
          const before = this.curr;
          if (before && next.t <= before.t) this.correct(before, next);
          else {
            this.prev = before;
            this.recvAt = this.time.now;
          }
          this.curr = next;
          // 맞은 순간 효과는 스냅샷마다 한 번만 (프레임마다 그리는 drawBody가 아니라 여기서)
          for (const b of next.bodies) {
            const kind = hitKind(
              b,
              before?.bodies.find((o) => o.id === b.id),
            );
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
        // 캔버스 크기는 쓰는 쪽이 정한다 (데모는 가로 640×480, 방 화면은 세로 720×1280 또는 가로 창에서 1280×720, SPEC Q57):
        // 짧은 변의 STAGE_FILL만큼이 무대 지름이 되게 맞춘다
        const { width, height } = this.scale;
        this.ppu = (Math.min(width, height) * (STAGE_FILL / 2)) / s.startRadius;
        this.drawStage(s);

        // 두 스냅샷 사이를 보간해 부드럽게 (shared/netcode.ts — 웹 넷코드와 같은 규칙)
        const tickMs = 1000 / (manifest.tickRate ?? DEFAULT_TICK_RATE);
        const k = this.prev ? lerpFactor(this.recvAt, this.time.now, tickMs) : 1;
        this.decayOffsets();
        for (const b of s.bodies) {
          const p = this.prev?.bodies.find((o) => o.id === b.id) ?? b;
          const o = this.offsets.get(b.id);
          this.drawBody(
            b,
            p.x + (b.x - p.x) * k + (o?.x ?? 0),
            p.y + (b.y - p.y) * k + (o?.y ?? 0),
            p,
          );
        }
        const left = Math.ceil(Math.max(0, manifest.durationSec - s.t / 1000));
        this.timer.setText(String(left)).setColor(left <= 10 ? "#ff8a80" : "#ffffff");
        this.drawMe(s);
      }

      /**
       * 같은 틱을 다시 받았다 = 서버 스냅샷으로 예측이 고쳐졌다 (ADR-24). 상대가 지금 보이는 자리에서 튀지 않게
       * 차이를 offset으로 두고 CORRECTION_MS에 걸쳐 줄인다. 내 캐릭터는 내 입력 그대로라 바로 그린다
       */
      private correct(before: PokeOutState, next: PokeOutState) {
        const k = this.prev
          ? lerpFactor(this.recvAt, this.time.now, 1000 / (manifest.tickRate ?? DEFAULT_TICK_RATE))
          : 1;
        for (const b of next.bodies) {
          if (b.id === ctx.me) continue;
          const old = before.bodies.find((o) => o.id === b.id);
          if (!old) continue;
          const p = this.prev?.bodies.find((o) => o.id === b.id);
          const o = this.offsets.get(b.id) ?? { x: 0, y: 0 };
          // 보간 중인 자리 기준: (prev→old) 대신 (prev→b)를 그리게 되므로 그 차이만큼
          const w = p ? k : 1;
          o.x += (old.x - b.x) * w;
          o.y += (old.y - b.y) * w;
          this.offsets.set(b.id, o);
        }
      }

      /** offset을 CORRECTION_MS에 걸쳐 줄인다 (지수 감소: CORRECTION_MS 뒤 약 5%) */
      private decayOffsets() {
        const now = this.time.now;
        const dt = Math.max(0, now - (this.lastFrame || now));
        this.lastFrame = now;
        const keep = Math.exp((-3 * dt) / CORRECTION_MS);
        for (const [id, o] of this.offsets) {
          o.x *= keep;
          o.y *= keep;
          if (Math.abs(o.x) + Math.abs(o.y) < 1e-3) this.offsets.delete(id);
        }
      }

      /** 입력은 바뀌었을 때만 보낸다 (ARCHITECTURE §7) */
      private sendInput(input: StandardInput) {
        const key = JSON.stringify(input);
        if (key === this.lastSent) return;
        this.lastSent = key;
        ctx.net.send(input);
      }

      private toScreen(x: number, y: number) {
        return { x: this.scale.width / 2 + x * this.ppu, y: this.scale.height / 2 + y * this.ppu };
      }

      /**
       * 타일 무대 (rules.ts stageTiles). 판정과 같은 시간표로 그린다.
       * - 타일마다 옆면(두께)을 먼저 그리고 윗면을 바둑판 두 색으로
       * - 빨간 표시: 사라질 때가 가까울수록 빠르게 깜빡인다
       * - 사라지는 순간 그 자리에서 타일이 아래로 떨어지며 사라진다 (한 번만)
       */
      private drawStage(s: PokeOutState) {
        const g = this.stage.clear();
        const stage = stageTiles(C, s.startRadius, s.tileSeed);
        const size = C.tileSize * this.ppu;
        const side = Math.max(4, size * 0.16);
        const gap = 1;
        const live: Tile[] = [];
        for (const tile of stage.tiles) {
          if (s.t >= tile.goneAt) {
            this.dropTile(tile, size, side);
            continue;
          }
          live.push(tile);
        }
        // 옆면을 먼저 모두 그려야 아래 줄 타일 윗면이 위 줄 옆면을 덮는다
        g.fillStyle(COLORS.floorSide);
        for (const tile of live) {
          const p = this.tileScreen(tile);
          g.fillRect(p.x + gap, p.y + gap, size - gap * 2, size - gap * 2 + side);
        }
        for (const tile of live) {
          const p = this.tileScreen(tile);
          const base = (tile.i + tile.j) % 2 === 0 ? COLORS.floor : COLORS.floorAlt;
          g.fillStyle(base).fillRect(p.x + gap, p.y + gap, size - gap * 2, size - gap * 2);
          if (s.t >= tile.warnAt) {
            // 남은 시간이 줄수록 빠르게 깜빡 (주기 300ms → 100ms)
            const left = (tile.goneAt - s.t) / C.tileWarnMs;
            const period = 100 + 200 * left;
            const blink = 0.5 + 0.5 * Math.sin((this.time.now / period) * Math.PI * 2);
            g.fillStyle(COLORS.danger, 0.45 + 0.45 * blink).fillRect(
              p.x + gap,
              p.y + gap,
              size - gap * 2,
              size - gap * 2,
            );
          }
        }
      }

      /** 타일 왼쪽 위 모서리의 화면 좌표 */
      private tileScreen(tile: Tile) {
        return this.toScreen(tile.i * C.tileSize, tile.j * C.tileSize);
      }

      /** 사라진 타일: 그 자리에서 아래로 떨어지며 작아지고 흐려진다 (타일마다 한 번) */
      private dropTile(tile: Tile, size: number, side: number) {
        const key = `${tile.i},${tile.j}`;
        if (this.dropped.has(key)) return;
        this.dropped.add(key);
        const p = this.tileScreen(tile);
        const piece = this.add
          .rectangle(p.x + size / 2, p.y + size / 2, size - 2, size - 2 + side, COLORS.danger)
          .setDepth(-1);
        this.tweens.add({
          targets: piece,
          y: `+=${size * 1.2}`,
          scale: 0.6,
          alpha: 0,
          duration: 450,
          ease: "Quad.easeIn",
          onComplete: () => piece.destroy(),
        });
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
        if (this.outIds.has(b.id)) {
          this.fall(v);
          return;
        }
        // 예측에서만 떨어졌으면 서버가 확인할 때까지 그 자리에 서 있는 것으로 그린다 (M4-19)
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
          // 여의봉은 **손에서** 나간다 (M4-13): 그림의 손(POKE_HAND, 좌우 반전 반영)에서 시작해
          // 손 뒤로 손잡이를 조금 남기고 앞쪽이 늘었다 줄어든다 — 쥐고 찌르는 모양이 된다.
          // 끝점은 판정의 끝(몸 가장자리 + staffLength, 손 높이)과 **같게** 두어 "보이는 대로 맞는다"를 지킨다.
          // 두께도 판정 두께(2 × staffHalfWidth)에 맞춘다 — 아트는 120px = 1칸이고 캐릭터는 62px = 1칸이라
          // 캐릭터 배율(scale)을 그대로 쓰면 2.3배 두꺼워진다
          const elapsed = C.attackMs - b.attackMs;
          const half = C.attackMs / 2;
          const p = elapsed < half ? elapsed / half : Math.max(0, 1 - (elapsed - half) / half);
          const reachUnits = C.bodyRadius + C.staffLength;
          const tip = this.toScreen(x + b.ax * reachUnits, y + b.ay * reachUnits);
          const hand = {
            x: s.x + POKE_HAND.x * scale * (v.flip ? -1 : 1),
            y: s.y + POKE_HAND.y * scale,
          };
          const tipY = tip.y - C.handHeight * this.ppu;
          const angle = Math.atan2(tipY - hand.y, tip.x - hand.x);
          const reach = Math.hypot(tip.x - hand.x, tipY - hand.y);
          const grip = STAFF_GRIP * this.ppu;
          v.staff
            .setVisible(p > 0)
            .setPosition(hand.x - Math.cos(angle) * grip, hand.y - Math.sin(angle) * grip)
            .setRotation(angle)
            .setScale(
              (grip + reach * p) / v.staff.width,
              (2 * C.staffHalfWidth * this.ppu) / v.staff.height,
            )
            .setDepth(depth + 1);
        } else {
          v.staff.setVisible(false);
        }
      }

      /**
       * 내 캐릭터 표시 (내 화면에만):
       * - 발밑 노란 타원 링: 여러 명 사이에서 나를 바로 찾게 한다
       * - 링 앞 화살표: 지금 찌르면 나갈 방향(바라보는 방향 fx·fy). 조준 보정으로 실제 방향이 조금 꺾일 수 있다
       * - 찌르기 쿨타임: 남은 비율 = 남은 쿨타임 ÷ 이번 쿨타임 전체 (스냅샷 사이는 경과 시간만큼 줄여 부드럽게).
       *   터치는 찌르기 버튼에 표시(hud), 키보드는 링이 어두워졌다가 12시부터 시계 방향으로 다시 밝아지고 다 차면 한 번 반짝
       */
      private drawMe(s: PokeOutState) {
        const me = s.bodies.find((b) => b.id === ctx.me);
        const g = this.gauge.clear();
        if (!me || this.outIds.has(me.id) || !this.mePos) {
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

        const { x, y } = this.mePos;
        const rx = MARK_RX * this.ppu;
        const ry = MARK_RY * this.ppu;
        g.setDepth(y - 1.5);
        // 링: 키보드에서 쿨타임 중이면 어두운 링 위로 찬 만큼만 밝게
        const filled = ctx.hud?.touch ? 1 : 1 - remaining;
        if (filled < 1) g.lineStyle(4, COLORS.void, 0.4).strokeEllipse(x, y, rx * 2, ry * 2);
        if (filled > 0) {
          g.lineStyle(4, COLORS.me, 1).beginPath();
          const steps = Math.max(2, Math.ceil(48 * filled));
          for (let i = 0; i <= steps; i++) {
            const a = -Math.PI / 2 + 2 * Math.PI * filled * (i / steps);
            const px = x + rx * Math.cos(a);
            const py = y + ry * Math.sin(a);
            if (i === 0) g.moveTo(px, py);
            else g.lineTo(px, py);
          }
          g.strokePath();
        }
        if (remaining === 0 && wasCharging && !ctx.hud?.touch) {
          // 다 찼다: 한 번 반짝
          const ring = this.add
            .ellipse(x, y, rx * 2, ry * 2)
            .setStrokeStyle(4, COLORS.me, 1)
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

        // 방향 화살표: 스턴·공격 중에는 숨김 (공격 중에는 여의봉이 방향을 보여준다)
        if (me.stunMs > 0 || me.knockMs > 0 || me.attackMs > 0) return;
        const d = AIM_DIST * this.ppu;
        const len = AIM_SIZE * this.ppu;
        const ax = x + me.fx * d;
        const ay = y + me.fy * d;
        const ang = Math.atan2(me.fy, me.fx);
        const pt = (r: number, t: number) => ({
          x: ax + r * Math.cos(ang + t),
          y: ay + r * Math.sin(ang + t),
        });
        const tip = pt(len, 0);
        const l = pt(len * 0.8, (Math.PI * 3) / 4);
        const r = pt(len * 0.8, (-Math.PI * 3) / 4);
        g.fillStyle(COLORS.me, 1).fillTriangle(tip.x, tip.y, l.x, l.y, r.x, r.y);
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

      /**
       * 낙사: 그림자가 먼저 사라지고, 캐릭터는 아래로 떨어지며 작아지고(멀어짐) 살짝 돌며 흐려진다.
       * 떨어진 자리에 먼지 한 번
       */
      private fall(v: View) {
        if (v.falling) return;
        v.falling = true;
        v.staff.setVisible(false);
        v.stars.setVisible(false);
        this.dust(v.sprite.x, v.sprite.y, v.sprite.depth - 2, 1.4);
        this.tweens.add({ targets: [v.shadow, v.label], alpha: 0, duration: 150 });
        this.tweens.add({
          targets: v.sprite,
          y: `+=${0.9 * this.ppu}`,
          scale: v.sprite.scaleX * 0.35,
          angle: v.flip ? -25 : 25,
          alpha: 0,
          duration: 600,
          ease: "Quad.easeIn",
        });
      }
    },
};

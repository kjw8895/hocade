// 폭탄 돌리기 씬 (SPEC M5-104): 캐릭터는 미로탈출과 같은 그림(서기·걷기·만세, 가는 쪽으로 좌우 뒤집기)이고
// 폭탄은 도형으로 그린다.
// 프레임마다 바뀌는 값은 React state에 넣지 않는다.
//
// 나는 snapshot(예측)으로, 상대는 그 사람의 걸음 번호 축에서 조금 과거(ADR-46)로 그린다. 매 프레임 ctx.net.frame()으로
// 걸음 사이를 보간한다 (SPEC M5-52). 무대는 스냅샷에 없다: 라운드 시드와 첫 스냅샷의 참가자로 서버와 같은 world를 만들고
// snapshot의 events(서버 사건 + 내 예측 사건)를 차례로 반영한다 (applyLaneEvents).
// 폭탄: 몸의 hold(그 사람이 그 걸음에 들었다)로 그 몸 위에 그린다. 넘겨받는 중인 폭탄(받는 사람이 아직 안 든 폭탄)은
// 넘긴 사람에서 받는 사람으로 날아가게 그린다 — 넘긴 사람 화면에서는 바로 떠나고, 받는 사람 화면에서는 도착 걸음에 손에 들어온다.
// 남은 시간은 든 사람의 걸음으로 세어 폭탄 위에 초로 보이다가 10초 남으면 가리고, 그때부터 폭탄이 점점 빠르게
// 반짝인다 (초당 2번 → 6번, SPEC Q137). 반짝임도 걸음으로 세므로 화면마다 같은 걸음에 같은 상태다.
// 폭발 (SPEC M5-106, Q140): 터진 사람을 이 화면에서 처음 본 시각부터 번쩍·폭발 구름 → 휘청 → 주저앉기(그을린 그림) →
// 머리 위 연기 순서로 그린다. 화면 연출일 뿐이라 걸음 시계와 맞추지 않는다. 서버는 모두 끝난 뒤 3초(allDoneEndSec) 기다린다.
// 캐릭터 밑 닉네임은 공용 이름표(../_ui/nameTags.ts, SPEC M5-107)
import type {
  GameScene,
  GameSceneContext,
  LaneEvent,
  LaneFrame,
  LaneSnapshot,
  StandardInput,
} from "@hocade/shared";
import {
  PLAYER_COLORS,
  SCENE_UI,
  applyLaneEvents,
  createRng,
  laneParticipants,
} from "@hocade/shared";
import Phaser from "phaser";
import { createNameTags, type NameTags } from "../_ui/nameTags";
import { FIGURE_H, FIGURE_ORIGIN, frameName, type BombPassPose } from "./art";
import { BLINK, blinkOn } from "./blink";
import atlasJson from "./assets/atlas.json";
import { manifest } from "./manifest";
import { BODY_RADIUS, BOMB, STEP_MS, rules, type BombPassBody, type BombPassWorld } from "./rules";

const ATLAS = "bomb-pass";
const atlasUrl = new URL("./assets/atlas.svg", import.meta.url).href;

const COLORS = {
  bg: SCENE_UI.bg.light,
  floor: 0xd8cfba,
  shadow: 0x1f2433,
  me: 0x1f2433,
  bomb: 0x1f2433,
  spark: 0xe8b030,
  blink: 0xe2553b,
  flash: 0xfff4c2,
  smoke: 0x6f6a64,
};

/** 폭발 연출 시각 (터진 사람을 처음 본 뒤 ms) */
const BOOM = {
  /** 번쩍임·폭발 구름 */
  flashMs: 350,
  /** 이때까지 휘청, 그 뒤 주저앉기 */
  stunMs: 150,
  /** 주저앉으며 눌렸다 펴지는 시간 */
  squashMs: 300,
  /** 연기 하나가 피어올라 사라지는 시간 */
  smokeMs: 1100,
};

/** 캐릭터 높이 (무대 칸). 발은 몸 가운데보다 조금 아래 (미로탈출과 같은 비율) */
const FIGURE_UNITS = 1.25;
const FEET_BELOW = 0.38;
/** 걷기 그림 전환 간격 (ms, 미로탈출과 같다) */
const WALK_MS = 140;

/** 화면의 이만큼을 무대로 쓴다 */
const STAGE_FILL = 0.92;

export const scene: GameScene = {
  create: (ctx: GameSceneContext) =>
    class BombPassScene extends Phaser.Scene {
      private seedWorld: BombPassWorld | null = null;
      private world: BombPassWorld | null = null;
      private eventsKey = "";
      private mine: BombPassBody | null = null;
      private others = new Map<string, BombPassBody>();
      private lastSent = "";
      private g!: Phaser.GameObjects.Graphics;
      private top!: Phaser.GameObjects.Graphics;
      private sprites = new Map<string, Phaser.GameObjects.Image>();
      private fuse!: Phaser.GameObjects.Text;
      /** 터진 사람을 이 화면에서 처음 본 시각 (this.time.now) */
      private boomAt = new Map<string, number>();
      /** 캐릭터 밑 닉네임 (공용 이름표, SPEC M5-107) */
      private names!: NameTags;
      private unsubscribe?: () => void;

      constructor() {
        super(manifest.id);
      }

      preload() {
        this.load.atlas(ATLAS, atlasUrl, atlasJson);
      }

      create() {
        this.cameras.main.setBackgroundColor(COLORS.bg);
        this.g = this.add.graphics().setDepth(0);
        this.top = this.add.graphics().setDepth(1000);
        this.names = createNameTags(this, ctx.players, ctx.me);
        this.fuse = this.add
          .text(0, 0, "", {
            fontFamily: "sans-serif",
            fontSize: "34px",
            fontStyle: "bold",
            color: "#1f2433",
          })
          .setOrigin(0.5, 1)
          .setDepth(1001)
          .setVisible(false);
        // 로컬 루프는 past가 없다 → snapshot이 곧 확인된 상태다
        this.unsubscribe = ctx.net.onSnapshot((snap, _confirmed, past) => {
          const now = snap as LaneSnapshot;
          const old = (past as LaneSnapshot | undefined) ?? now;
          this.receiveEvents(now);
          const raw = now.bodies[ctx.me];
          this.mine = raw === undefined ? null : rules.decode(raw);
          this.others.clear();
          for (const [id, b] of Object.entries(old.bodies)) {
            if (id !== ctx.me) this.others.set(id, rules.decode(b));
          }
        });
        this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.unsubscribe?.());
        this.events.once(Phaser.Scenes.Events.DESTROY, () => this.unsubscribe?.());
      }

      /** 시드 world는 첫 스냅샷의 참가자로 만든다 (서버·laneNet과 같은 목록). 사건이 바뀌면 다시 쌓는다 */
      private receiveEvents(now: LaneSnapshot) {
        if (!this.seedWorld) {
          this.seedWorld = rules.world(
            createRng(ctx.seed),
            rules.config(ctx.difficulty),
            laneParticipants(Object.keys(now.bodies)),
          );
          this.world = this.seedWorld;
        }
        const events: LaneEvent[] | undefined = now.events;
        const key = JSON.stringify(events?.map((e) => e.e) ?? []);
        if (key === this.eventsKey) return;
        this.eventsKey = key;
        this.world = applyLaneEvents(rules, this.seedWorld, events);
      }

      override update() {
        this.sendInput(ctx.input.read());
        this.applyFrame(ctx.net.frame?.() as LaneFrame | undefined);
        const w = this.world;
        const g = this.g.clear();
        this.top.clear();
        this.fuse.setVisible(false);
        if (!w) return;
        const { width, height } = this.scale;
        const ppu = Math.min((width * STAGE_FILL) / w.width, (height * STAGE_FILL) / w.height);
        const cx = width / 2;
        const cy = height / 2;
        const at = (b: { x: number; y: number }) => ({ x: cx + b.x * ppu, y: cy + b.y * ppu });
        g.fillStyle(COLORS.floor, 1).fillRect(
          cx - (w.width / 2) * ppu,
          cy - (w.height / 2) * ppu,
          w.width * ppu,
          w.height * ppu,
        );
        const bodies = new Map(this.others);
        if (this.mine) bodies.set(ctx.me, this.mine);
        for (const [id, sprite] of this.sprites) {
          if (!bodies.has(id)) sprite.setVisible(false);
        }
        for (const [id, b] of bodies) this.drawBody(id, b, at(b), ppu);
        this.names.endFrame();
        // 넘겨받는 중인 폭탄: 받는 사람이 아직 들지 않았으면 넘긴 사람 → 받는 사람으로 날아간다 (비행 걸음 동안)
        const bomb = w.bomb;
        const to = bomb ? bodies.get(bomb.holder) : undefined;
        const from = bomb?.giver === undefined ? undefined : bodies.get(bomb.giver);
        if (bomb && to && !to.hold && from && bomb.passStep !== undefined) {
          const myN = this.mine?.n ?? 0;
          const k = Math.max(0, Math.min(1, (myN - bomb.passStep) / BOMB.flightSteps));
          const p = at({ x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k });
          this.drawBomb(
            p.x,
            p.y - FIGURE_UNITS * 0.5 * ppu,
            BODY_RADIUS * 0.45 * ppu,
            bomb.fuseEnd - to.n,
          );
        }
      }

      /** 걸음 사이를 보간한 몸으로 바꾼다 (frame이 없으면 onSnapshot으로 받은 그대로) */
      private applyFrame(f: LaneFrame | undefined) {
        const lerp = (a: unknown, b: unknown, k: number): BombPassBody => {
          const from = rules.decode(a);
          const to = rules.decode(b);
          return { ...to, x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k };
        };
        if (f?.me) this.mine = lerp(f.me.prev, f.me.curr, f.me.alpha);
        if (f?.others) {
          this.others.clear();
          for (const [id, o] of Object.entries(f.others)) {
            if (id !== ctx.me) this.others.set(id, lerp(o.prev, o.curr, o.alpha));
          }
        }
      }

      /** 캐릭터 + 든 폭탄(머리 위) + 남은 초 */
      private drawBody(id: string, b: BombPassBody, p: { x: number; y: number }, ppu: number) {
        const feet = p.y + FEET_BELOW * ppu;
        const color = b.index % PLAYER_COLORS.length;
        let sprite = this.sprites.get(id);
        if (!sprite) {
          sprite = this.add
            .image(0, 0, ATLAS, frameName(color, "idle"))
            .setOrigin(FIGURE_ORIGIN.x, FIGURE_ORIGIN.y);
          this.sprites.set(id, sprite);
        }
        this.g.fillStyle(COLORS.shadow, 0.22).fillEllipse(p.x, feet - 1, ppu * 0.6, ppu * 0.2);
        const scale = (FIGURE_UNITS * ppu) / FIGURE_H;
        const since = b.out === null ? null : this.boomSince(id);
        const squash = since === null ? 0 : this.squash(since);
        sprite
          .setVisible(true)
          .setFrame(frameName(color, this.pose(b, since)))
          .setFlipX(b.facing < 0)
          // 주저앉을 때 위아래로 눌렸다 펴진다
          .setScale(scale * (1 + squash * 0.5), scale * (1 - squash))
          .setPosition(p.x, feet)
          // 아래(앞)에 선 사람이 위에 그려진다
          .setDepth(10 + feet / 10_000);
        // 닉네임은 발 밑에. 터져 주저앉은 사람에게도 남는다 (누가 터졌는지 보이도록)
        this.names.place(id, p.x, feet, sprite.depth, FIGURE_UNITS * ppu);
        const head = feet - FIGURE_UNITS * ppu;
        if (since !== null) this.drawBoom(p.x, head, ppu, since);
        if (id === ctx.me) {
          // 내 캐릭터 머리 위 작은 삼각형 (미로탈출과 같다). 폭탄을 들면 폭탄 위로 올린다
          const s = ppu * 0.16;
          const hy = head - ppu * (b.hold && b.out === null ? 0.75 : 0.15);
          this.top
            .fillStyle(COLORS.me, 1)
            .fillTriangle(p.x - s, hy - s, p.x + s, hy - s, p.x, hy + s * 0.6);
        }
        const bomb = this.world?.bomb;
        if (!b.hold || !bomb || b.out !== null) return;
        const r = BODY_RADIUS * 0.45 * ppu;
        // 남은 시간: 든 사람의 걸음으로 센다. 10초 남으면 숫자를 가리고 폭탄이 반짝인다
        const left = bomb.fuseEnd - b.n;
        this.drawBomb(p.x, head - r * 0.9, r, left);
        if (left > BOMB.hideSteps) {
          this.fuse
            .setText(String(Math.ceil((left * STEP_MS) / 1000)))
            .setPosition(p.x + r * 2.4, head - r * 0.2)
            .setVisible(true);
        }
      }

      /** 폭탄: 검은 공 + 위 심지 불꽃. 10초 남으면 빨강으로 점점 빠르게 반짝이고 켜질 때 조금 커진다 */
      private drawBomb(x: number, y: number, r: number, leftSteps: number) {
        const on = blinkOn(leftSteps);
        const size = on ? r * BLINK.scale : r;
        this.top.fillStyle(on ? COLORS.blink : COLORS.bomb, 1).fillCircle(x, y, size);
        if (on || leftSteps > BOMB.hideSteps) {
          this.top
            .fillStyle(COLORS.spark, 1)
            .fillCircle(x + size * 0.55, y - size * 1.05, size * 0.32);
        }
      }

      /** 터진 사람을 처음 본 뒤 지난 ms */
      private boomSince(id: string): number {
        const now = this.time.now;
        const at = this.boomAt.get(id);
        if (at === undefined) this.boomAt.set(id, now);
        return now - (at ?? now);
      }

      /** 주저앉는 동안 눌림 정도 (0~0.18): 휘청이 끝나면 눌렸다가 펴진다 */
      private squash(since: number): number {
        const k = (since - BOOM.stunMs) / BOOM.squashMs;
        return k <= 0 || k >= 1 ? 0 : Math.sin(k * Math.PI) * 0.18;
      }

      /** 폭발: 머리 위 폭탄 자리에서 번쩍 + 폭발 구름, 그 뒤로는 머리에서 연기가 몽글몽글 피어오른다 */
      private drawBoom(x: number, head: number, ppu: number, since: number) {
        const t = this.top;
        const y = head - BODY_RADIUS * 0.4 * ppu;
        if (since < BOOM.flashMs) {
          const k = since / BOOM.flashMs;
          const r = ppu * (0.3 + 0.9 * k);
          for (let i = 0; i < 6; i++) {
            const a = (i / 6) * Math.PI * 2;
            t.fillStyle(COLORS.smoke, 0.7 * (1 - k)).fillCircle(
              x + Math.cos(a) * r * 0.8,
              y + Math.sin(a) * r * 0.6,
              ppu * (0.2 + 0.15 * k),
            );
          }
          t.fillStyle(COLORS.spark, 0.9 * (1 - k)).fillCircle(x, y, r * 0.8);
          t.fillStyle(COLORS.flash, 1 - k).fillCircle(x, y, r * 0.5);
        }
        if (since < BOOM.stunMs) return;
        // 연기 셋이 엇갈려 올라가며 커지고 흐려진다
        const smokeY = head + FIGURE_UNITS * 0.35 * ppu;
        for (let i = 0; i < 3; i++) {
          const k = ((since - BOOM.stunMs) / BOOM.smokeMs + i / 3) % 1;
          t.fillStyle(COLORS.smoke, 0.45 * (1 - k)).fillCircle(
            x + Math.sin(k * 5 + i * 2) * ppu * 0.12,
            smokeY - k * ppu * 0.9,
            ppu * (0.08 + 0.12 * k),
          );
        }
      }

      /** 서기·걷기·만세 (미로탈출과 같다). 남이 터져 끝난 사람(공동 1등)은 만세, 터진 사람은 휘청 뒤 주저앉기 */
      private pose(b: BombPassBody, since: number | null): BombPassPose {
        if (since !== null) return since < BOOM.stunMs ? "stun" : "slump";
        const w = this.world;
        if (b.out === null && w && rules.finished(w, b)) return "cheer";
        if (b.moving && b.out === null) {
          return Math.floor(this.time.now / WALK_MS) % 2 === 0 ? "walk" : "idle";
        }
        return "idle";
      }

      /** 입력은 바뀌었을 때만 넷에 알린다. 서버로는 넷이 걸음마다 묶어 보낸다 (ARCHITECTURE §7.1) */
      private sendInput(input: StandardInput) {
        const key = JSON.stringify(input);
        if (key === this.lastSent) return;
        this.lastSent = key;
        ctx.net.send(input);
      }
    },
};

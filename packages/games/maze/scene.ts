// 미로탈출 씬 (docs/GAMES.md "미로탈출 › 화면", SPEC M5-51). 스냅샷(LaneSnapshot)을 그리기만 한다: 판정은 rules.ts가 한다.
// 남은 시간·게임 설명·라운드 결과는 React가 그린다 (M3-6, M3-10). 프레임마다 바뀌는 값은 React state에 넣지 않는다.
//
// 나는 snapshot(예측)으로, 상대는 past(조금 과거의 서버 상태)로 그린다. 매 프레임 ctx.net.frame()을 불러 걸음을 진행하고,
// 돌려받은 LaneFrame의 비율(걸음 시계 기준)로 걸음 사이를 보간한다 (ADR-35). frame이 없는 동안(카운트다운 미리보기)은
// onSnapshot으로 받은 상태를 그린다.
// 무대: 라운드 시드로 서버와 같은 미로를 만들고, snapshot의 events(서버 사건 + 내 예측 사건, SPEC M5-50)를 차례로 반영한다.
// 상대가 부순 벽은 알림을 받는 즉시 사라진다 — 상대 캐릭터는 과거로 그리므로 동작보다 최대 0.1초 먼저일 수 있다 (사용자 결정).
// 미로 전체를 한 화면에 그린다 (카메라 고정). 무대는 B 돌담 (시안 M5-49, 사용자 결정)
import type {
  GameScene,
  GameSceneContext,
  LaneEvent,
  LaneFrame,
  LaneSnapshot,
  StandardInput,
} from "@hocade/shared";
import {
  applyLaneEvents,
  createRng,
  DEFAULT_SNAPSHOT_RATE,
  lerpFactor,
  PLAYER_COLORS,
} from "@hocade/shared";
import Phaser from "phaser";
import { FIGURE_H, FIGURE_ORIGIN, frameName, type MazePose } from "./art";
import atlasJson from "./assets/atlas.json";
import { manifest } from "./manifest";
import { rules, type MazeBody, type MazeWorld } from "./rules";

const ATLAS = "maze";
const atlasUrl = new URL("./assets/atlas.svg", import.meta.url).href;

/** B 돌담: 회갈색 돌벽(엇갈려 쌓은 돌 무늬) + 흙바닥 (시안 THEMES.stone) */
const COLORS = {
  bg: 0xb9ad97,
  floor: 0xe6dcc6,
  floorDot: 0xd6c9ae,
  wall: 0x8c8274,
  wallTop: 0xa89e8e,
  wallDark: 0x5f574c,
  start: 0x3d8bff,
  goal: 0xe8b030,
  goalEdge: 0xc7921b,
  flash: 0xe8b030,
  shadow: 0x1f2433,
  me: 0x1f2433,
};
const HUD_TEXT = "#2c3242";

/** 미로를 놓을 자리 (캔버스 px): 위는 HUD, 아래는 조작부 + 여백, 옆 여백 (시안 layout) */
const TOP = 120;
const BOTTOM = 24;
const SIDE = 20;
/**
 * 터치 조작부가 덮는 **화면 아래** 높이 (CSS px). TouchControls의 p-6(24) + h-32(128) — 인내의 계단과 같은 값 (M5-36).
 * 캔버스가 이 띠까지 내려오면 그만큼 미로를 위로 올린다. 띠 위에서 끝나는 화면(데모 페이지·넓은 창)에서는 올리지 않는다
 */
const TOUCH_SAFE_PX = 160;
/** 조작부와 겹치는 양을 다시 재는 간격 (ms) */
const MEASURE_MS = 250;
/** 캐릭터 높이 (칸). 발은 칸 가운데보다 조금 아래 */
const FIGURE_CELLS = 1.25;
const FEET_BELOW = 0.38;
/** 걷기 그림 전환 간격 (ms) */
const WALK_MS = 140;
/** 벽이 부서질 때 고리가 퍼지는 시간 (ms) */
const FLASH_MS = 400;

interface View {
  sprite: Phaser.GameObjects.Image;
  prev: MazeBody;
  curr: MazeBody;
  at: number;
  key: string;
}

interface Layout {
  cell: number;
  ox: number;
  oy: number;
}

export const scene: GameScene = {
  create: (ctx: GameSceneContext) =>
    class MazeScene extends Phaser.Scene {
      private seedWorld = rules.world(createRng(ctx.seed), rules.config(ctx.difficulty));
      /** 지금 그리는 무대 = 시드 미로 + 사건 */
      private world: MazeWorld = this.seedWorld;
      private eventsKey = "";
      /** 부서진 칸 → 처음 본 시각 (고리 연출) */
      private brokenAt = new Map<number, number>();
      private views = new Map<string, View>();
      private done = new Set<string>();
      private floor!: Phaser.GameObjects.Graphics;
      private walls!: Phaser.GameObjects.Graphics;
      private fx!: Phaser.GameObjects.Graphics;
      private hud!: Phaser.GameObjects.Graphics;
      private breaksText!: Phaser.GameObjects.Text;
      private layout: Layout = { cell: 1, ox: 0, oy: 0 };
      private layoutKey = "";
      private wallsDirty = true;
      /** 조작부와 겹쳐 가려지는 캔버스 아래 높이 (캔버스 px) */
      private safe = 0;
      private measuredAt = -Infinity;
      private lastSent = "";
      private unsubscribe?: () => void;

      constructor() {
        super(manifest.id);
      }

      preload() {
        this.load.atlas(ATLAS, atlasUrl, atlasJson);
      }

      create() {
        this.cameras.main.setBackgroundColor(COLORS.bg);
        this.floor = this.add.graphics().setDepth(-3);
        this.walls = this.add.graphics().setDepth(-2);
        this.fx = this.add.graphics().setDepth(0);
        this.hud = this.add.graphics().setDepth(10);
        this.breaksText = this.add
          .text(0, 0, "", {
            fontFamily: "sans-serif",
            fontSize: "34px",
            fontStyle: "bold",
            color: HUD_TEXT,
          })
          .setOrigin(1, 0.5)
          .setDepth(10);
        // 로컬 루프는 past가 없다 → snapshot이 곧 확인된 상태다
        this.unsubscribe = ctx.net.onSnapshot((snap, _confirmed, past) => {
          const now = snap as LaneSnapshot;
          const old = (past as LaneSnapshot | undefined) ?? now;
          this.receiveEvents(now.events);
          for (const [id, raw] of Object.entries(now.bodies)) {
            const from = id === ctx.me ? raw : old.bodies[id];
            if (from !== undefined) this.receive(id, from);
          }
          for (const id of Object.keys(now.done ?? {})) this.done.add(id);
          for (const id of Object.keys(old.done ?? {})) this.done.add(id);
        });
        this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.unsubscribe?.());
        this.events.once(Phaser.Scenes.Events.DESTROY, () => this.unsubscribe?.());
      }

      /** 사건 목록이 바뀌었으면 시드 미로에서 다시 쌓는다 (내 예측 사건이 서버에서 뒤집혀 줄어들 때도 맞다) */
      private receiveEvents(events: LaneEvent[] | undefined) {
        const key = JSON.stringify(events?.map((e) => e.e) ?? []);
        if (key === this.eventsKey) return;
        this.eventsKey = key;
        this.world = applyLaneEvents(rules, this.seedWorld, events);
        for (const c of this.world.broken) {
          if (!this.brokenAt.has(c)) this.brokenAt.set(c, this.time.now);
        }
        this.wallsDirty = true;
      }

      /** 몸 하나를 받는다. 같은 몸이 다시 오면(예측을 다시 보냄) 보간을 끊지 않는다 */
      private receive(id: string, raw: unknown) {
        const key = JSON.stringify(raw);
        const v = this.views.get(id);
        if (v?.key === key) return;
        const body = rules.decode(raw);
        if (!v) {
          const sprite = this.add
            .image(0, 0, ATLAS, frameName(body.index % PLAYER_COLORS.length, "idle"))
            .setOrigin(FIGURE_ORIGIN.x, FIGURE_ORIGIN.y)
            .setDepth(id === ctx.me ? 2 : 1);
          this.views.set(id, { sprite, prev: body, curr: body, at: this.time.now, key });
          return;
        }
        v.prev = v.curr;
        v.curr = body;
        v.at = this.time.now;
        v.key = key;
      }

      override update() {
        this.sendInput(ctx.input.read());
        // 입력을 넘긴 뒤 걸음을 진행한다 (이번 프레임에 누른 키가 이번 걸음에 들어간다)
        const framed = this.framed(ctx.net.frame?.() as LaneFrame | undefined);
        const { width, height } = this.scale;
        this.measureSafe(height);
        this.relayout(width, height);
        if (this.wallsDirty) this.drawMaze();
        const snapMs = 1000 / (manifest.snapshotRate ?? DEFAULT_SNAPSHOT_RATE);

        const { cell: c, ox, oy } = this.layout;
        const toX = (x: number) => ox + x * c + c / 2;
        const toY = (y: number) => oy + y * c + c / 2;
        const fx = this.fx.clear();
        this.hud.clear();
        this.drawMarks(fx);

        const scale = (c * FIGURE_CELLS) / FIGURE_H;
        for (const [id, v] of this.views) {
          const f = framed.get(id);
          if (f) v.curr = f.curr;
          const prev = f?.prev ?? v.prev;
          const curr = f?.curr ?? v.curr;
          const k = f ? f.k : lerpFactor(v.at, this.time.now, snapMs);
          const x = toX(prev.x + (curr.x - prev.x) * k);
          const feet = toY(prev.y + (curr.y - prev.y) * k) + c * FEET_BELOW;
          fx.fillStyle(COLORS.shadow, 0.22).fillEllipse(x, feet - 1, c * 0.6, c * 0.2);
          v.sprite
            .setFrame(frameName(curr.index % PLAYER_COLORS.length, this.pose(id, curr)))
            .setFlipX(curr.facing < 0)
            .setScale(scale)
            .setPosition(x, feet);
          if (id === ctx.me) {
            // 내 캐릭터 머리 위 작은 삼각형 (겹쳐도 나를 찾을 수 있게)
            const hy = feet - c * (FIGURE_CELLS + 0.15);
            const s = c * 0.16;
            this.hud
              .fillStyle(COLORS.me, 1)
              .fillTriangle(x - s, hy - s, x + s, hy - s, x, hy + s * 0.6);
          }
        }
        const mine = this.views.get(ctx.me)?.curr;
        this.breaksText
          .setText(mine ? `${ctx.t("breaksLeft")} ${mine.breaks}` : "")
          .setPosition(width - 24, TOP * 0.55);
      }

      /** net.frame()이 돌려준 그릴 상태를 사람마다 (직전 몸, 지금 몸, 비율)로 푼다 */
      private framed(
        f: LaneFrame | undefined,
      ): Map<string, { prev: MazeBody; curr: MazeBody; k: number }> {
        const out = new Map<string, { prev: MazeBody; curr: MazeBody; k: number }>();
        if (f?.me) {
          out.set(ctx.me, {
            prev: rules.decode(f.me.prev),
            curr: rules.decode(f.me.curr),
            k: f.me.alpha,
          });
        }
        if (f?.past) {
          for (const [id, raw] of Object.entries(f.past.to.bodies)) {
            if (id === ctx.me) continue;
            const from = f.past.from.bodies[id];
            const curr = rules.decode(raw);
            out.set(id, {
              prev: from === undefined ? curr : rules.decode(from),
              curr,
              k: f.past.alpha,
            });
          }
          for (const id of Object.keys(f.past.to.done ?? {})) this.done.add(id);
        }
        return out;
      }

      private pose(id: string, b: MazeBody): MazePose {
        if (this.done.has(id)) return "cheer";
        if (b.moving) return Math.floor(this.time.now / WALK_MS) % 2 === 0 ? "walk" : "idle";
        return "idle";
      }

      /** 미로가 들어갈 칸 크기와 자리. 조작부에 가려지는 높이만큼 아래를 비운다 */
      private relayout(width: number, height: number) {
        const { width: W, height: H } = this.world;
        const aw = width - SIDE * 2;
        const ah = height - TOP - BOTTOM - this.safe;
        const cell = Math.floor(Math.min(aw / W, ah / H));
        const layout = {
          cell,
          ox: Math.round((width - cell * W) / 2),
          oy: Math.round(TOP + (ah - cell * H) / 2),
        };
        const key = `${layout.cell},${layout.ox},${layout.oy}`;
        if (key === this.layoutKey) return;
        this.layoutKey = key;
        this.layout = layout;
        this.wallsDirty = true;
      }

      /** 바닥·벽·잔해 (사건이나 자리가 바뀔 때만) */
      private drawMaze() {
        this.wallsDirty = false;
        const { cell: c, ox, oy } = this.layout;
        const w = this.world;
        const floor = this.floor.clear();
        floor
          .fillStyle(COLORS.floor, 1)
          .fillRoundedRect(ox - 6, oy - 6, c * w.width + 12, c * w.height + 12, 14);
        floor.fillStyle(COLORS.floorDot, 1);
        for (let y = 0; y < w.height; y++) {
          for (let x = 0; x < w.width; x++) {
            if (w.cells[y * w.width + x] === 1 || (x * 7 + y * 13) % 5 !== 0) continue;
            floor.fillCircle(ox + x * c + c * 0.3, oy + y * c + c * 0.65, c * 0.06);
          }
        }
        // 부서진 자리: 잔해 (돌 조각 다섯)
        floor.fillStyle(COLORS.wallDark, 0.45);
        for (const b of w.broken) {
          const bx = b % w.width;
          const by = (b - bx) / w.width;
          for (let k = 0; k < 5; k++) {
            const a = k * 1.3 + bx;
            floor.fillCircle(
              ox + bx * c + c / 2 + Math.cos(a) * c * 0.28,
              oy + by * c + c / 2 + Math.sin(a) * c * 0.28,
              c * (0.08 + 0.03 * (k % 2)),
            );
          }
        }
        // 돌벽: 어두운 줄눈 위에 돌, 줄마다 엇갈리게
        const g = this.walls.clear();
        for (let y = 0; y < w.height; y++) {
          for (let x = 0; x < w.width; x++) {
            if (w.cells[y * w.width + x] !== 1) continue;
            const px = ox + x * c;
            const py = oy + y * c;
            g.fillStyle(COLORS.wallDark, 1).fillRect(px, py, c, c);
            g.fillStyle(COLORS.wall, 1).fillRect(px + 1, py + 1, c - 2, c * 0.78);
            g.fillStyle(COLORS.wallTop, 1);
            g.fillRect(px + 2, py + 2, c * 0.45, c * 0.34);
            g.fillRect(px + c * 0.52, py + c * 0.4, c * 0.44, c * 0.34);
            if (y % 2 === 1) g.fillRect(px + c * 0.52, py + 2, c * 0.44, c * 0.34);
          }
        }
      }

      /** 시작(파란 점선 원)·도착(금색 별, 살짝 숨 쉬듯)·벽이 부서지는 고리 */
      private drawMarks(g: Phaser.GameObjects.Graphics) {
        const { cell: c, ox, oy } = this.layout;
        const { start, goal } = this.world;
        const sx = ox + start.x * c + c / 2;
        const sy = oy + start.y * c + c / 2;
        g.lineStyle(4, COLORS.start, 1);
        const dashes = 12;
        for (let i = 0; i < dashes; i++) {
          const a0 = (i / dashes) * Math.PI * 2;
          g.beginPath();
          g.arc(sx, sy, c * 0.42, a0, a0 + (Math.PI * 2) / dashes / 1.8);
          g.strokePath();
        }
        const pulse = 1 + Math.sin(this.time.now / 250) * 0.08;
        const star = starPoints(
          ox + goal.x * c + c / 2,
          oy + goal.y * c + c / 2,
          c * 0.44 * pulse,
          c * 0.2 * pulse,
        );
        g.fillStyle(COLORS.goal, 1).fillPoints(star, true);
        g.lineStyle(2, COLORS.goalEdge, 1).strokePoints(star, true);
        for (const [b, at] of this.brokenAt) {
          const age = (this.time.now - at) / FLASH_MS;
          if (age >= 1) continue;
          const bx = b % this.world.width;
          const by = (b - bx) / this.world.width;
          g.lineStyle(4, COLORS.flash, 1 - age).strokeCircle(
            ox + bx * c + c / 2,
            oy + by * c + c / 2,
            c * (0.4 + age * 0.6),
          );
        }
      }

      /** 조작부(화면 아래 TOUCH_SAFE_PX)가 캔버스를 얼마나 덮는지 재서 캔버스 px로 바꾼다 (인내의 계단과 같다) */
      private measureSafe(height: number) {
        if (!ctx.hud?.touch) return ((this.safe = 0), undefined);
        if (this.time.now - this.measuredAt < MEASURE_MS) return;
        this.measuredAt = this.time.now;
        const rect = this.scale.canvas.getBoundingClientRect();
        if (rect.height <= 0) return;
        // 보이는 화면 높이 (scene은 window를 쓰지 않는다 — 서버 타입 검사에도 걸린다)
        const view = this.scale.canvas.ownerDocument.documentElement.clientHeight;
        const hidden = Math.max(0, rect.bottom - (view - TOUCH_SAFE_PX));
        // 미로가 너무 작아지지 않게 캔버스의 40%까지만 비운다
        this.safe = Math.min(0.4, hidden / rect.height) * height;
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

/** 별 꼭짓점 10개 (바깥 r1, 안쪽 r2, 위가 뾰족) */
function starPoints(x: number, y: number, r1: number, r2: number): Phaser.Math.Vector2[] {
  const out: Phaser.Math.Vector2[] = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 === 0 ? r1 : r2;
    out.push(new Phaser.Math.Vector2(x + Math.cos(a) * r, y + Math.sin(a) * r));
  }
  return out;
}

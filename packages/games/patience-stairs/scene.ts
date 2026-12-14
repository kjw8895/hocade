// 인내의 계단 씬 (docs/GAMES.md "화면", SPEC M5-31). 스냅샷(LaneSnapshot)을 그리기만 한다: 판정은 rules.ts가 한다.
// 남은 시간·게임 설명·라운드 결과는 React가 그린다 (M3-6, M3-10). 프레임마다 바뀌는 값은 React state에 넣지 않는다.
//
// 나는 예측(서버와 어긋나지 않는다, ADR-31), 상대는 그 사람의 걸음 번호 축에서 조금 과거(ADR-46)로 그린다.
// 매 프레임 ctx.net.frame()을 불러 걸음을 진행하고, 돌려받은 LaneFrame의 비율(걸음 시계 기준)로 걸음 사이를 보간한다 —
// 받은 시각부터 보간하면 걸음 타이머가 흔들릴 때 멈췄다 튄다 (SPEC M5-52 측정, ADR-35). frame이 없는 동안(카운트다운
// 미리보기)은 onSnapshot으로 받은 상태를 그린다.
// 무대는 스냅샷에 없다: 라운드 시드로 서버와 같은 world를 만든다. 카메라는 내 캐릭터를 따라 위아래로 움직인다
// 캐릭터 밑 닉네임은 공용 이름표(../_ui/nameTags.ts, SPEC M5-107). 피격 반짝임은 이름표에 걸지 않는다
import type {
  GameScene,
  GameSceneContext,
  LaneFrame,
  LaneSnapshot,
  StandardInput,
} from "@hocade/shared";
import {
  createRng,
  DEFAULT_SNAPSHOT_RATE,
  DEFAULT_TICK_RATE,
  lerpFactor,
  PLAYER_COLORS,
  SCENE_UI,
} from "@hocade/shared";
import Phaser from "phaser";
import { createNameTags, type NameTags } from "../_ui/nameTags";
import { FIGURE_H, FIGURE_ORIGIN, frameName, PX_PER_UNIT, type StairsPose } from "./art";
import atlasJson from "./assets/atlas.json";
import { manifest } from "./manifest";
import { obstacleBox, obstacleDrawStep, type PatienceStairsBody, rules } from "./rules";

const ATLAS = "patience-stairs";
const atlasUrl = new URL("./assets/atlas.svg", import.meta.url).href;

/** 숲 배경 (hocade 색, 참고한 게임 그림과 닮지 않게 — 단순한 둥근 나무 실루엣, SPEC M5-9) */
const COLORS = {
  sky: SCENE_UI.bg.light,
  farTree: 0xcfd8bd,
  nearTree: 0xb4c49c,
  trunk: 0x9a8a6c,
  wall: 0x8e9a76,
  platform: 0x9a7b55,
  platformTop: 0x7fb069,
  platformEdge: 0x5f4a33,
  goal: SCENE_UI.accent,
  floor: 0x7fb069,
  bar: 0x3f4860,
  me: 0x1f2433,
  /** 장애물 (M5-39): 발판·나무와 섞이지 않게 붉은 돌 느낌 */
  obstacle: 0x9c4a3c,
  obstacleEdge: 0x6d3127,
};

/** 무대 폭 + 양옆 여백이 화면 폭에 들어가게 (세로 720px이면 1칸 ≈ 84px, 위아래 약 15칸) */
const VIEW_UNITS_X = 8.6;
/** 내 발을 화면 위에서 이 비율 높이에 둔다 (위쪽을 더 많이 보이게) */
const ME_AT = 0.62;
/** 바닥 윗면을 화면 위에서 이 비율보다 위로 올리지 않는다 (터치 기기는 TOUCH_SAFE_PX만큼 더 올린다) */
const FLOOR_AT = 0.9;
/**
 * 터치 조작부가 덮는 **화면 아래** 높이 (CSS px). 조이스틱 쪽이 더 크다: TouchControls의 p-6(24) + h-32(128).
 * 캔버스가 이 띠까지 내려오면 그만큼 바닥을 올린다 — 안 그러면 시작 지점과 아래 발판이 조이스틱 뒤에 들어간다
 * (M5-36 사용자 지적). 캔버스가 띠 위에서 끝나는 화면(데모 페이지·넓은 창)에서는 올리지 않는다
 */
const TOUCH_SAFE_PX = 160;
/** 조작부와 겹치는 양을 다시 재는 간격 (ms). 프레임마다 재면 레이아웃을 자꾸 계산하게 된다 */
const MEASURE_MS = 250;
/** 카메라가 내 높이를 따라가는 빠르기 (초당, 클수록 바짝 따라간다) */
const CAMERA_FOLLOW = 8;
/** 걷기 그림 전환 간격 (ms) */
const WALK_MS = 140;
/** 피격 뒤 반짝임·기둥 예고 깜빡임 주기 (ms) */
const BLINK_MS = 90;
/** 기둥이 솟기 이만큼 전부터 자리 표시가 깜빡인다 (ms) */
const WARN_MS = 500;
/** 발판 두께 (칸) */
const PLATFORM_THICK = 0.28;
/** 높이 막대: 화면 오른쪽 여백(px), 위아래 여백(px), 두께(px) */
const BAR_RIGHT = 22;
const BAR_PAD = 90;
const BAR_W = 6;

interface View {
  sprite: Phaser.GameObjects.Image;
  /** 받은 이전·지금 몸과 받은 시각 (두 스냅샷 사이를 보간한다) */
  prev: PatienceStairsBody;
  curr: PatienceStairsBody;
  at: number;
  key: string;
}

export const scene: GameScene = {
  create: (ctx: GameSceneContext) =>
    class PatienceStairsScene extends Phaser.Scene {
      private world = rules.world(createRng(ctx.seed), rules.config(ctx.difficulty));
      private views = new Map<string, View>();
      private done = new Set<string>();
      private bg!: Phaser.GameObjects.Graphics;
      private stage!: Phaser.GameObjects.Graphics;
      private hud!: Phaser.GameObjects.Graphics;
      /** 캐릭터 밑 닉네임 (SPEC M5-107) */
      private names!: NameTags;
      private ppu = 1;
      private camY = 0;
      /** 조작부와 겹쳐 가려지는 캔버스 아래 높이 (캔버스 px). 가려지지 않으면 0 */
      private safe = 0;
      private measuredAt = -Infinity;
      private lastSent = "";
      /** 내 몸이 꼭대기에 내려선 것으로 처음 본 화면 시각. 그 뒤로는 장애물만 화면 시계로 이어 간다 (M5-78) */
      private finishedAt: number | null = null;
      private unsubscribe?: () => void;

      constructor() {
        super(manifest.id);
      }

      preload() {
        // 아틀라스 JSON은 번들에 들어 있으므로 객체로 넘긴다
        this.load.atlas(ATLAS, atlasUrl, atlasJson);
      }

      create() {
        this.cameras.main.setBackgroundColor(COLORS.sky);
        this.bg = this.add.graphics().setDepth(-3);
        this.stage = this.add.graphics().setDepth(-1);
        this.hud = this.add.graphics().setDepth(10);
        this.names = createNameTags(this, ctx.players, ctx.me);
        // 로컬 루프는 past가 없다 → snapshot이 곧 확인된 상태다
        this.unsubscribe = ctx.net.onSnapshot((snap, _confirmed, past) => {
          const now = snap as LaneSnapshot;
          const old = (past as LaneSnapshot | undefined) ?? now;
          for (const [id, raw] of Object.entries(now.bodies)) {
            const from = id === ctx.me ? raw : old.bodies[id];
            if (from !== undefined) this.receive(id, from);
          }
          // 상대의 결승 표시는 그리는 시점(past·frame)에 맞춘다: 스냅샷이 오는 즉시 켜면 아직 오르는 중인 상대가 환호한다
          if (now.done?.[ctx.me] !== undefined) this.done.add(ctx.me);
          for (const id of Object.keys(old.done ?? {})) this.done.add(id);
        });
        this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.unsubscribe?.());
        this.events.once(Phaser.Scenes.Events.DESTROY, () => this.unsubscribe?.());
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
          if (id === ctx.me) this.camY = body.y;
          return;
        }
        v.prev = v.curr;
        v.curr = body;
        v.at = this.time.now;
        v.key = key;
      }

      override update(_time: number, delta: number) {
        this.sendInput(ctx.input.read());
        // 입력을 넘긴 뒤 걸음을 진행한다 (이번 프레임에 누른 키가 이번 걸음에 들어간다)
        const framed = this.framed(ctx.net.frame?.() as LaneFrame | undefined);
        const { width, height } = this.scale;
        this.ppu = width / VIEW_UNITS_X;
        const tickMs = 1000 / (manifest.tickRate ?? DEFAULT_TICK_RATE);
        const snapMs = 1000 / (manifest.snapshotRate ?? DEFAULT_SNAPSHOT_RATE);

        const drawn = new Map<string, { x: number; y: number; t: number; landing: boolean }>();
        for (const [id, v] of this.views) {
          // frame이 있으면 그 비율(걸음 시계 기준)로, 없으면 받은 시각부터 스냅샷 간격에 걸쳐 보간한다
          const f = framed.get(id);
          if (f) v.curr = f.curr;
          const prev = f?.prev ?? v.prev;
          const curr = f?.curr ?? v.curr;
          const k = f ? f.k : lerpFactor(v.at, this.time.now, snapMs);
          // 착지한 걸음도 이어서 그린다: 착지는 내려오는 중에만 일어나 직전 위치가 늘 발판보다 위라 발판 속으로 파고들지 않는다.
          // 건너뛰면 한 걸음 위에서 발판으로 한 프레임에 달라붙는다 (M5-34 사용자 지적)
          const lerp = (a: number, b: number) => a + (b - a) * k;
          // 그림이 발판에 닿기 전(보간 중)에는 아직 점프 포즈
          const landing = k < 1 && prev.on === null && curr.on !== null;
          drawn.set(id, {
            x: lerp(prev.x, curr.x),
            y: lerp(prev.y, curr.y),
            t: lerp(prev.t, curr.t),
            landing,
          });
        }

        // 카메라: 내 높이를 부드럽게 따라간다 (내 몸은 고쳐지지 않으므로 흔들리지 않는다)
        const mine = drawn.get(ctx.me);
        if (mine) {
          const follow = Math.min(1, (delta / 1000) * CAMERA_FOLLOW);
          this.camY += (mine.y - this.camY) * follow;
        }
        const toX = (x: number) => width / 2 + x * this.ppu;
        this.measureSafe(height);
        // 바닥 근처에서는 카메라를 내리지 않는다: 바닥이 화면 아래 FLOOR_AT 밑으로만 보이게 (빈 땅이 화면을 덮지 않게)
        const camY = Math.max(this.camY, (height * (FLOOR_AT - ME_AT) - this.safe) / this.ppu);
        const toY = (y: number) => height * ME_AT - (y - camY) * this.ppu;

        this.drawBackground(width, height);
        // 장애물은 **내 걸음 수**로 움직인다 (rules와 같은 값). 걸음 사이는 보간해 부드럽게 그린다.
        // 꼭대기에 내려서면 걸음이 멈추므로 그 뒤로는 흐른 화면 시간만큼 이어 간다 (M5-78). 내려섰는지는 서버 done을
        // 기다리지 않고 내 예측 몸으로 본다: done은 왕복만큼 늦게 와서 그동안 장애물이 멈췄다 움직인다
        const myView = this.views.get(ctx.me);
        if (myView && rules.finished(this.world, myView.curr)) this.finishedAt ??= this.time.now;
        else this.finishedAt = null;
        const finishedFor = this.finishedAt === null ? null : this.time.now - this.finishedAt;
        const obstacleT = mine ? obstacleDrawStep(mine.t, finishedFor, tickMs) : null;
        this.drawStage(width, height, toX, toY, obstacleT, tickMs);

        const scale = this.ppu / PX_PER_UNIT;
        for (const [id, v] of this.views) {
          const p = drawn.get(id)!;
          const pose = p.landing ? "jump" : this.pose(id, v.curr);
          v.sprite
            .setFrame(frameName(v.curr.index % PLAYER_COLORS.length, pose))
            .setFlipX(v.curr.facing < 0)
            .setScale(scale)
            .setPosition(toX(p.x), toY(p.y))
            // 피격 뒤 무적 동안 반짝인다 (M5-39)
            .setAlpha(v.curr.hit > 0 && Math.floor(this.time.now / BLINK_MS) % 2 === 0 ? 0.3 : 1);
          this.names.place(id, toX(p.x), toY(p.y), v.sprite.depth, FIGURE_H * scale);
        }
        this.names.endFrame();
        this.drawHud(width, height, toX, toY, drawn);
      }

      /**
       * net.frame()이 돌려준 그릴 상태를 사람마다 (직전 몸, 지금 몸, 비율)로 푼다. 나는 내 걸음 사이, 상대는 그 사람의 기록 사이
       */
      private framed(
        f: LaneFrame | undefined,
      ): Map<string, { prev: PatienceStairsBody; curr: PatienceStairsBody; k: number }> {
        const out = new Map<
          string,
          { prev: PatienceStairsBody; curr: PatienceStairsBody; k: number }
        >();
        if (f?.me) {
          const curr = rules.decode(f.me.curr);
          out.set(ctx.me, { prev: rules.decode(f.me.prev), curr, k: f.me.alpha });
        }
        for (const [id, o] of Object.entries(f?.others ?? {})) {
          if (id === ctx.me) continue;
          out.set(id, { prev: rules.decode(o.prev), curr: rules.decode(o.curr), k: o.alpha });
          if (o.done) this.done.add(id);
        }
        return out;
      }

      private pose(id: string, b: PatienceStairsBody): StairsPose {
        if (this.done.has(id)) return "cheer";
        if (b.on === null) return "jump";
        if (b.moving) return Math.floor(this.time.now / WALK_MS) % 2 === 0 ? "walk" : "idle";
        return "idle";
      }

      /** 숲: 멀고 가까운 나무 두 겹. 카메라보다 느리게 움직여 깊이가 느껴지게 */
      private drawBackground(width: number, height: number) {
        const g = this.bg.clear();
        const layer = (color: number, speed: number, spacing: number, r: number, seed: number) => {
          const shift = (this.camY * this.ppu * speed) % spacing;
          for (let row = -1; row * spacing < height + spacing; row++) {
            const y = row * spacing + shift;
            for (let i = 0; i < 4; i++) {
              // 줄마다 조금씩 어긋나게 (고정된 의사 난수: 화면이 깜빡이지 않게)
              const jitter =
                ((Math.abs(row - Math.floor(this.camY * speed)) * 7 + i * 13 + seed) % 10) / 10;
              const x = ((i + 0.5 + (jitter - 0.5) * 0.6) / 4) * width;
              g.fillStyle(COLORS.trunk, 0.35).fillRect(x - r * 0.12, y, r * 0.24, r * 1.1);
              g.fillStyle(color, 1).fillCircle(x, y, r);
            }
          }
        };
        layer(COLORS.farTree, 0.25, height / 3, width * 0.09, 3);
        layer(COLORS.nearTree, 0.5, height / 2.4, width * 0.07, 7);
      }

      private drawStage(
        width: number,
        height: number,
        toX: (x: number) => number,
        toY: (y: number) => number,
        /** 장애물을 그릴 걸음 수 (아직 스냅샷이 없으면 null) */
        myT: number | null,
        tickMs: number,
      ) {
        const g = this.stage.clear();
        const half = this.world.width / 2;
        // 양옆 벽
        g.fillStyle(COLORS.wall, 1);
        g.fillRect(0, 0, toX(-half), height);
        g.fillRect(toX(half), 0, width - toX(half), height);
        // 바닥
        const floorY = toY(0);
        if (floorY < height)
          g.fillStyle(COLORS.floor, 1).fillRect(0, floorY, width, height - floorY);
        // 발판 (화면에 보이는 것만)
        const top = this.world.platforms.length - 1;
        this.world.platforms.forEach((p, k) => {
          const y = toY(p.y);
          if (y < -this.ppu || y > height + this.ppu) return;
          const x0 = toX(p.x - p.w / 2);
          const w = p.w * this.ppu;
          const thick = PLATFORM_THICK * this.ppu;
          const r = Math.min(thick / 2, 8);
          g.fillStyle(COLORS.platformEdge, 1).fillRoundedRect(x0, y, w, thick + 3, r);
          g.fillStyle(k === top ? COLORS.goal : COLORS.platform, 1).fillRoundedRect(
            x0,
            y,
            w,
            thick,
            r,
          );
          g.fillStyle(k === top ? COLORS.goal : COLORS.platformTop, 1).fillRect(
            x0 + r,
            y,
            w - 2 * r,
            4,
          );
          if (k === top) {
            // 꼭대기 깃발
            const fx = toX(p.x);
            g.fillStyle(COLORS.platformEdge, 1).fillRect(
              fx - 2,
              y - this.ppu * 1.4,
              4,
              this.ppu * 1.4,
            );
            g.fillStyle(COLORS.goal, 1).fillTriangle(
              fx + 2,
              y - this.ppu * 1.4,
              fx + 2 + this.ppu * 0.7,
              y - this.ppu * 1.15,
              fx + 2,
              y - this.ppu * 0.9,
            );
          }
        });

        // 장애물 (M5-39): 내 걸음 수로 자리를 잡는다. roller는 둥근 돌, riser는 발판 끝에서 솟는 기둥
        if (myT !== null) {
          for (const o of this.world.obstacles) {
            const box = obstacleBox(o, myT, tickMs);
            const x0 = toX(box.x - box.w);
            const w = 2 * box.w * this.ppu;
            // 솟을 자리는 발판에 **파인 구멍**으로 늘 보여 준다 (발판 위로 튀어나오면 장애물 잔해처럼 보인다).
            // 곧 솟으면(WARN_MS 안) 밝아진다 — 단번에 솟으므로 예고가 필요하다 (M5-41)
            if (o.kind === "riser") {
              const mark = toY(o.y);
              if (mark > -this.ppu && mark < height + this.ppu) {
                const soon =
                  box.y1 <= box.y0 && obstacleBox(o, myT + WARN_MS / tickMs, tickMs).y1 > box.y0;
                const blink = soon && Math.floor(this.time.now / BLINK_MS) % 2 === 0;
                g.fillStyle(blink ? COLORS.obstacle : COLORS.obstacleEdge, blink ? 1 : 0.7);
                g.fillRect(x0, mark + 1, w, PLATFORM_THICK * this.ppu - 1);
              }
            }
            if (box.y1 <= box.y0) continue; // 다 내려가 없는 상태
            const y1 = toY(box.y1);
            const y0 = toY(box.y0);
            if (y1 > height + this.ppu || y0 < -this.ppu) continue;
            const h = y0 - y1;
            // 돌은 둥글게, 기둥은 각지게 (모양으로 구분된다)
            const r = o.kind === "roller" ? Math.min(w, h) / 2 : Math.min(w, h) / 5;
            g.fillStyle(COLORS.obstacleEdge, 1).fillRoundedRect(x0, y1, w, h + 3, r);
            g.fillStyle(COLORS.obstacle, 1).fillRoundedRect(x0, y1, w, h, r);
          }
        }
      }

      /** 오른쪽 높이 막대(모두의 위치)와 내 캐릭터 표시 */
      /**
       * 조작부(화면 아래 TOUCH_SAFE_PX)가 캔버스를 얼마나 덮는지 재서 캔버스 px로 바꾼다.
       * 내 캐릭터 자리(ME_AT)보다 위로는 올리지 않는다
       */
      private measureSafe(height: number) {
        if (!ctx.hud?.touch) return ((this.safe = 0), undefined);
        if (this.time.now - this.measuredAt < MEASURE_MS) return;
        this.measuredAt = this.time.now;
        const rect = this.scale.canvas.getBoundingClientRect();
        if (rect.height <= 0) return;
        // 보이는 화면 높이 (scene은 window를 쓰지 않는다 — 서버 타입 검사에도 걸린다)
        const view = this.scale.canvas.ownerDocument.documentElement.clientHeight;
        const hidden = Math.max(0, rect.bottom - (view - TOUCH_SAFE_PX));
        this.safe = Math.min(FLOOR_AT - ME_AT, hidden / rect.height) * height;
      }

      private drawHud(
        width: number,
        height: number,
        toX: (x: number) => number,
        toY: (y: number) => number,
        drawn: Map<string, { x: number; y: number }>,
      ) {
        const g = this.hud.clear();
        const goal = this.world.platforms.at(-1)!.y;
        const x = width - BAR_RIGHT;
        // 막대 아래끝도 조작부 위로 올린다 (A 버튼이 오른쪽 아래를 덮는다)
        const y0 = height - BAR_PAD - this.safe;
        const y1 = BAR_PAD;
        g.fillStyle(COLORS.bar, 0.35).fillRoundedRect(x - BAR_W / 2, y1, BAR_W, y0 - y1, BAR_W / 2);
        g.fillStyle(COLORS.goal, 1).fillCircle(x, y1, BAR_W);
        const at = (h: number) => y0 - (Math.max(0, Math.min(goal, h)) / goal) * (y0 - y1);
        for (const [id, p] of drawn) {
          if (id === ctx.me) continue;
          const v = this.views.get(id)!;
          g.fillStyle(colorOf(v.curr.index), 1).fillCircle(x, at(p.y), 6);
        }
        const mine = drawn.get(ctx.me);
        if (!mine) return;
        const v = this.views.get(ctx.me)!;
        g.lineStyle(3, COLORS.me, 1).fillStyle(colorOf(v.curr.index), 1);
        g.fillCircle(x, at(mine.y), 9).strokeCircle(x, at(mine.y), 9);
        // 내 캐릭터 머리 위 작은 삼각형 (겹쳐도 나를 찾을 수 있게)
        const hx = toX(mine.x);
        const hy = toY(mine.y) - this.ppu * 1.35;
        const s = this.ppu * 0.16;
        g.fillStyle(COLORS.me, 1).fillTriangle(hx - s, hy - s, hx + s, hy - s, hx, hy + s * 0.6);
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

const colorOf = (index: number) =>
  Phaser.Display.Color.HexStringToColor(PLAYER_COLORS[index % PLAYER_COLORS.length]!.fill).color;

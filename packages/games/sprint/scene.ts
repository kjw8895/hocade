// 달리기 씬 (docs/GAMES.md "달리기 › 화면", SPEC M5-108 시안 A안·M5-109). 스냅샷(LaneSnapshot)을 그리기만 한다:
// 판정은 rules.ts가 한다. 남은 시간·게임 설명·라운드 결과는 React가 그린다. 프레임마다 바뀌는 값은 React state에 넣지 않는다.
//
// 나는 예측(서버와 어긋나지 않는다, ADR-31), 상대는 그 사람의 걸음 번호 축에서 조금 과거(ADR-46)로 그린다.
// 매 프레임 ctx.net.frame()을 불러 걸음을 진행하고, 돌려받은 LaneFrame의 비율(걸음 시계 기준)로 걸음 사이를 보간한다
// (ADR-35). frame이 없는 동안(카운트다운 미리보기)은 onSnapshot으로 받은 상태를 그린다. 구조는 인내의 계단 씬과 같다.
//
// 가로 달리기: 레일은 위아래로 쌓이고 오른쪽으로 달린다. 카메라는 내 캐릭터를 따라 좌우로 움직인다 (내 캐릭터는 화면
// 왼쪽에서 ME_AT 자리). 무대는 스냅샷에 없다: 라운드 시드로 서버와 같은 world를 만든다. 레일 수는 받은 몸 수다.
// 도착하면 서버 걸음이 멈추므로, 결승선을 지나 미끄러지며 멈추는 모습은 화면에서만 이어 그린다 (coast)
import type {
  GameScene,
  GameSceneContext,
  LaneFrame,
  LaneSnapshot,
  StandardInput,
} from "@hocade/shared";
import { createRng, DEFAULT_SNAPSHOT_RATE, lerpFactor, PLAYER_COLORS } from "@hocade/shared";
import Phaser from "phaser";
import { createNameTags, type NameTags } from "../_ui/nameTags";
import { FIGURE_H, FIGURE_ORIGIN, frameName, type SprintPose } from "./art";
import atlasJson from "./assets/atlas.json";
import { manifest } from "./manifest";
import { rules, type SprintBody } from "./rules";

const ATLAS = "sprint";
const atlasUrl = new URL("./assets/atlas.svg", import.meta.url).href;

/** 육상 트랙 (시안 A안: 붉은 우레탄 레일 + 흰 레일선, 바깥은 잔디와 울타리) */
const COLORS = {
  grass: 0x7fb069,
  grassDark: 0x6a9a57,
  fence: 0xe9e4d6,
  lane: 0xc9573f,
  laneAlt: 0xc25039,
  /** 내 레일은 조금 밝게 */
  laneMe: 0xd9694f,
  line: 0xffffff,
  dust: 0xf0c8b4,
  ink: 0x1f2433,
  banner: 0x1f2433,
  bar: 0x1f2433,
};
const FONT = "sans-serif";

/** 화면 폭에 보이는 칸 수 (세로 720px이면 1칸 80px) */
const VIEW_UNITS_X = 9;
/** 내 캐릭터를 화면 왼쪽에서 이 비율 자리에 둔다 (앞쪽을 더 많이 보이게) */
const ME_AT = 0.3;
/** 카메라가 내 위치를 따라가는 빠르기 (초당, 클수록 바짝 따라간다) */
const CAMERA_FOLLOW = 8;
/** 진행 막대 높이(px)와 양옆 여백 */
const BAR_Y = 56;
const BAR_PAD = 54;
/** 트랙이 들어갈 자리: 위(진행 막대·울타리 아래)와 아래 여백 (px) */
const PLAY_TOP = 150;
const PLAY_BOTTOM_PAD = 40;
/** 레일 높이 상한 (px). 사람이 적어도 레일이 너무 두꺼워지지 않게 */
const LANE_MAX_H = 150;
/** 캐릭터 키 상한 (칸). 시안 A안 크기 (인내의 계단 1.23칸보다 크게: 달리는 모습이 잘 보이게) */
const FIG_MAX_UNITS = 1.55;
/** 발을 레일 위에서 이 비율 높이에 둔다 (이름표가 레일 안에 들어가게) */
const FEET_IN_LANE = 0.66;
/**
 * 터치 조작부가 덮는 **화면 아래** 높이 (CSS px). 가운데 큰 버튼(manifest touchButton "center")이라
 * TouchControls의 p-6(24) + h-36(144) + 여유 8. 캔버스가 이 띠까지 내려오면 그만큼 트랙을 올린다 (인내의 계단 M5-36과
 * 같은 이유). 캔버스가 띠 위에서 끝나는 화면에서는 올리지 않는다
 */
const TOUCH_SAFE_PX = 176;
/** 조작부와 겹치는 양을 다시 재는 간격 (ms) */
const MEASURE_MS = 250;
/** 도착 뒤 화면에서만 미끄러지는 감속 (초당). 서버 걸음은 도착하면 멈춘다 */
const COAST_DECAY = 2.4;
/** 이 속도(칸/초)보다 느려지면 만세 */
const CHEER_BELOW = 1.5;
/** 달리는 그림 전환 간격 (ms): 빠를수록 짧게 */
const STRIDE_MS = { slow: 300, fast: 80, perSpeed: 28 };
/** 먼지: 생기는 속도 기준(칸/초)과 수명(ms) */
const DUST = { above: 2.5, lifeMs: 350, max: 120 };

interface View {
  sprite: Phaser.GameObjects.Image;
  /** 받은 이전·지금 몸과 받은 시각 (두 스냅샷 사이를 보간한다) */
  prev: SprintBody;
  curr: SprintBody;
  at: number;
  key: string;
  /** 도착한 것으로 처음 본 화면 시각과 그때의 거리·속도 (그 뒤로는 화면에서만 미끄러진다) */
  done: { at: number; x: number; v: number } | null;
}

interface Dust {
  id: string;
  /** 생긴 자리 (칸) */
  x: number;
  off: number;
  r: number;
  age: number;
}

export const scene: GameScene = {
  create: (ctx: GameSceneContext) =>
    class SprintScene extends Phaser.Scene {
      private world = rules.world(createRng(ctx.seed), rules.config(ctx.difficulty));
      private views = new Map<string, View>();
      private bg!: Phaser.GameObjects.Graphics;
      private stage!: Phaser.GameObjects.Graphics;
      private dustG!: Phaser.GameObjects.Graphics;
      private hud!: Phaser.GameObjects.Graphics;
      private marks: Phaser.GameObjects.Text[] = [];
      private laneNums: Phaser.GameObjects.Text[] = [];
      private finishText!: Phaser.GameObjects.Text;
      /** 캐릭터 밑 닉네임 (SPEC M5-107) */
      private names!: NameTags;
      private ppu = 1;
      private camX = 0;
      private camReady = false;
      /** 조작부와 겹쳐 가려지는 캔버스 아래 높이 (캔버스 px). 가려지지 않으면 0 */
      private safe = 0;
      private measuredAt = -Infinity;
      private lastSent = -1;
      /** 지금까지 누른 횟수 (action1을 새로 누를 때마다 1). 이 값을 입력으로 보낸다 (rules.ts 연타) */
      private taps = 0;
      /**
       * 걸음이 진행되는 중인가 (net.frame()이 값을 돌려준 뒤). 카운트다운 준비 화면에서는 frame이 없고 입력은 버려지므로
       * 그동안 누른 것은 세지 않는다 — 세면 출발하자마자 한꺼번에 들어가 부정 출발이 된다
       */
      private live = false;
      private dust: Dust[] = [];
      /** 먼지 모양만 흔드는 난수 (그리기 전용, 판정과 무관) */
      private seed = 1;
      private unsubscribe?: () => void;

      constructor() {
        super(manifest.id);
      }

      preload() {
        // 아틀라스 JSON은 번들에 들어 있으므로 객체로 넘긴다
        this.load.atlas(ATLAS, atlasUrl, atlasJson);
      }

      create() {
        this.cameras.main.setBackgroundColor(COLORS.grass);
        this.bg = this.add.graphics().setDepth(-3);
        this.stage = this.add.graphics().setDepth(-1);
        this.dustG = this.add.graphics().setDepth(0.5);
        this.hud = this.add.graphics().setDepth(10);
        const text = (size: number, color: string) =>
          this.add
            .text(0, 0, "", { fontFamily: FONT, fontStyle: "bold", fontSize: `${size}px`, color })
            .setOrigin(0.5, 1)
            .setStroke("#1f2433", Math.round(size * 0.18))
            .setDepth(-0.5);
        for (let m = 10; m < this.world.length; m += 10)
          this.marks.push(text(30, "#ffffff").setText(`${m}m`));
        for (let i = 0; i < manifest.players.max; i++) {
          this.laneNums.push(
            text(28, "#ffffff").setOrigin(0.5, 0.5).setAlpha(0.85).setStroke("#1f2433", 0),
          );
        }
        this.finishText = text(30, "#ffc93c")
          .setOrigin(0.5, 0.5)
          .setStroke("#1f2433", 0)
          .setText(ctx.t("finish"));
        this.names = createNameTags(this, ctx.players, ctx.me);
        // 로컬 루프는 past가 없다 → snapshot이 곧 확인된 상태다
        this.unsubscribe = ctx.net.onSnapshot((snap, _confirmed, past) => {
          const now = snap as LaneSnapshot;
          const old = (past as LaneSnapshot | undefined) ?? now;
          for (const [id, raw] of Object.entries(now.bodies)) {
            const from = id === ctx.me ? raw : old.bodies[id];
            if (from !== undefined) this.receive(id, from);
          }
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
            .setOrigin(FIGURE_ORIGIN.x, FIGURE_ORIGIN.y);
          this.views.set(id, {
            sprite,
            prev: body,
            curr: body,
            at: this.time.now,
            key,
            done: null,
          });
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
        const raw = ctx.net.frame?.() as LaneFrame | undefined;
        if (raw !== undefined && !this.live) {
          // 진짜 연결로 바뀌었다: 지금 횟수(0)를 한 번 알려 기준을 맞춘다
          this.live = true;
          this.lastSent = this.taps;
          ctx.net.send({ taps: this.taps });
        }
        const framed = this.framed(raw);
        const { width, height } = this.scale;
        this.ppu = width / VIEW_UNITS_X;
        const snapMs = 1000 / (manifest.snapshotRate ?? DEFAULT_SNAPSHOT_RATE);

        // 사람마다 그릴 거리·속도 (도착 뒤에는 화면에서만 미끄러진다)
        const drawn = new Map<string, { x: number; v: number; coast: number | null }>();
        for (const [id, v] of this.views) {
          const f = framed.get(id);
          if (f) v.curr = f.curr;
          const prev = f?.prev ?? v.prev;
          const curr = f?.curr ?? v.curr;
          const k = f ? f.k : lerpFactor(v.at, this.time.now, snapMs);
          if (rules.finished(this.world, curr))
            v.done ??= { at: this.time.now, x: curr.x, v: curr.v };
          else v.done = null;
          if (v.done) {
            const s = (this.time.now - v.done.at) / 1000;
            const left = Math.exp(-COAST_DECAY * s);
            drawn.set(id, {
              x: v.done.x + (v.done.v / COAST_DECAY) * (1 - left),
              v: v.done.v * left,
              coast: v.done.v * left,
            });
          } else {
            drawn.set(id, { x: prev.x + (curr.x - prev.x) * k, v: curr.v, coast: null });
          }
        }

        // 카메라: 내 거리를 부드럽게 따라간다 (내 몸은 고쳐지지 않으므로 흔들리지 않는다)
        const mine = drawn.get(ctx.me);
        if (mine) {
          if (!this.camReady) {
            this.camX = mine.x;
            this.camReady = true;
          }
          this.camX += (mine.x - this.camX) * Math.min(1, (delta / 1000) * CAMERA_FOLLOW);
        }
        const view0 = this.camX - (width * ME_AT) / this.ppu;
        const toX = (x: number) => (x - view0) * this.ppu;

        this.measureSafe(height);
        const n = Math.max(1, this.laneCount());
        const playBottom = height - PLAY_BOTTOM_PAD - this.safe;
        const laneH = Math.min((playBottom - PLAY_TOP) / n, LANE_MAX_H);
        const top = PLAY_TOP + (playBottom - PLAY_TOP - laneH * n) * 0.55;
        const myLane = this.views.get(ctx.me)?.curr.lane ?? -1;

        this.drawBackground(width, height, view0, top);
        this.drawTrack(width, toX, top, laneH, n, myLane);

        const figH = Math.min(laneH * 1.15, FIG_MAX_UNITS * this.ppu);
        const scale = figH / FIGURE_H;
        this.updateDust(delta, drawn);
        const g = this.dustG.clear();
        for (const [id, v] of this.views) {
          const p = drawn.get(id)!;
          const x = toX(p.x);
          const feet = top + (v.curr.lane + FEET_IN_LANE) * laneH;
          for (const d of this.dust) {
            if (d.id !== id) continue;
            const a = 1 - d.age / DUST.lifeMs;
            g.fillStyle(COLORS.dust, a * 0.6).fillCircle(
              toX(d.x) - d.age * 0.02,
              feet - d.age * 0.03 + d.off * figH,
              d.r * figH * (1 + d.age / 300),
            );
          }
          // 아래 레일이 위 레일 캐릭터 머리를 덮는다 (나는 같은 레일 순서 그대로)
          const depth = 1 + v.curr.lane * 0.01;
          v.sprite
            .setFrame(frameName(v.curr.index % PLAYER_COLORS.length, this.pose(p)))
            .setScale(scale)
            .setPosition(x, feet)
            .setDepth(depth)
            .setVisible(x > -figH && x < width + figH);
          if (v.sprite.visible) this.names.place(id, x, feet, depth, figH);
        }
        this.names.endFrame();
        this.drawHud(width, toX, top, laneH, figH, drawn);
      }

      /**
       * net.frame()이 돌려준 그릴 상태를 사람마다 (직전 몸, 지금 몸, 비율)로 푼다. 나는 내 걸음 사이, 상대는 그 사람의 기록 사이
       */
      private framed(
        f: LaneFrame | undefined,
      ): Map<string, { prev: SprintBody; curr: SprintBody; k: number }> {
        const out = new Map<string, { prev: SprintBody; curr: SprintBody; k: number }>();
        if (f?.me) {
          out.set(ctx.me, {
            prev: rules.decode(f.me.prev),
            curr: rules.decode(f.me.curr),
            k: f.me.alpha,
          });
        }
        for (const [id, o] of Object.entries(f?.others ?? {})) {
          if (id === ctx.me) continue;
          out.set(id, { prev: rules.decode(o.prev), curr: rules.decode(o.curr), k: o.alpha });
        }
        return out;
      }

      /** 레일 수 = 받은 몸 수 (참가자 순서로 0부터 나눠 받았다) */
      private laneCount(): number {
        let n = this.views.size;
        for (const v of this.views.values()) n = Math.max(n, v.curr.lane + 1);
        return n;
      }

      /**
       * 달리면 걷기·서기를 번갈아(빠를수록 짧게), 도착해 느려지면 만세, 멈춰 있으면 서기.
       * 점프 그림은 두 팔을 들어 만세와 헷갈려 달리는 동안 쓰지 않는다
       */
      private pose(p: { v: number; coast: number | null }): SprintPose {
        if (p.coast !== null && p.coast < CHEER_BELOW) return "cheer";
        if (p.v < 0.05) return "idle";
        const ms = Math.max(STRIDE_MS.fast, STRIDE_MS.slow - p.v * STRIDE_MS.perSpeed);
        return Math.floor(this.time.now / ms) % 2 === 0 ? "walk" : "idle";
      }

      /** 먼지: 빠르게 달리는 사람 발 뒤에 생겨 흩어진다 (그리기 전용) */
      private updateDust(
        delta: number,
        drawn: Map<string, { x: number; v: number; coast: number | null }>,
      ) {
        for (const d of this.dust) d.age += delta;
        this.dust = this.dust.filter((d) => d.age < DUST.lifeMs);
        for (const [id, p] of drawn) {
          if (p.coast !== null || p.v < DUST.above || this.dust.length >= DUST.max) continue;
          if (this.rand() > (p.v / 30) * (delta / 16.7)) continue;
          this.dust.push({
            id,
            x: p.x - 0.15,
            off: (this.rand() - 0.5) * 0.1,
            r: 0.05 + this.rand() * 0.05,
            age: 0,
          });
        }
      }

      private rand(): number {
        this.seed = (this.seed * 1103515245 + 12345) % 2147483648;
        return this.seed / 2147483648;
      }

      /** 잔디 줄무늬와 울타리. 카메라보다 느리게 움직여 깊이가 느껴지게 */
      private drawBackground(width: number, height: number, view0: number, top: number) {
        const g = this.bg.clear();
        const stripe = 140;
        const shift = (((-view0 * this.ppu * 0.5) % (stripe * 2)) + stripe * 2) % (stripe * 2);
        g.fillStyle(COLORS.grassDark, 0.45);
        for (let x = shift - stripe * 2; x < width; x += stripe * 2)
          g.fillRect(x, 0, stripe, height);
        // 울타리: 트랙 위 띠에 가로대 둘과 기둥
        const y = top - 26;
        if (y < BAR_Y + 50) return;
        g.fillStyle(COLORS.fence, 1);
        g.fillRect(0, y - 30, width, 6).fillRect(0, y - 14, width, 6);
        const gap = 60;
        const off = (((-view0 * this.ppu * 0.8) % gap) + gap) % gap;
        for (let x = off - gap; x < width + gap; x += gap) g.fillRect(x, y - 40, 8, 36);
      }

      private drawTrack(
        width: number,
        toX: (x: number) => number,
        top: number,
        laneH: number,
        n: number,
        myLane: number,
      ) {
        const g = this.stage.clear();
        const blockH = laneH * n;
        g.fillStyle(COLORS.line, 1).fillRect(0, top - 8, width, blockH + 16);
        for (let i = 0; i < n; i++) {
          g.fillStyle(i === myLane ? COLORS.laneMe : i % 2 ? COLORS.laneAlt : COLORS.lane, 1);
          g.fillRect(0, top + i * laneH + 2, width, laneH - 4);
        }
        // 10m마다 거리 표시
        this.marks.forEach((t, i) => {
          const x = toX((i + 1) * 10);
          const on = x > -60 && x < width + 60;
          t.setVisible(on);
          if (!on) return;
          g.fillStyle(COLORS.line, 0.55).fillRect(x - 2, top, 4, blockH);
          t.setPosition(x, top - 10);
        });
        // 출발선과 레일 번호
        const x0 = toX(0);
        this.laneNums.forEach((t, i) => {
          const on = i < n && x0 > -this.ppu && x0 < width + this.ppu;
          t.setVisible(on);
          if (on) {
            t.setText(String(i + 1))
              .setFontSize(Math.round(Math.min(30, laneH * 0.45)))
              .setPosition(x0 - 0.75 * this.ppu, top + (i + 0.5) * laneH);
          }
        });
        if (x0 > -20 && x0 < width + 20)
          g.fillStyle(COLORS.line, 1).fillRect(x0 - 3, top, 6, blockH);
        // 도착선: 체크무늬 + 기둥 + 간판
        const xf = toX(this.world.length);
        const onFinish = xf > -100 && xf < width + 100;
        this.finishText.setVisible(onFinish);
        if (!onFinish) return;
        const cell = 10;
        for (let j = 0; j * cell < blockH; j++) {
          for (let i = 0; i < 2; i++) {
            g.fillStyle((i + j) % 2 ? COLORS.ink : COLORS.line, 1);
            g.fillRect(
              xf - cell + i * cell,
              top + j * cell,
              cell,
              Math.min(cell, blockH - j * cell),
            );
          }
        }
        g.fillStyle(COLORS.line, 1).fillRect(xf - 6, top - 70, 12, 70);
        g.fillStyle(COLORS.banner, 1).fillRoundedRect(xf - 90, top - 96, 180, 44, 10);
        this.finishText.setPosition(xf, top - 74);
      }

      /**
       * 조작부(화면 아래 TOUCH_SAFE_PX)가 캔버스를 얼마나 덮는지 재서 캔버스 px로 바꾼다 (인내의 계단과 같은 방법)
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
        this.safe = Math.min(height * 0.3, (hidden / rect.height) * height);
      }

      /** 위 진행 막대(모두의 위치), 화면 밖 사람 화살표, 내 캐릭터 머리 위 삼각형 */
      private drawHud(
        width: number,
        toX: (x: number) => number,
        top: number,
        laneH: number,
        figH: number,
        drawn: Map<string, { x: number }>,
      ) {
        const g = this.hud.clear();
        const x0 = BAR_PAD;
        const x1 = width - BAR_PAD;
        g.fillStyle(COLORS.bar, 0.25).fillRoundedRect(x0, BAR_Y - 4, x1 - x0, 8, 4);
        for (let j = 0; j < 4; j++) {
          for (let i = 0; i < 2; i++) {
            g.fillStyle((i + j) % 2 ? COLORS.ink : COLORS.line, 1).fillRect(
              x1 - 6 + i * 6,
              BAR_Y - 12 + j * 6,
              6,
              6,
            );
          }
        }
        const at = (x: number) => x0 + (x1 - x0) * Math.max(0, Math.min(1, x / this.world.length));
        for (const [id, p] of drawn) {
          if (id === ctx.me) continue;
          const v = this.views.get(id)!;
          g.fillStyle(colorOf(v.curr.index), 1).fillCircle(at(p.x), BAR_Y, 9);
          g.lineStyle(2, COLORS.line, 1).strokeCircle(at(p.x), BAR_Y, 9);
          // 화면 밖(앞·뒤)에 있으면 그 레일 가장자리에 화살표
          const sx = toX(p.x);
          const y = top + (v.curr.lane + 0.45) * laneH;
          if (sx > width + figH * 0.3) this.arrow(g, width - 16, y, 1, v.curr.index);
          else if (sx < -figH * 0.3) this.arrow(g, 16, y, -1, v.curr.index);
        }
        const mine = drawn.get(ctx.me);
        const me = this.views.get(ctx.me);
        if (!mine || !me) return;
        g.fillStyle(colorOf(me.curr.index), 1).fillCircle(at(mine.x), BAR_Y, 13);
        g.lineStyle(4, COLORS.ink, 1).strokeCircle(at(mine.x), BAR_Y, 13);
        // 내 캐릭터 머리 위 작은 삼각형 (docs/ART.md: 내 캐릭터만 표시)
        const hx = toX(mine.x);
        const hy = top + (me.curr.lane + FEET_IN_LANE) * laneH - figH * 0.98;
        const s = Math.max(9, figH * 0.1);
        g.fillStyle(COLORS.ink, 1).fillTriangle(hx - s, hy - s, hx + s, hy - s, hx, hy + s * 0.6);
      }

      private arrow(
        g: Phaser.GameObjects.Graphics,
        x: number,
        y: number,
        dir: number,
        index: number,
      ) {
        g.fillStyle(COLORS.line, 1).fillTriangle(
          x + dir * 12,
          y,
          x - dir * 8,
          y - 13,
          x - dir * 8,
          y + 13,
        );
        g.fillStyle(colorOf(index), 1).fillTriangle(
          x + dir * 8,
          y,
          x - dir * 5,
          y - 8,
          x - dir * 5,
          y + 8,
        );
      }

      /**
       * 지난 읽기 이후 action1을 새로 눌렀으면(action1At, 키보드·터치 A 둘 다) 누른 횟수를 1 올려 `{ taps }`로 보낸다.
       * 바뀌었을 때만 넷에 알리고, 넷은 걸음마다 그 값을 실어 묶어 보낸다 (ARCHITECTURE §7.1). 한 프레임 안에 두 번 누르면 한 번이다
       */
      private sendInput(input: StandardInput) {
        if (this.live && input.action1At !== undefined) this.taps += 1;
        if (this.taps === this.lastSent) return;
        this.lastSent = this.taps;
        ctx.net.send({ taps: this.taps });
      }
    },
};

const colorOf = (index: number) =>
  Phaser.Display.Color.HexStringToColor(PLAYER_COLORS[index % PLAYER_COLORS.length]!.fill).color;

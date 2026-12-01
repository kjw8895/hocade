// 편 가르기 씬 (M5-3). 캔버스 안에는 편 본보기·줄·방향 버튼만 그린다.
// 남은 시간·게임 설명·라운드 결과는 React가 그린다 (M3-6, M3-10).
//
// 서버는 문제를 보내 주지 않는다. 같은 시드로 같은 문제를 만드는 쪽이 클라이언트다 (ARCHITECTURE §7):
// createRng(ctx.seed)를 0번부터 차례로 이어 써야 서버 채점과 어긋나지 않는다.
//
// 편이 서는 곳(방향 0 왼쪽·1 오른쪽, 그 방향 안의 자리 slot)은 rules.ts가 정하고,
// **어느 색·포즈의 편이 어느 자리에 서는지**는 화면에만 걸린 문제라 여기서 라운드 시드로 정한다
// (모두에게 같고 라운드 동안 바뀌지 않는다). 어려움은 편 4개가 좌 2·우 2로 무작위 배치된다.
//
// 캐릭터는 편 색 테두리 원 배지에 담겨 있고, 줄 배치·크기는 가위바위보와 같다 (docs/ART.md).
//
// 모션은 **입력을 막지 않는다** (docs/GAMES.md "틀린 뒤에 입력이 막히는 시간은 없다").
// 논리 상태(q·서버 전송)는 누른 즉시 진행하고, 돌던 트윈은 다음 입력이 오면 그 자리에서 끝낸다.
import type { Dir, GameScene, GameSceneContext } from "@hocade/shared";
import { SCENE_UI, createRng } from "@hocade/shared";
import Phaser from "phaser";
import { TEAM_STYLES, teamFrame } from "./art";
import atlasJson from "./assets/atlas.json";
import { manifest } from "./manifest";
import { type LeftRightPuzzle, rules, SIDES } from "./rules";

const ATLAS = "left-right";
const atlasUrl = new URL("./assets/atlas.svg", import.meta.url).href;

/** 세로 기준 디자인 해상도. GameCanvas가 Scale.FIT으로 기기 크기에 맞춘다 */
const W = 720;
const H = 1280;

/** 방향 번호 → 방향키. 0 왼쪽, 1 오른쪽 (rules.ts와 같은 약속). ↑·↓는 쓰지 않는다 */
const SIDE_DIRS = ["left", "right"] as const;
const DIR_LABEL: Record<(typeof SIDE_DIRS)[number], string> = {
  left: "←",
  right: "→",
};

/** 줄: 맨 앞은 아래쪽에 크게, 뒤 배지는 위로 작게 쌓인다 (가위바위보와 같은 값). 배지 이미지 원점은 가운데 */
const QUEUE_SHOWN = 6;
const QUEUE_X = W / 2;
const FRONT_Y = 740;
/** 1번 자리(맨 앞 바로 뒤) 위치와 그 뒤 간격. 뒤 배지끼리 반쯤 겹쳐 쌓인다 */
const BEHIND_Y = 584;
const QUEUE_GAP = 64;
const FRONT_SCALE = 1;
const BEHIND_SCALE = 0.55;
/** 원 배지가 반쯤 겹치므로 불투명하게 둔다 (반투명이면 아래 원이 비쳐 지저분하다) */
const BEHIND_ALPHA = 1;

/**
 * 편 본보기가 서는 곳 (배지 가운데). 맞힌 캐릭터는 이 자리로 날아간다.
 * 방향마다 맨 앞과 같은 높이를 가운데로 두고, 어려움은 그 위아래에 둘이 선다 → 날아가는 배지가 줄을 가리지 않는다
 */
const SAMPLE_X = [96, W - 96];
const SAMPLE_Y = FRONT_Y - 6;
/** 어려움에서 같은 방향 두 본보기의 세로 간격 (배지 144px보다 넓게) */
const SAMPLE_SPACING = 152;
const SAMPLE_SCALE = 0.6;
/** 방향 표시는 방향마다 하나, 맨 아래 본보기 아래에 */
const SAMPLE_LABEL_DY = 100;

/** 맞힘: 그 편 본보기 쪽으로 작아지며 날아가 사라진다 */
const SEND_MS = 220;
/** 틀림: 제자리에서 ✕가 떴다가 캐릭터와 함께 사라진다 */
const CROSS_POP_MS = 90;
const CROSS_HOLD_MS = 90;
const CROSS_FADE_MS = 170;
/** 뒤 캐릭터가 한 칸 당겨오는 시간 */
const SHIFT_MS = 150;

/** 방향 버튼 (터치). number·direction은 터치 UI가 자동 배치되지 않는다 (ARCHITECTURE §11.3) */
const BTN = { w: 184, h: 112, y: H - 190 };
/** 방향 번호 순서: 왼쪽 ←, 오른쪽 → */
const BTN_X = [150, W - 150];

/** 키보드로 눌렀을 때 버튼이 눌린 것처럼 보이는 시간 */
const FLASH_MS = 90;

const COLORS = {
  /** 밝은 바탕 (docs/ART.md "무대 색"). 캐릭터 흰 테두리가 살아나는 중간 밝기 */
  bg: SCENE_UI.bg[manifest.stage],
  /** 버튼은 앱 UI와 같은 어두운 톤이라 밝은 바탕에서 또렷하다 (SPEC Q50) */
  panel: SCENE_UI.button.panel,
  panelDown: SCENE_UI.button.panelDown,
  /** 맨 앞 캐릭터 발밑 강조 */
  spot: 0xc79a2a,
  /** 오답 ✕ (palette red). 밝은 바탕이라 흰색 대신 먹색을 깐다 */
  cross: 0xff5a5f,
  crossRim: 0x1f2433,
};

const TEXT = {
  button: SCENE_UI.text.on,
  buttonDim: "#aeb6c8",
  /** 밝은 바탕 위 글자 (편 본보기의 방향 표시) */
  onLight: "#3a4150",
};

interface DirButton {
  side: number;
  box: Phaser.GameObjects.Graphics;
  text: Phaser.GameObjects.Text;
  x: number;
  flashUntil: number;
  down: boolean;
  drawn: string;
}

export const scene: GameScene = {
  create: (ctx: GameSceneContext) =>
    class LeftRightScene extends Phaser.Scene {
      private rng = createRng(ctx.seed);
      private cfg = rules.config(ctx.difficulty);
      private puzzles: LeftRightPuzzle[] = [];
      /** 지금 보고 있는 문제 번호 = 지금까지 낸 답 수 */
      private q = 0;
      /**
       * 자리(side × perSide + slot) → 아트 스타일 번호. 같은 시드면 모두 같다.
       * 문제 생성용 rng와 섞이면 서버 채점과 어긋나므로 반드시 다른 Rng를 쓴다
       */
      private styles: number[] = [];
      /** queue[i]는 늘 i번 자리로 간다 (프레임만 바꿔 쓴다) */
      private queue: Phaser.GameObjects.Image[] = [];
      /** 줄에서 빠지는 중인 캐릭터 한 명. 다음 입력이 오면 바로 치운다 */
      private leaving!: Phaser.GameObjects.Image;
      private cross!: Phaser.GameObjects.Graphics;
      private buttons: DirButton[] = [];

      constructor() {
        super(manifest.id);
      }

      preload() {
        // 아틀라스 JSON은 번들에 들어 있으므로 객체로 넘긴다
        this.load.atlas(ATLAS, atlasUrl, atlasJson);
      }

      create() {
        this.cameras.main.setBackgroundColor(COLORS.bg);
        this.styles = createRng(ctx.seed ^ 0x9e3779b9)
          .shuffle(TEAM_STYLES.map((_, i) => i))
          .slice(0, SIDES * this.cfg.perSide);

        // 맨 앞 배지 뒤 강조. 배지의 원은 그림자 자리만큼 프레임 가운데보다 조금 위에 있다
        const spot = this.add.graphics().setDepth(-2);
        spot.fillStyle(COLORS.spot, 0.22);
        spot.fillCircle(QUEUE_X, FRONT_Y - 6, 150);

        this.buildSamples();
        this.buildQueue();
        this.buildCross();
        this.buildButtons();
        this.refillQueue(false);
      }

      // ── 문제 ────────────────────────────────────────────

      /** q번 문제. 서버 puzzleAt과 같이 rng를 0번부터 이어 쓰며 필요한 번호까지 늘린다 */
      private puzzleAt(q: number): LeftRightPuzzle {
        while (this.puzzles.length <= q) this.puzzles.push(rules.generate(this.rng, this.cfg));
        return this.puzzles[q]!;
      }

      private frameOf(p: { side: number; slot: number }): string {
        return teamFrame(this.styles[p.side * this.cfg.perSide + p.slot] ?? 0);
      }

      /** 본보기 자리 (배지 가운데) */
      private samplePos(p: { side: number; slot: number }) {
        const offset =
          this.cfg.perSide === 1 ? 0 : (p.slot - (this.cfg.perSide - 1) / 2) * SAMPLE_SPACING;
        return { x: SAMPLE_X[p.side]!, y: SAMPLE_Y + offset };
      }

      // ── 입력 ────────────────────────────────────────────

      /**
       * 한 명 보내기. 서버는 q가 지금까지 낸 답 수와 같을 때만 받으므로 (SPEC Q46)
       * 문제당 한 번만 보내고 맞든 틀리든 바로 다음으로 넘어간다.
       * 정답 여부는 클라이언트도 같은 check로 알 수 있어 서버를 기다리지 않는다 (ARCHITECTURE §7)
       */
      private answer(side: number) {
        const puzzle = this.puzzleAt(this.q);
        const correct = rules.check(puzzle, side);
        ctx.net.send({ q: this.q, a: side });
        this.q += 1;
        this.advance(puzzle, correct);
        ctx.sound?.play(correct ? "correct" : "wrong");
      }

      override update() {
        // 누른 순서 그대로 처리한다. 한 프레임에 두 번 들어와도 두 명이 빠진다
        for (const dir of ctx.input.read().dirs ?? []) {
          const side = this.sideOf(dir);
          if (side === null) continue;
          this.flash(side);
          this.answer(side);
        }
        this.drawButtons();
      }

      /** ↑·↓는 두 난이도 모두 쓰지 않는다 (아무 일도 하지 않는다) */
      private sideOf(dir: Dir): number | null {
        const side = SIDE_DIRS.indexOf(dir as (typeof SIDE_DIRS)[number]);
        return side >= 0 ? side : null;
      }

      private flash(side: number) {
        const button = this.buttons.find((b) => b.side === side);
        if (button) button.flashUntil = this.time.now + FLASH_MS;
      }

      // ── 줄 모션 ─────────────────────────────────────────

      /** i번 자리의 위치·크기·투명도. QUEUE_SHOWN번(줄 뒤 바깥)은 투명해서 들어오며 나타난다 */
      private slot(i: number) {
        return {
          y: i === 0 ? FRONT_Y : BEHIND_Y - (i - 1) * QUEUE_GAP,
          scale: i === 0 ? FRONT_SCALE : BEHIND_SCALE,
          alpha: i === 0 ? 1 : i >= QUEUE_SHOWN ? 0 : BEHIND_ALPHA,
        };
      }

      private place(i: number, at: number) {
        const to = this.slot(at);
        this.queue[i]!.setPosition(QUEUE_X, to.y).setScale(to.scale).setAlpha(to.alpha);
      }

      /** 줄 그림을 지금 q에 맞춘다. animate면 한 칸 뒤에서 시작해 제자리로 당겨온다 */
      private refillQueue(animate: boolean) {
        for (let i = 0; i < QUEUE_SHOWN; i++) {
          this.queue[i]!.setFrame(this.frameOf(this.puzzleAt(this.q + i)));
          if (!animate) {
            this.place(i, i);
            continue;
          }
          this.place(i, i + 1);
          const to = this.slot(i);
          this.tweens.add({
            targets: this.queue[i]!,
            y: to.y,
            scale: to.scale,
            alpha: to.alpha,
            duration: SHIFT_MS,
            ease: "Quad.easeOut",
          });
        }
      }

      /** 돌던 모션을 그 자리에서 끝낸다. 연타해도 입력이 씹히지 않게 하는 지점이다 */
      private settle() {
        this.tweens.killTweensOf([...this.queue, this.leaving, this.cross]);
        for (let i = 0; i < QUEUE_SHOWN; i++) this.place(i, i);
        this.leaving.setVisible(false);
        this.cross.setVisible(false);
      }

      /** 맨 앞이 빠지고 뒤가 한 칸 당겨온다 */
      private advance(puzzle: LeftRightPuzzle, correct: boolean) {
        this.settle();

        const front = this.queue[0]!;
        this.leaving
          .setFrame(front.frame.name)
          .setPosition(QUEUE_X, FRONT_Y)
          .setScale(FRONT_SCALE)
          .setAlpha(1)
          .setVisible(true);

        if (correct) {
          // 그 편 본보기 자리로 작아지며 날아간다 (옆으로 가므로 줄을 가리지 않는다)
          const to = this.samplePos(puzzle);
          this.tweens.add({
            targets: this.leaving,
            x: to.x,
            y: to.y,
            scale: SAMPLE_SCALE,
            duration: SEND_MS,
            ease: "Quad.easeOut",
          });
          this.tweens.add({
            targets: this.leaving,
            alpha: 0,
            delay: SEND_MS * 0.5,
            duration: SEND_MS * 0.5,
          });
        } else {
          // 제자리에서 ✕가 떴다가 캐릭터와 함께 사라진다
          this.cross.setPosition(QUEUE_X, FRONT_Y).setScale(0.55).setAlpha(1).setVisible(true);
          this.tweens.add({
            targets: this.cross,
            scale: 1,
            duration: CROSS_POP_MS,
            ease: "Back.easeOut",
          });
          this.tweens.add({
            targets: [this.cross, this.leaving],
            alpha: 0,
            delay: CROSS_POP_MS + CROSS_HOLD_MS,
            duration: CROSS_FADE_MS,
          });
        }

        this.refillQueue(true);
      }

      // ── 그리기 ──────────────────────────────────────────

      private buildSamples() {
        for (let side = 0; side < SIDES; side++) {
          for (let slot = 0; slot < this.cfg.perSide; slot++) {
            const pos = this.samplePos({ side, slot });
            this.add
              .image(pos.x, pos.y, ATLAS, this.frameOf({ side, slot }))
              .setScale(SAMPLE_SCALE);
          }
          // 방향 표시는 방향마다 하나, 맨 아래 본보기 아래에
          const last = this.samplePos({ side, slot: this.cfg.perSide - 1 });
          this.add
            .text(last.x, last.y + SAMPLE_LABEL_DY, DIR_LABEL[SIDE_DIRS[side]!], {
              fontFamily: "sans-serif",
              fontSize: "56px",
              fontStyle: "bold",
              color: TEXT.onLight,
            })
            .setOrigin(0.5);
        }
      }

      private buildQueue() {
        // 앞 배지가 뒤 배지를 가리도록 깊이를 준다 (맨 앞이 가장 위)
        for (let i = 0; i < QUEUE_SHOWN; i++) {
          this.queue[i] = this.add.image(QUEUE_X, 0, ATLAS, teamFrame(0)).setDepth(QUEUE_SHOWN - i);
        }
        // 빠지는 캐릭터는 줄과 편 본보기 위를 지나간다
        this.leaving = this.add.image(0, 0, ATLAS, teamFrame(0)).setDepth(21).setVisible(false);
      }

      /** 오답 ✕. 가운데를 (0, 0)으로 그려 setScale이 가운데를 기준으로 커지게 한다 */
      private buildCross() {
        const a = 72;
        const g = this.add.graphics().setDepth(22).setVisible(false);
        for (const [width, color] of [
          [40, COLORS.crossRim],
          [26, COLORS.cross],
        ] as const) {
          g.lineStyle(width, color, 1);
          for (const [x1, y1, x2, y2] of [
            [-a, -a, a, a],
            [a, -a, -a, a],
          ]) {
            g.beginPath();
            g.moveTo(x1!, y1!);
            g.lineTo(x2!, y2!);
            g.strokePath();
          }
        }
        this.cross = g;
      }

      private buildButtons() {
        for (let side = 0; side < SIDES; side++) {
          const x = BTN_X[side]!;
          const box = this.add.graphics().setDepth(30);
          const text = this.add
            .text(x, BTN.y + BTN.h / 2, DIR_LABEL[SIDE_DIRS[side]!], {
              fontFamily: "sans-serif",
              fontSize: "64px",
              fontStyle: "bold",
              color: TEXT.button,
            })
            .setOrigin(0.5)
            .setDepth(31);
          const button: DirButton = { side, box, text, x, flashUntil: 0, down: false, drawn: "" };
          this.buttons.push(button);

          const zone = this.add
            .zone(x - BTN.w / 2, BTN.y, BTN.w, BTN.h)
            .setOrigin(0, 0)
            .setDepth(32)
            .setInteractive({ useHandCursor: true });
          zone.on("pointerdown", () => {
            button.down = true;
            this.answer(side);
          });
          zone.on("pointerup", () => (button.down = false));
          zone.on("pointerout", () => (button.down = false));
        }
        this.drawButtons();
      }

      /** 바뀐 버튼만 다시 그린다 */
      private drawButtons() {
        for (const button of this.buttons) {
          const pressed = button.down || this.time.now < button.flashUntil;
          const state = pressed ? "down" : "up";
          if (button.drawn === state) continue;
          button.drawn = state;
          button.box.clear();
          button.box.fillStyle(pressed ? COLORS.panelDown : COLORS.panel, 1);
          button.box.fillRoundedRect(button.x - BTN.w / 2, BTN.y, BTN.w, BTN.h, 20);
          button.text.setColor(pressed ? TEXT.button : TEXT.buttonDim);
        }
      }
    },
};

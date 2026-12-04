// 가위바위보 씬 (M5-10). 캔버스 안에는 손 줄과 손 버튼만 그린다.
// 남은 시간·게임 설명·라운드 결과는 React가 그린다 (M3-6, M3-10).
//
// 서버는 문제를 보내 주지 않는다. 같은 시드로 같은 문제를 만드는 쪽이 클라이언트다 (ARCHITECTURE §7):
// createRng(ctx.seed)를 0번부터 차례로 이어 써야 서버 채점과 어긋나지 않는다.
//
// 모션은 **입력을 막지 않는다** (docs/GAMES.md "틀린 뒤에 입력이 막히는 시간은 없다").
// 논리 상태(q·서버 전송)는 누른 즉시 진행하고, 돌던 트윈은 다음 입력이 오면 그 자리에서 끝낸다.
import type { Dir, GameScene, GameSceneContext } from "@hocade/shared";
import { SCENE_UI, createRng } from "@hocade/shared";
import Phaser from "phaser";
import { handFrame } from "./art";
import atlasJson from "./assets/atlas.json";
import { manifest } from "./manifest";
import { HANDS, type RockPaperScissorsPuzzle, rules } from "./rules";

const ATLAS = "rock-paper-scissors";
const atlasUrl = new URL("./assets/atlas.svg", import.meta.url).href;

/** 세로 기준 디자인 해상도. GameCanvas가 Scale.FIT으로 기기 크기에 맞춘다 */
const W = 720;
const H = 1280;

/** 손 번호(0 가위, 1 바위, 2 보) → 방향. 키 배치는 고정이다 (docs/GAMES.md) */
const HAND_DIRS = ["left", "down", "right"] as const;
const DIR_LABEL: Record<(typeof HAND_DIRS)[number], string> = {
  left: "←",
  down: "↓",
  right: "→",
};

/** 줄: 맨 앞은 아래쪽에 크게, 뒤 손은 위로 작게 쌓인다. 손 배지(art.ts BADGE) 이미지 원점은 가운데 */
const QUEUE_SHOWN = 6;
const QUEUE_X = W / 2;
const FRONT_Y = 740;
/** 1번 자리(맨 앞 바로 뒤) 위치와 그 뒤 간격. 뒤 손끼리 반쯤 겹쳐 쌓인다 */
const BEHIND_Y = 584;
const QUEUE_GAP = 64;
const FRONT_SCALE = 1;
const BEHIND_SCALE = 0.55;
/** 원 배지가 반쯤 겹치므로 불투명하게 둔다 (반투명이면 아래 원이 비쳐 지저분하다) */
const BEHIND_ALPHA = 1;

/**
 * 맞힘: 내 손이 버튼 쪽에서 맨 앞 손 아래로 튀어나오고, 맨 앞 손은 옆으로 밀려나며 돌다 사라진다.
 * 위로 날리면 대기열을 가리므로 옆(내 손이 나온 버튼의 반대쪽)으로 보낸다
 */
const THROW_MS = 160;
const THROW_TO = { y: FRONT_Y + 190, scale: 0.8 };
const SEND_MS = 220;
const SEND_SIDE = 280;
const SEND_DROP = 40;
const SEND_TURN = 40;
const SEND_SCALE = 0.8;
/** 틀림: 제자리에서 ✕가 떴다가 맨 앞 손과 함께 사라진다 */
const CROSS_POP_MS = 90;
const CROSS_HOLD_MS = 90;
const CROSS_FADE_MS = 170;
/** 뒤 손이 한 칸 당겨오는 시간 */
const SHIFT_MS = 150;

/** 손 버튼 (터치). direction은 터치 UI가 자동 배치되지 않는다 (ARCHITECTURE §11.3) */
const BTN = { w: 200, h: 200, y: H - 250 };
/** 버튼 가로 위치는 손 번호 순서: 왼쪽 가위, 가운데 바위, 오른쪽 보 */
const BTN_X = [130, W / 2, W - 130];
const BTN_HAND = { dy: 78, scale: 0.5 };
const BTN_LABEL_DY = 170;

/** 키보드로 눌렀을 때 버튼이 눌린 것처럼 보이는 시간 */
const FLASH_MS = 90;

const COLORS = {
  /** 밝은 바탕 (docs/ART.md "무대 색": 문제 풀이형은 모두 같은 모래색, manifest.stage로 고른다) */
  bg: SCENE_UI.bg[manifest.stage],
  /** 버튼은 앱 UI와 같은 어두운 톤이라 밝은 바탕에서 또렷하다 (SPEC Q50) */
  panel: SCENE_UI.button.panel,
  panelDown: SCENE_UI.button.panelDown,
  /** 맨 앞 손 뒤 강조 */
  spot: 0xc79a2a,
  /** 오답 ✕ (palette red). 밝은 바탕이라 흰색 대신 먹색을 깐다 */
  cross: 0xff5a5f,
  crossRim: 0x1f2433,
};

const TEXT = {
  button: SCENE_UI.text.on,
  buttonDim: "#aeb6c8",
};

interface HandButton {
  hand: number;
  box: Phaser.GameObjects.Graphics;
  text: Phaser.GameObjects.Text;
  x: number;
  flashUntil: number;
  down: boolean;
  drawn: string;
}

export const scene: GameScene = {
  create: (ctx: GameSceneContext) =>
    class RockPaperScissorsScene extends Phaser.Scene {
      private rng = createRng(ctx.seed);
      private cfg = rules.config(ctx.difficulty);
      private puzzles: RockPaperScissorsPuzzle[] = [];
      /** 지금 보고 있는 문제 번호 = 지금까지 낸 답 수 */
      private q = 0;
      /** queue[i]는 늘 i번 자리로 간다 (프레임만 바꿔 쓴다) */
      private queue: Phaser.GameObjects.Image[] = [];
      /** 줄에서 빠지는 중인 손 하나. 다음 입력이 오면 바로 치운다 */
      private leaving!: Phaser.GameObjects.Image;
      /** 맞혔을 때 내가 낸 손 */
      private thrown!: Phaser.GameObjects.Image;
      private cross!: Phaser.GameObjects.Graphics;
      private buttons: HandButton[] = [];

      constructor() {
        super(manifest.id);
      }

      preload() {
        // 아틀라스 JSON은 번들에 들어 있으므로 객체로 넘긴다
        this.load.atlas(ATLAS, atlasUrl, atlasJson);
      }

      create() {
        this.cameras.main.setBackgroundColor(COLORS.bg);

        const spot = this.add.graphics().setDepth(-2);
        spot.fillStyle(COLORS.spot, 0.22);
        // 배지의 원은 그림자 자리만큼 프레임 가운데보다 조금 위에 있다
        spot.fillCircle(QUEUE_X, FRONT_Y - 6, 150);

        this.buildQueue();
        this.buildCross();
        this.buildButtons();
        this.refillQueue(false);
      }

      // ── 문제 ────────────────────────────────────────────

      /** q번 문제. 서버 puzzleAt과 같이 rng를 0번부터 이어 쓰며 필요한 번호까지 늘린다 */
      private puzzleAt(q: number): RockPaperScissorsPuzzle {
        while (this.puzzles.length <= q) this.puzzles.push(rules.generate(this.rng));
        return this.puzzles[q]!;
      }

      private frameOf(hand: number): string {
        return handFrame(hand, this.cfg.colored);
      }

      // ── 입력 ────────────────────────────────────────────

      /**
       * 손 하나 내기. 서버는 q가 지금까지 낸 답 수와 같을 때만 받으므로 (SPEC Q46)
       * 문제당 한 번만 보내고 맞든 틀리든 바로 다음으로 넘어간다.
       * 정답 여부는 클라이언트도 같은 check로 알 수 있어 서버를 기다리지 않는다 (ARCHITECTURE §7)
       */
      private answer(hand: number) {
        const correct = rules.check(this.puzzleAt(this.q), hand);
        ctx.net.send({ q: this.q, a: hand });
        this.q += 1;
        this.advance(hand, correct);
        ctx.sound?.play(correct ? "correct" : "wrong");
      }

      override update() {
        // 누른 순서 그대로 처리한다. 한 프레임에 두 번 들어와도 두 손이 빠진다
        for (const dir of ctx.input.read().dirs ?? []) {
          const hand = this.handOf(dir);
          if (hand === null) continue;
          this.flash(hand);
          this.answer(hand);
        }
        this.drawButtons();
      }

      /** ↑는 쓰지 않는다 (아무 일도 하지 않는다) */
      private handOf(dir: Dir): number | null {
        const hand = HAND_DIRS.indexOf(dir as (typeof HAND_DIRS)[number]);
        return hand >= 0 ? hand : null;
      }

      private flash(hand: number) {
        const button = this.buttons.find((b) => b.hand === hand);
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
          this.queue[i]!.setFrame(this.frameOf(this.puzzleAt(this.q + i).hand));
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
        this.tweens.killTweensOf([...this.queue, this.leaving, this.thrown, this.cross]);
        for (let i = 0; i < QUEUE_SHOWN; i++) this.place(i, i);
        this.leaving.setVisible(false);
        this.thrown.setVisible(false);
        this.cross.setVisible(false);
      }

      /** 맨 앞이 빠지고 뒤가 한 칸 당겨온다 */
      private advance(hand: number, correct: boolean) {
        this.settle();

        const front = this.queue[0]!;
        this.leaving
          .setFrame(front.frame.name)
          .setPosition(QUEUE_X, FRONT_Y)
          .setScale(FRONT_SCALE)
          .setAngle(0)
          .setAlpha(1)
          .setVisible(true);

        if (correct) {
          // 내 손이 버튼 쪽에서 맨 앞 손 아래로 튀어나온다
          this.thrown
            .setFrame(this.frameOf(hand))
            .setPosition(BTN_X[hand]!, BTN.y + BTN_HAND.dy)
            .setScale(BTN_HAND.scale)
            .setAlpha(1)
            .setVisible(true);
          this.tweens.add({
            targets: this.thrown,
            x: QUEUE_X,
            y: THROW_TO.y,
            scale: THROW_TO.scale,
            duration: THROW_MS,
            ease: "Back.easeOut",
          });
          this.tweens.add({
            targets: this.thrown,
            alpha: 0,
            delay: THROW_MS,
            duration: SEND_MS - THROW_MS * 0.5,
          });
          // 진 손은 내 손이 나온 쪽의 반대편으로 밀려나며 돌고 사라진다 (가운데 버튼은 번갈아)
          const from = BTN_X[hand]! - QUEUE_X;
          const side = from < 0 ? 1 : from > 0 ? -1 : this.q % 2 === 0 ? 1 : -1;
          this.tweens.add({
            targets: this.leaving,
            x: QUEUE_X + side * SEND_SIDE,
            y: FRONT_Y + SEND_DROP,
            angle: side * SEND_TURN,
            scale: FRONT_SCALE * SEND_SCALE,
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
          // 제자리에서 ✕가 떴다가 맨 앞 손과 함께 사라진다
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

      private buildQueue() {
        // 앞 손이 뒤 손을 가리도록 깊이를 준다 (맨 앞이 가장 위)
        for (let i = 0; i < QUEUE_SHOWN; i++) {
          this.queue[i] = this.add
            .image(QUEUE_X, 0, ATLAS, this.frameOf(0))
            .setDepth(QUEUE_SHOWN - i);
        }
        // 빠지는 손·내가 낸 손은 줄 위를 지나간다
        this.leaving = this.add.image(0, 0, ATLAS, this.frameOf(0)).setDepth(20).setVisible(false);
        this.thrown = this.add.image(0, 0, ATLAS, this.frameOf(0)).setDepth(21).setVisible(false);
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

      /** 화면 아래 ← 가위, ↓ 바위, → 보 안내가 항상 보이고, 터치에서는 이 안내가 버튼이다 */
      private buildButtons() {
        for (let hand = 0; hand < HANDS; hand++) {
          const x = BTN_X[hand]!;
          const box = this.add.graphics().setDepth(30);
          this.add
            .image(x, BTN.y + BTN_HAND.dy, ATLAS, this.frameOf(hand))
            .setScale(BTN_HAND.scale)
            .setDepth(31);
          const text = this.add
            .text(x, BTN.y + BTN_LABEL_DY, DIR_LABEL[HAND_DIRS[hand]!], {
              fontFamily: "sans-serif",
              fontSize: "44px",
              fontStyle: "bold",
              color: TEXT.button,
            })
            .setOrigin(0.5)
            .setDepth(31);
          const button: HandButton = { hand, box, text, x, flashUntil: 0, down: false, drawn: "" };
          this.buttons.push(button);

          const zone = this.add
            .zone(x - BTN.w / 2, BTN.y, BTN.w, BTN.h)
            .setOrigin(0, 0)
            .setDepth(32)
            .setInteractive({ useHandCursor: true });
          zone.on("pointerdown", () => {
            button.down = true;
            this.answer(hand);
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
          button.box.fillRoundedRect(button.x - BTN.w / 2, BTN.y, BTN.w, BTN.h, 24);
          button.text.setColor(pressed ? TEXT.button : TEXT.buttonDim);
        }
      }
    },
};

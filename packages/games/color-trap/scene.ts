// 글자 말고 색깔 씬 (M5-60, 화면 시안 A안). 캔버스 안에는 색 이름 글자·O/X·색 버튼만 그린다.
// 남은 시간·게임 설명·라운드 결과는 React가 그린다 (M3-6, M3-10).
//
// 서버는 문제를 보내 주지 않는다. 같은 시드로 같은 문제를 만드는 쪽이 클라이언트다 (ARCHITECTURE §7):
// createRng(ctx.seed)를 0번부터 차례로 이어 써야 서버 채점과 어긋나지 않는다.
//
// 같은 문제가 연달아 나올 수 있어 문제마다 글자가 작은 크기에서 톡 커지며 나타난다 (docs/GAMES.md).
// 모션은 입력을 막지 않는다. 논리 상태(q·서버 전송)는 누른 즉시 진행한다. 점수는 보여 주지 않는다 (M10-6).
import type { Dir, GameScene, GameSceneContext } from "@hocade/shared";
import { SCENE_UI, createRng } from "@hocade/shared";
import Phaser from "phaser";
import { manifest } from "./manifest";
import { type ColorTrapPuzzle, rules } from "./rules";

/** 세로 기준 디자인 해상도. GameCanvas가 Scale.FIT으로 기기 크기에 맞춘다 */
const W = 720;
const H = 1280;

/** 색 번호(0 빨강, 1 파랑, 2 노랑) → 화면 색. 노랑은 크림 바탕에서 읽히도록 진하게 (Q96 임시값) */
const INK = [0xe04848, 0x3b6fd8, 0xd9a400] as const;
const INK_TEXT = ["#e04848", "#3b6fd8", "#d9a400"] as const;
/** 색 번호 → 문구 키 */
const WORD_KEY = ["red", "blue", "yellow"] as const;

/** 색 수 → 버튼 순서의 방향키. 보통 ←빨강 →파랑, 어려움 ←빨강 ↓파랑 →노랑 (docs/GAMES.md) */
const DIRS: Record<number, readonly Dir[]> = {
  2: ["left", "right"],
  3: ["left", "down", "right"],
};
const DIR_LABEL: Record<Dir, string> = { left: "←", right: "→", up: "↑", down: "↓" };

/** 색 이름 글자 */
const WORD = { y: 470, size: 150 };
/** 문제가 바뀔 때: 작은 크기에서 톡 커진다 */
const POP_MS = 140;
const POP_FROM = 0.8;
/** O·X */
const MARK = { y: 720, size: 110, holdMs: 260, fadeMs: 120 };
/** 색 버튼 (터치). direction은 터치 UI가 자동 배치되지 않는다 (ARCHITECTURE §11.3) */
const BTN = { h: 170, y: H - 250, gap: 24, side: 40 };
/** 키보드로 눌렀을 때 버튼이 눌린 것처럼 보이는 시간 */
const FLASH_MS = 90;

const COLORS = {
  /** 밝은 바탕 (docs/ART.md "무대 색") */
  bg: SCENE_UI.bg[manifest.stage],
  /** 눌린 버튼 위에 덮는 어둠 */
  press: 0x1f2433,
};

const TEXT = { right: "#2f8a4a", wrong: "#d94a4f", hintDark: "#1f2433", hintLight: "#ffffff" };

interface ColorButton {
  color: number;
  box: Phaser.GameObjects.Graphics;
  x: number;
  w: number;
  flashUntil: number;
  down: boolean;
  drawn: string;
}

export const scene: GameScene = {
  create: (ctx: GameSceneContext) =>
    class ColorTrapScene extends Phaser.Scene {
      private rng = createRng(ctx.seed);
      private cfg = rules.config(ctx.difficulty);
      private dirs = DIRS[this.cfg.colors] ?? DIRS[2]!;
      private puzzles: ColorTrapPuzzle[] = [];
      /** 지금 푸는 문제 번호 = 지금까지 낸 답 수 */
      private q = 0;
      private word!: Phaser.GameObjects.Text;
      private mark!: Phaser.GameObjects.Text;
      private buttons: ColorButton[] = [];

      constructor() {
        super(manifest.id);
      }

      create() {
        this.cameras.main.setBackgroundColor(COLORS.bg);
        this.word = this.add
          .text(W / 2, WORD.y, "", {
            fontFamily: "sans-serif",
            fontSize: `${WORD.size}px`,
            fontStyle: "bold",
          })
          .setOrigin(0.5);
        this.mark = this.add
          .text(W / 2, MARK.y, "", {
            fontFamily: "sans-serif",
            fontSize: `${MARK.size}px`,
            fontStyle: "bold",
          })
          .setOrigin(0.5)
          .setAlpha(0);
        this.buildButtons();
        this.showPuzzle();
      }

      /** q번 문제. 서버 puzzleAt과 같이 rng를 0번부터 이어 쓰며 필요한 번호까지 늘린다 */
      private puzzleAt(q: number): ColorTrapPuzzle {
        while (this.puzzles.length <= q) this.puzzles.push(rules.generate(this.rng, this.cfg));
        return this.puzzles[q]!;
      }

      /** 지금 문제를 그리고, 같은 문제가 연달아 나와도 넘어간 것을 알 수 있게 톡 커지며 나타난다 */
      private showPuzzle() {
        const p = this.puzzleAt(this.q);
        this.word.setText(ctx.t(WORD_KEY[p.word]!)).setColor(INK_TEXT[p.ink]!);
        this.tweens.killTweensOf(this.word);
        this.word.setScale(POP_FROM).setAlpha(0.3);
        this.tweens.add({
          targets: this.word,
          scale: 1,
          alpha: 1,
          duration: POP_MS,
          ease: "Quad.easeOut",
        });
      }

      /**
       * 답 하나. 서버는 q가 지금까지 낸 답 수와 같을 때만 받으므로 (SPEC Q46)
       * 문제당 한 번만 보내고 맞든 틀리든 바로 다음으로 넘어간다.
       * 정답 여부는 클라이언트도 같은 check로 알 수 있어 서버를 기다리지 않는다 (ARCHITECTURE §7)
       */
      private answer(color: number) {
        const correct = rules.check(this.puzzleAt(this.q), color);
        ctx.net.send({ q: this.q, a: color });
        this.q += 1;
        this.showMark(correct);
        ctx.sound?.play(correct ? "correct" : "wrong");
        this.showPuzzle();
      }

      private showMark(correct: boolean) {
        this.tweens.killTweensOf(this.mark);
        this.mark
          .setText(correct ? "O" : "X")
          .setColor(correct ? TEXT.right : TEXT.wrong)
          .setAlpha(1);
        this.tweens.add({
          targets: this.mark,
          alpha: 0,
          delay: MARK.holdMs,
          duration: MARK.fadeMs,
        });
      }

      override update() {
        // 누른 순서 그대로 처리한다. 한 프레임에 두 번 들어와도 두 문제가 넘어간다
        for (const dir of ctx.input.read().dirs ?? []) {
          const color = this.dirs.indexOf(dir);
          if (color < 0) continue;
          const button = this.buttons[color];
          if (button) button.flashUntil = this.time.now + FLASH_MS;
          this.answer(color);
        }
        this.drawButtons();
      }

      private buildButtons() {
        const n = this.dirs.length;
        const w = (W - BTN.side * 2 - BTN.gap * (n - 1)) / n;
        for (let color = 0; color < n; color++) {
          const x = BTN.side + color * (w + BTN.gap) + w / 2;
          const box = this.add.graphics();
          // 버튼은 색만 칠한다 (A안). 아래쪽에 방향키를 작게 적는다
          this.add
            .text(x, BTN.y + BTN.h - 34, DIR_LABEL[this.dirs[color]!], {
              fontFamily: "sans-serif",
              fontSize: "36px",
              fontStyle: "bold",
              color: color === 2 ? TEXT.hintDark : TEXT.hintLight,
            })
            .setOrigin(0.5)
            .setAlpha(0.7)
            .setDepth(1);
          const button: ColorButton = { color, box, x, w, flashUntil: 0, down: false, drawn: "" };
          this.buttons.push(button);
          this.add
            .zone(x - w / 2, BTN.y, w, BTN.h)
            .setOrigin(0, 0)
            .setDepth(2)
            .setInteractive({ useHandCursor: true })
            .on("pointerdown", () => {
              button.down = true;
              this.answer(color);
            })
            .on("pointerup", () => (button.down = false))
            .on("pointerout", () => (button.down = false));
        }
        this.drawButtons();
      }

      /** 바뀐 버튼만 다시 그린다 */
      private drawButtons() {
        for (const b of this.buttons) {
          const pressed = b.down || this.time.now < b.flashUntil;
          const state = pressed ? "down" : "up";
          if (b.drawn === state) continue;
          b.drawn = state;
          b.box.clear().fillStyle(INK[b.color]!, 1);
          b.box.fillRoundedRect(b.x - b.w / 2, BTN.y, b.w, BTN.h, 28);
          if (pressed) {
            b.box
              .fillStyle(COLORS.press, 0.25)
              .fillRoundedRect(b.x - b.w / 2, BTN.y, b.w, BTN.h, 28);
          }
        }
      }
    },
};

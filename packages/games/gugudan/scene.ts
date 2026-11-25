// 구구단 씬 (M3-5). 캔버스 안에는 문제·입력칸·숫자패드만 그린다.
// 남은 시간·게임 설명·라운드 결과는 React가 그린다 (M3-6, M3-10) — SPEC Q49.
//
// 서버는 문제를 보내 주지 않는다. 같은 시드로 같은 문제를 만드는 쪽이 클라이언트다 (ARCHITECTURE §7):
// createRng(ctx.seed)를 0번부터 차례로 이어 써야 서버 채점과 어긋나지 않는다.
import type { GameScene, GameSceneContext } from "@hocade/shared";
import { createRng } from "@hocade/shared";
import Phaser from "phaser";
import { manifest } from "./manifest";
import { type GugudanPuzzle, rules } from "./rules";

/** 세로 기준 디자인 해상도. GameCanvas가 Scale.FIT으로 기기 크기에 맞춘다 */
const W = 720;
const H = 1280;

/** 어려움 최대 답이 225라 세 자리면 충분하다 */
const MAX_DIGITS = 3;

/** 키보드로 눌렀을 때 버튼이 눌린 것처럼 보이는 시간 */
const FLASH_MS = 90;

const COLORS = {
  bg: 0x2f3647,
  panel: 0x3f4860,
  panelDim: 0x353d52,
  /** 빈 입력칸 테두리. 바탕에 묻히지 않게 한 단계 밝다 */
  outlineSoft: 0x6b7490,
  accent: 0xe8b030,
};

const TEXT = {
  normal: "#ffffff",
  dim: "#7f8aa3",
  problem: "#dfe5f2",
};

type KeyKind = "digit" | "back" | "submit";

interface PadKey {
  kind: KeyKind;
  digit: number;
  label: string;
  x: number;
  y: number;
  box: Phaser.GameObjects.Graphics;
  text: Phaser.GameObjects.Text;
  /** 이 시각까지 눌린 모습으로 그린다 */
  flashUntil: number;
  down: boolean;
  enabled: boolean;
  drawn: string;
}

const PAD_ROWS: { label: string; kind: KeyKind; digit: number }[][] = [
  [
    { label: "1", kind: "digit", digit: 1 },
    { label: "2", kind: "digit", digit: 2 },
    { label: "3", kind: "digit", digit: 3 },
  ],
  [
    { label: "4", kind: "digit", digit: 4 },
    { label: "5", kind: "digit", digit: 5 },
    { label: "6", kind: "digit", digit: 6 },
  ],
  [
    { label: "7", kind: "digit", digit: 7 },
    { label: "8", kind: "digit", digit: 8 },
    { label: "9", kind: "digit", digit: 9 },
  ],
  [
    { label: "⌫", kind: "back", digit: -1 },
    { label: "0", kind: "digit", digit: 0 },
    { label: "✓", kind: "submit", digit: -1 },
  ],
];

const KEY_W = 200;
const KEY_H = 120;
const KEY_GAP = 20;
const PAD_MARGIN = 40;
const PAD_W = KEY_W * 3 + KEY_GAP * 2;
const PAD_H = KEY_H * PAD_ROWS.length + KEY_GAP * (PAD_ROWS.length - 1);
/** 숫자패드는 화면 아래에 붙인다 (엄지가 닿는 자리) */
const PAD_TOP = H - PAD_MARGIN - PAD_H;
const PAD_LEFT = (W - PAD_W) / 2;

const BOX = { x: W / 2, y: 500, w: 620, h: 150 };

export const scene: GameScene = {
  create: (ctx: GameSceneContext) =>
    class GugudanScene extends Phaser.Scene {
      private rng = createRng(ctx.seed);
      private cfg = rules.config(ctx.difficulty);
      private puzzles: GugudanPuzzle[] = [];
      /** 지금 푸는 문제 번호 = 지금까지 낸 답 수 */
      private q = 0;
      private buffer = "";
      private keys: PadKey[] = [];
      private problemText!: Phaser.GameObjects.Text;
      private answerText!: Phaser.GameObjects.Text;
      private answerBox!: Phaser.GameObjects.Graphics;
      /** 마지막으로 그린 입력값. null이면 아직 한 번도 안 그렸다 (빈 칸도 그려야 한다) */
      private answerDrawn: string | null = null;

      constructor() {
        super(manifest.id);
      }

      create() {
        this.cameras.main.setBackgroundColor(COLORS.bg);

        this.problemText = this.add
          .text(W / 2, 300, "", {
            fontFamily: "sans-serif",
            fontSize: "110px",
            fontStyle: "bold",
            color: TEXT.problem,
          })
          .setOrigin(0.5);

        this.answerBox = this.add.graphics();
        this.answerText = this.add
          .text(BOX.x, BOX.y, "", {
            fontFamily: "sans-serif",
            fontSize: "92px",
            fontStyle: "bold",
            color: TEXT.normal,
          })
          .setOrigin(0.5);

        this.buildPad();
        this.showPuzzle();
        this.drawAnswerBox();
      }

      // ── 문제 ────────────────────────────────────────────

      /** q번 문제. 서버 puzzleAt과 같이 rng를 0번부터 이어 쓰며 필요한 번호까지 늘린다 */
      private puzzleAt(q: number): GugudanPuzzle {
        while (this.puzzles.length <= q) this.puzzles.push(rules.generate(this.rng, this.cfg));
        return this.puzzles[q]!;
      }

      private showPuzzle() {
        const p = this.puzzleAt(this.q);
        this.problemText.setText(`${p.a} × ${p.b}`);
      }

      // ── 입력 ────────────────────────────────────────────

      private pushDigit(d: number) {
        if (this.buffer.length >= MAX_DIGITS) return;
        // 0만 덩그러니 쌓이지 않게 한다 ("007" 방지)
        if (this.buffer === "" && d === 0) return;
        this.buffer += String(d);
      }

      /** 한 자 지우기. 키보드 Backspace와 ⌫ 버튼이 같은 동작이다 */
      private backspace() {
        this.buffer = this.buffer.slice(0, -1);
      }

      /**
       * 제출. 서버는 q가 지금까지 낸 답 수와 같을 때만 받으므로 (SPEC Q46)
       * 보내는 쪽도 문제당 한 번만 보내고 바로 다음 문제로 넘어간다. 정답 여부는 보여 주지 않는다
       */
      private submit() {
        if (this.buffer === "") return;
        ctx.net.send({ q: this.q, a: Number(this.buffer) });
        this.q += 1;
        this.buffer = "";
        this.showPuzzle();
      }

      override update() {
        // 누른 순서 그대로 처리한다. 한 프레임에 "7 제출 8 제출"이 들어와도 두 번 제출된다
        for (const key of ctx.input.read().keys ?? []) {
          if (key.t === "digit") {
            this.pushDigit(key.d);
            this.flash((k) => k.kind === "digit" && k.digit === key.d);
          } else if (key.t === "back") {
            this.backspace();
            this.flash((k) => k.kind === "back");
          } else {
            this.flash((k) => k.kind === "submit");
            this.submit();
          }
        }
        this.drawAnswerBox();
        this.drawPad();
      }

      private flash(match: (k: PadKey) => boolean) {
        const key = this.keys.find(match);
        if (key) key.flashUntil = this.time.now + FLASH_MS;
      }

      // ── 그리기 ──────────────────────────────────────────

      private drawAnswerBox() {
        if (this.answerDrawn === this.buffer) return;
        this.answerDrawn = this.buffer;
        this.answerText.setText(this.buffer);
        const g = this.answerBox;
        g.clear();
        g.fillStyle(COLORS.panelDim)
          .fillRoundedRect(BOX.x - BOX.w / 2, BOX.y - BOX.h / 2, BOX.w, BOX.h, 24)
          .lineStyle(4, this.buffer === "" ? COLORS.outlineSoft : COLORS.accent)
          .strokeRoundedRect(BOX.x - BOX.w / 2, BOX.y - BOX.h / 2, BOX.w, BOX.h, 24);
      }

      private buildPad() {
        PAD_ROWS.forEach((row, r) => {
          row.forEach((spec, c) => {
            const x = PAD_LEFT + c * (KEY_W + KEY_GAP);
            const y = PAD_TOP + r * (KEY_H + KEY_GAP);
            const box = this.add.graphics();
            const text = this.add
              .text(x + KEY_W / 2, y + KEY_H / 2, spec.label, {
                fontFamily: "sans-serif",
                fontSize: "56px",
                fontStyle: "bold",
                color: TEXT.normal,
              })
              .setOrigin(0.5);
            const key: PadKey = {
              ...spec,
              x,
              y,
              box,
              text,
              flashUntil: 0,
              down: false,
              enabled: true,
              drawn: "",
            };
            this.keys.push(key);

            const zone = this.add
              .zone(x, y, KEY_W, KEY_H)
              .setOrigin(0, 0)
              .setInteractive({ useHandCursor: true });
            zone.on("pointerdown", () => {
              key.down = true;
              this.press(key);
            });
            zone.on("pointerup", () => (key.down = false));
            zone.on("pointerout", () => (key.down = false));
          });
        });
        this.drawPad();
      }

      private press(key: PadKey) {
        if (key.kind === "digit") this.pushDigit(key.digit);
        else if (key.kind === "back") this.backspace();
        else this.submit();
      }

      private drawPad() {
        const now = this.time.now;
        for (const key of this.keys) {
          // 확인 버튼은 입력칸이 비면 못 누른다
          key.enabled = key.kind !== "submit" || this.buffer !== "";
          const held = key.down || now < key.flashUntil;
          const state = `${held ? 1 : 0}${key.enabled ? 1 : 0}`;
          if (key.drawn === state) continue;
          key.drawn = state;

          const fill = !key.enabled ? COLORS.panelDim : held ? COLORS.accent : COLORS.panel;
          key.box
            .clear()
            .fillStyle(fill, key.enabled ? 1 : 0.5)
            .fillRoundedRect(key.x, key.y, KEY_W, KEY_H, 18);
          key.text.setColor(key.enabled ? TEXT.normal : TEXT.dim);
        }
      }
    },
};

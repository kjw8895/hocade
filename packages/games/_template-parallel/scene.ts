// template-parallel 씬. 캔버스 안에는 문제·입력칸·숫자패드만 그린다.
// 남은 시간·게임 설명·라운드 결과는 React가 그린다 (M3-6, M3-10).
//
// 서버는 문제를 보내 주지 않는다. 같은 시드로 같은 문제를 만드는 쪽이 클라이언트다 (ARCHITECTURE §7):
// createRng(ctx.seed)를 0번부터 차례로 이어 써야 서버 채점과 어긋나지 않는다.
import type { GameScene, GameSceneContext } from "@hocade/shared";
import { SCENE_UI, createRng } from "@hocade/shared";
import Phaser from "phaser";
import { createNumpad, type Numpad } from "../_ui/numpad";
import { manifest } from "./manifest";
import { rules, type TemplateParallelPuzzle } from "./rules";

/** 세로 기준 디자인 해상도. GameCanvas가 Scale.FIT으로 기기 크기에 맞춘다 */
const W = 720;

/** 입력칸 */
const BOX = { x: W / 2, y: 500, w: 420, h: 150 };

const COLORS = {
  /** 밝은 바탕 (docs/ART.md "무대 색") */
  bg: SCENE_UI.bg.light,
};

const TEXT = {
  problem: "#1f2433",
};

export const scene: GameScene = {
  create: (ctx: GameSceneContext) =>
    class TemplateParallelScene extends Phaser.Scene {
      private rng = createRng(ctx.seed);
      private cfg = rules.config(ctx.difficulty);
      private puzzles: TemplateParallelPuzzle[] = [];
      /** 지금 푸는 문제 번호 = 지금까지 낸 답 수 */
      private q = 0;
      private problemText!: Phaser.GameObjects.Text;
      private numpad!: Numpad;

      constructor() {
        super(manifest.id);
      }

      create() {
        this.cameras.main.setBackgroundColor(COLORS.bg);
        this.problemText = this.add
          .text(W / 2, 260, "", {
            fontFamily: "sans-serif",
            fontSize: "140px",
            fontStyle: "bold",
            color: TEXT.problem,
          })
          .setOrigin(0.5);
        this.numpad = createNumpad(this, {
          maxDigits: 2,
          box: BOX,
          onSubmit: (value) => this.submit(value),
        });
        this.showPuzzle();
      }

      /** q번 문제. 서버 puzzleAt과 같이 rng를 0번부터 이어 쓰며 필요한 번호까지 늘린다 */
      private puzzleAt(q: number): TemplateParallelPuzzle {
        while (this.puzzles.length <= q) this.puzzles.push(rules.generate(this.rng, this.cfg));
        return this.puzzles[q]!;
      }

      private showPuzzle() {
        this.problemText.setText(String(this.puzzleAt(this.q).n));
      }

      /**
       * 제출. 서버는 q가 지금까지 낸 답 수와 같을 때만 받으므로 (SPEC Q46)
       * 보내는 쪽도 문제당 한 번만 보내고 바로 다음 문제로 넘어간다. 정답 여부는 보여 주지 않는다
       */
      private submit(value: number) {
        ctx.net.send({ q: this.q, a: value });
        this.q += 1;
        this.showPuzzle();
      }

      override update() {
        this.numpad.handleKeys(ctx.input.read().keys ?? []);
        this.numpad.update();
      }
    },
};

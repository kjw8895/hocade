// 구구단 씬 (M3-5). 캔버스 안에는 문제·입력칸·숫자패드만 그린다. 답을 내면 입력칸에 정답 여부가 잠깐 뜬다 (M10-6).
// 남은 시간·게임 설명·라운드 결과는 React가 그린다 (M3-6, M3-10) — SPEC Q49.
//
// 서버는 문제를 보내 주지 않는다. 같은 시드로 같은 문제를 만드는 쪽이 클라이언트다 (ARCHITECTURE §7):
// createRng(ctx.seed)를 0번부터 차례로 이어 써야 서버 채점과 어긋나지 않는다.
//
// 입력칸·숫자패드는 큐브세기와 함께 쓰는 공용 UI다 (../_ui/numpad.ts, ADR-19).
import type { GameScene, GameSceneContext } from "@hocade/shared";
import { SCENE_UI, createRng } from "@hocade/shared";
import Phaser from "phaser";
import { createNumpad, type Numpad } from "../_ui/numpad";
import { manifest } from "./manifest";
import { type GugudanPuzzle, rules } from "./rules";

/** 세로 기준 디자인 해상도. GameCanvas가 Scale.FIT으로 기기 크기에 맞춘다 */
const W = 720;

/** 어려움 최대 답이 225라 세 자리면 충분하다 */
const MAX_DIGITS = 3;

const COLORS = {
  // 밝은 모래색 무대 (M5-26). 문제 풀이형 게임은 모두 같은 바탕을 쓴다 — docs/ART.md §2
  bg: SCENE_UI.bg[manifest.stage],
};

const TEXT = {
  // 밝은 무대의 진한 글자 (10초세기·큐브세기와 같은 값)
  problem: "#1f2433",
};

const BOX = { x: W / 2, y: 500, w: 620, h: 150 };

export const scene: GameScene = {
  create: (ctx: GameSceneContext) =>
    class GugudanScene extends Phaser.Scene {
      private rng = createRng(ctx.seed);
      private cfg = rules.config(ctx.difficulty);
      private puzzles: GugudanPuzzle[] = [];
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
          .text(W / 2, 300, "", {
            fontFamily: "sans-serif",
            fontSize: "110px",
            fontStyle: "bold",
            color: TEXT.problem,
          })
          .setOrigin(0.5);

        this.numpad = createNumpad(this, {
          maxDigits: MAX_DIGITS,
          box: BOX,
          onSubmit: (value) => this.submit(value),
        });
        this.showPuzzle();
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

      /**
       * 제출. 서버는 q가 지금까지 낸 답 수와 같을 때만 받으므로 (SPEC Q46)
       * 보내는 쪽도 문제당 한 번만 보내고 바로 다음 문제로 넘어간다.
       * 정답 여부는 같은 check로 바로 보여 준다 (표시용, 점수는 서버가 정한다 — SPEC M10-6)
       */
      private submit(value: number) {
        const q = this.q;
        const correct = rules.check(this.puzzleAt(q), value);
        ctx.net.send({ q, a: value });
        this.q += 1;
        this.showPuzzle();
        this.numpad.showResult(correct);
        ctx.sound?.play(correct ? "correct" : "wrong");
        ctx.events.emit("feedback", { q, correct });
      }

      override update() {
        this.numpad.handleKeys(ctx.input.read().keys ?? []);
        this.numpad.update();
      }
    },
};

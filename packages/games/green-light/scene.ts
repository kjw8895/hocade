// 그린라이트 씬 (SPEC M5-101, docs/GAMES.md "그린라이트 › 화면"). 남은 시간·게임 설명·라운드 결과는 React가 그린다 (M3-6, M3-10).
//
// 세 칸 신호등(위 빨강·가운데 노랑·아래 초록)을 신호열(rules.lampsAt)대로 켠다. 진짜 초록만 아래 칸을 쓴다.
// 누른 시각은 화면이 그려진 때가 아니라 입력 이벤트 시각(키보드 input.action1At, 포인터 event.timeStamp)이고,
// 기준은 ctx.startedAt(플레이 시작을 이 브라우저 시계로 바꾼 값)이다 (10초세기와 같다).
// 누르면 { q, at }을 보내고 같은 rules.move로 내 기록을 계산한다. 서버도 같은 계산이라 다음 문제 시각이 같다.
// 초록 뒤 1초 동안 안 누르면 { q, at: null }을 보낸다.
// 진행은 ctx.events로 알린다: "lamps"(지금 문제와 신호등), "mark"(끝난 문제 기록). E2E가 캔버스 대신 본다
import type { GameScene, GameSceneContext } from "@hocade/shared";
import { createRng, SCENE_UI } from "@hocade/shared";
import Phaser from "phaser";
import { manifest } from "./manifest";
import {
  average,
  lampsAt,
  puzzleStart,
  PUZZLES,
  rules,
  WINDOW_MS,
  type GreenLightPlay,
  type Lamps,
  type Mark,
} from "./rules";

/** 디자인 해상도 720×1280 (9:16) */
const W = 720;
const H = 1280;
/** 신호등 몸체와 등 세 개 (위에서부터 빨강·노랑·초록) */
const LIGHT = { x: W / 2, top: 290, w: 270, h: 640, r: 44 };
const LAMP_R = 96;
const LAMP_Y = [LIGHT.top + 115, LIGHT.top + 320, LIGHT.top + 525] as const;
/** 위 글: 문제 번호, 안내 / 아래 글: 기록, 이유 / 다섯 칸 기록 줄 */
const TOP = { count: 120, hint: 205 };
const BOTTOM = { result: 1015, reason: 1080, row: 1175 };
const ROW = { w: 120, gap: 12, h: 64 };
/** 기록이 톡 커졌다 돌아오는 시간 */
const POP_MS = 160;

const durationMs = manifest.durationSec * 1000;

const COLORS = {
  bg: SCENE_UI.bg[manifest.stage],
  body: 0x1b1f2b,
  bodyRim: 0x3a4157,
  red: 0xff4a4a,
  redOff: 0x4a2326,
  yellow: 0xffc83a,
  yellowOff: 0x4a3d1f,
  green: 0x3ee07a,
  greenOff: 0x1d3d2a,
  flash: 0xffffff,
  slot: 0x2b3142,
  slotOk: 0x2f6b45,
  slotBad: 0x6b2f33,
};
const TEXT = {
  on: "#ffffff",
  soft: "#aab2c8",
  green: "#5cf093",
  bad: "#ff7a7a",
  /** 어두운 무대라 흰 글자에 짙은 테두리 (STICKER.rim은 밝은 무대용 흰색) */
  rim: "#151926",
};
const FONT = "sans-serif";

/** ms → "0.287" */
const seconds = (ms: number) => (ms / 1000).toFixed(3);

export const scene: GameScene = {
  create: (ctx: GameSceneContext) =>
    class GreenLightScene extends Phaser.Scene {
      private board = rules.board(createRng(ctx.seed));
      private play: GreenLightPlay = rules.start();
      /** 플레이 시작 (performance.now 기준) */
      private start = ctx.startedAt ?? performance.now();
      /** 포인터로 누른 시각들 (performance.now 기준). update에서 차례로 처리한다 */
      private taps: number[] = [];
      private shown: (Lamps & { q: number; started: boolean }) | null = null;
      private lampG!: Phaser.GameObjects.Graphics;
      private flashRect!: Phaser.GameObjects.Rectangle;
      private countText!: Phaser.GameObjects.Text;
      private hint!: Phaser.GameObjects.Text;
      private result!: Phaser.GameObjects.Text;
      private reason!: Phaser.GameObjects.Text;
      private slots: { box: Phaser.GameObjects.Graphics; label: Phaser.GameObjects.Text }[] = [];
      private finished = false;
      /** 보낸 수 개수 (서버가 순번으로 받는다) */
      private sent = 0;

      constructor() {
        super(manifest.id);
      }

      create() {
        this.cameras.main.setBackgroundColor(COLORS.bg);
        this.flashRect = this.add
          .rectangle(0, 0, W, H, COLORS.flash, 0.28)
          .setOrigin(0, 0)
          .setVisible(false);
        this.add
          .graphics()
          .fillStyle(COLORS.bodyRim, 1)
          .fillRoundedRect(
            LIGHT.x - LIGHT.w / 2 - 8,
            LIGHT.top - 8,
            LIGHT.w + 16,
            LIGHT.h + 16,
            LIGHT.r + 8,
          )
          .fillStyle(COLORS.body, 1)
          .fillRoundedRect(LIGHT.x - LIGHT.w / 2, LIGHT.top, LIGHT.w, LIGHT.h, LIGHT.r);
        this.lampG = this.add.graphics();
        this.countText = this.text(W / 2, TOP.count, "", 40, TEXT.soft);
        this.hint = this.text(W / 2, TOP.hint, ctx.t("hint"), 46, TEXT.on);
        this.result = this.text(W / 2, BOTTOM.result, "", 84, TEXT.on);
        this.reason = this.text(W / 2, BOTTOM.reason, "", 34, TEXT.bad);
        const rowW = PUZZLES * ROW.w + (PUZZLES - 1) * ROW.gap;
        for (let i = 0; i < PUZZLES; i++) {
          const x = (W - rowW) / 2 + i * (ROW.w + ROW.gap);
          const box = this.add.graphics();
          const label = this.text(x + ROW.w / 2, BOTTOM.row, "", 28, TEXT.soft).setStroke(
            TEXT.rim,
            0,
          );
          box.setData("x", x);
          this.slots.push({ box, label });
        }
        this.drawSlots();
        this.drawLamps({ red: false, yellow: false, green: false, flash: false });

        // 화면 아무 곳이나 누르면 된다. 이벤트 시각을 쓴다 (화면 갱신 주기와 상관없이)
        this.input.on("pointerdown", (p: Phaser.Input.Pointer) => {
          const ts = p.event?.timeStamp;
          this.taps.push(typeof ts === "number" && ts > 0 ? ts : performance.now());
        });
      }

      override update() {
        const input = ctx.input.read();
        const presses = [...this.taps];
        this.taps = [];
        if (input.action1At !== undefined) presses.push(input.action1At);
        presses.sort((a, b) => a - b);
        for (const at of presses) this.press(at - this.start);
        this.tick(performance.now() - this.start);
      }

      /** 지금 문제 번호. 다섯 문제를 다 했으면 PUZZLES */
      private get q() {
        return this.play.marks.length;
      }

      /** 브라우저 시각 at(플레이 시작 기준 ms)에 눌렀다. 쉬는 중(문제 시작 전)이면 무시 */
      private press(at: number) {
        const q = this.q;
        if (q >= PUZZLES || at > durationMs) return;
        if (at < puzzleStart(this.play, q)) return;
        this.submit(q, at);
      }

      /** 수를 보내고 같은 규칙으로 내 기록을 계산한다 (받은 시각 = 내 시각이라 브라우저 값 그대로) */
      private submit(q: number, at: number | null) {
        const atMs = at ?? performance.now() - this.start;
        const next = rules.move(this.board, this.play, { q, at }, atMs);
        if (next === this.play) return;
        ctx.net.send({ q: this.sent++, a: { q, at } });
        this.play = next;
        const mark = next.marks[q]!;
        this.showMark(mark);
        ctx.events.emit("mark", { q, ...mark, marks: next.marks.map((m) => m.ms) });
        ctx.sound?.play(mark.outcome === "ok" ? "correct" : "wrong");
      }

      /** 매 프레임: 지금 문제의 신호등, 1초 동안 안 누르면 늦음, 끝났으면 평균 */
      private tick(now: number) {
        const q = this.q;
        if (q >= PUZZLES) {
          if (!this.finished) this.finish();
          return;
        }
        if (now > durationMs) {
          this.drawLamps({ red: false, yellow: false, green: false, flash: false }, q);
          return;
        }
        const start = puzzleStart(this.play, q);
        if (now < start) {
          this.drawLamps({ red: false, yellow: false, green: false, flash: false }, q);
          return;
        }
        if (this.result.text !== "" && now >= start) this.clearMark();
        const signal = this.board.signals[q]!;
        const t = now - start;
        if (t >= signal.wait + WINDOW_MS) {
          this.submit(q, null);
          return;
        }
        this.countText.setText(`${q + 1} / ${PUZZLES}`);
        this.drawLamps(lampsAt(signal, t), q, true);
      }

      /** 신호등이 바뀔 때만 다시 그린다. started: 문제가 시작됐다 (쉬는 중이면 false, 모두 꺼짐) */
      private drawLamps(l: Lamps, q = this.q, started = false) {
        const s = this.shown;
        if (
          s &&
          s.q === q &&
          s.red === l.red &&
          s.yellow === l.yellow &&
          s.green === l.green &&
          s.flash === l.flash &&
          s.started === started
        ) {
          return;
        }
        this.shown = { ...l, q, started };
        const g = this.lampG.clear();
        const lamp = (y: number, on: boolean, color: number, off: number) => {
          if (on) {
            g.fillStyle(color, 0.25).fillCircle(LIGHT.x, y, LAMP_R + 22);
          }
          g.fillStyle(on ? color : off, 1).fillCircle(LIGHT.x, y, LAMP_R);
          if (on) g.fillStyle(0xffffff, 0.35).fillCircle(LIGHT.x - 30, y - 30, 22);
        };
        lamp(LAMP_Y[0], l.red, COLORS.red, COLORS.redOff);
        lamp(LAMP_Y[1], l.yellow, COLORS.yellow, COLORS.yellowOff);
        lamp(LAMP_Y[2], l.green, COLORS.green, COLORS.greenOff);
        this.flashRect.setVisible(l.flash);
        ctx.events.emit("lamps", { q, started, ...l });
      }

      /** 끝난 문제의 기록을 크게 (다음 문제가 시작될 때 지운다) */
      private showMark(mark: Mark) {
        const ok = mark.outcome === "ok";
        this.result
          .setText(
            ok ? ctx.t("seconds", { value: seconds(mark.ms) }) : ctx.t(`title.${mark.outcome}`),
          )
          .setColor(ok ? TEXT.green : TEXT.bad);
        this.reason.setText(ok ? "" : ctx.t(`reason.${mark.outcome}`));
        this.tweens.add({ targets: this.result, scale: { from: 0.6, to: 1 }, duration: POP_MS });
        this.drawSlots();
      }

      private clearMark() {
        this.result.setText("");
        this.reason.setText("");
      }

      /** 다섯 칸 기록 줄: 기록은 초, 실격·늦음은 ✕ */
      private drawSlots() {
        this.slots.forEach(({ box, label }, i) => {
          const mark = this.play.marks[i];
          const x = box.getData("x") as number;
          const color = !mark
            ? COLORS.slot
            : mark.outcome === "ok"
              ? COLORS.slotOk
              : COLORS.slotBad;
          box
            .clear()
            .fillStyle(color, 1)
            .fillRoundedRect(x, BOTTOM.row - ROW.h / 2, ROW.w, ROW.h, 14);
          label
            .setText(!mark ? String(i + 1) : mark.outcome === "ok" ? seconds(mark.ms) : "✕")
            .setColor(mark ? TEXT.on : TEXT.soft);
        });
      }

      /** 다섯 문제를 다 했다: 평균, 여럿이면 기다리는 중 */
      private finish() {
        this.finished = true;
        this.drawLamps({ red: false, yellow: false, green: false, flash: false }, PUZZLES);
        this.countText.setText("");
        this.hint.setText(ctx.players.length > 1 ? ctx.t("waiting") : ctx.t("done"));
        this.time.delayedCall(700, () => {
          this.result
            .setText(ctx.t("average", { value: seconds(average(this.play)) }))
            .setColor(TEXT.on);
          this.reason.setText("");
        });
      }

      private text(x: number, y: number, s: string, px: number, color: string) {
        return this.add
          .text(x, y, s, {
            fontFamily: FONT,
            fontSize: `${px}px`,
            fontStyle: "bold",
            color,
            stroke: TEXT.rim,
            strokeThickness: 6,
            align: "center",
          })
          .setOrigin(0.5);
      }
    },
};

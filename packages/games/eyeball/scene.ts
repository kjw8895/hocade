// 눈대중 씬 (SPEC M5-112, docs/GAMES.md "눈대중 › 화면"). 게임 설명·라운드 결과는 React가 그린다 (M3-6, M3-10).
// 라운드 남은 시간은 감추고(manifest.hideTimer) 단계마다 남은 시간 막대를 여기서 그린다.
//
// 지금 단계는 시계(ctx.startedAt)와 rules.SCHEDULE만으로 정한다. 그래서 모두 같은 시각에 넘어간다.
// 제출 버튼(Enter)이나 단계 마감에 { stage, value }를 보내고 같은 rules.move로 내 상태를 바꾼다.
// 정답은 모두 냈거나(공유 판 submitted) 마감이 지나면 보여 준다. 먼저 낸 사람 화면에서 정답이 새지 않게 한다.
// 진행은 ctx.events로 알린다: "stage"(단계와 상태), "answer"(낸 답), "score"(공개된 점수). E2E가 캔버스 대신 본다
import type { GameScene, GameSceneContext } from "@hocade/shared";
import { createRng, PLAYER_COLORS, SCENE_UI, STICKER } from "@hocade/shared";
import Phaser from "phaser";
import { createNumpad, PAD_TOP, type Numpad } from "../_ui/numpad";
import {
  ANGLE,
  angleRad,
  BUTTON,
  GROUND_Y,
  groundX,
  PANEL,
  RATIO,
  ratioLine,
  SCALE,
  W,
} from "./layout";
import { manifest } from "./manifest";
import {
  answerOf,
  BALL_HOLD_MS,
  ballAt,
  rules,
  SCHEDULE,
  SIZE,
  STAGES,
  stageScore,
  VALUE_RANGE,
  type EyeballPlay,
  type EyeballShared,
} from "./rules";

/** ready: 첫 단계 전, show: 문제만 보임, input: 고르는 중, sent: 내고 기다림, reveal: 정답 공개 */
type Phase = "ready" | "show" | "input" | "sent" | "reveal";

const CHIP = { y: 100, w: 150, h: 58, gap: 13 };
const TEXT_Y = { prompt: 178, hint: 230 };
const BAR = { y: 262, h: 12 };
const REVEAL_Y = { score: 1000, detail: 1078 };
const STATUS_Y = 1150;
const DOT_R = 10;
const BALL_R = 15;
const LINE = 8;
/** 막대가 이만큼보다 적게 남으면 빨갛게 (ms) */
const HURRY_MS = 2_000;
/** 이 점수(0.1%) 이상이면 정답 소리 */
const GOOD = 700;

const hex = (c: string) => Number.parseInt(c.slice(1), 16);
const COLORS = {
  bg: SCENE_UI.bg[manifest.stage],
  panel: 0xffffff,
  edge: 0xd8d1bd,
  ink: hex(STICKER.outline),
  soft: 0xb9ae95,
  bar: SCENE_UI.button.panel,
  hurry: 0xd94a4f,
  button: SCENE_UI.button.panel,
  buttonDown: SCENE_UI.button.panelDown,
  buttonDim: SCENE_UI.button.panelDim,
  chip: 0xd8d1bd,
  chipNow: SCENE_UI.button.panel,
};
const TEXT = {
  ink: "#1f2433",
  soft: "#5b6275",
  on: SCENE_UI.text.on,
  dim: SCENE_UI.text.dim,
};

/** 0.1 단위 정수 → "87.3" */
const tenth = (v: number) => (v / 10).toFixed(1);

export const scene: GameScene = {
  create: (ctx: GameSceneContext) =>
    class EyeballScene extends Phaser.Scene {
      private board = rules.board(createRng(ctx.seed));
      private play: EyeballPlay = rules.start();
      private shared: EyeballShared = rules.shared();
      private color = PLAYER_COLORS[ctx.players.find((p) => p.id === ctx.me)?.index ?? 0]!;
      /** 플레이 시작 (performance.now 기준) */
      private start = ctx.startedAt ?? performance.now();
      private stage = 0;
      private phase: Phase | null = null;
      /** 끌어서 고른 값. 아직 안 건드렸으면 null */
      private value: number | null = null;
      private dragging = false;
      private buttonDown = false;
      /** 보낸 수 개수 (서버가 순번으로 받는다) */
      private sent = 0;
      /** 그림을 다시 그려야 하는지 (공이 나는 동안은 매 프레임) */
      private dirty = true;
      private drawnButton = "";

      private panel!: Phaser.GameObjects.Graphics;
      private g!: Phaser.GameObjects.Graphics;
      private bar!: Phaser.GameObjects.Graphics;
      private button!: Phaser.GameObjects.Graphics;
      private buttonText!: Phaser.GameObjects.Text;
      private prompt!: Phaser.GameObjects.Text;
      private hint!: Phaser.GameObjects.Text;
      private score!: Phaser.GameObjects.Text;
      private detail!: Phaser.GameObjects.Text;
      private status!: Phaser.GameObjects.Text;
      private chips: { box: Phaser.GameObjects.Graphics; label: Phaser.GameObjects.Text }[] = [];
      private numpad!: Numpad;

      constructor() {
        super(manifest.id);
      }

      create() {
        this.cameras.main.setBackgroundColor(COLORS.bg);
        for (let i = 0; i < STAGES.length; i++) {
          this.chips.push({
            box: this.add.graphics(),
            label: this.text(this.chipX(i) + CHIP.w / 2, CHIP.y, "", 28, TEXT.soft),
          });
        }
        this.prompt = this.text(W / 2, TEXT_Y.prompt, "", 48, TEXT.ink);
        this.hint = this.text(W / 2, TEXT_Y.hint, "", 30, TEXT.soft);
        this.bar = this.add.graphics();
        this.panel = this.add
          .graphics()
          .fillStyle(COLORS.panel, 1)
          .fillRoundedRect(PANEL.x, PANEL.y, PANEL.size, PANEL.size, 24)
          .lineStyle(4, COLORS.edge, 1)
          .strokeRoundedRect(PANEL.x, PANEL.y, PANEL.size, PANEL.size, 24);
        this.g = this.add.graphics();
        this.button = this.add.graphics();
        this.buttonText = this.text(BUTTON.x, BUTTON.y, ctx.t("submit"), 48, TEXT.on);
        this.score = this.text(W / 2, REVEAL_Y.score, "", 88, TEXT.ink);
        this.detail = this.text(W / 2, REVEAL_Y.detail, "", 36, TEXT.soft);
        this.status = this.text(W / 2, STATUS_Y, "", 32, TEXT.soft);
        this.numpad = createNumpad(this, {
          maxDigits: 3,
          box: { x: W / 2, y: PAD_TOP - 110, w: 360, h: 130 },
          onSubmit: (n) => {
            // 000 같은 0은 답이 아니다 (rules.VALUE_RANGE는 1부터)
            if (this.phase === "input" && this.stage === 0 && n > 0) this.submit(n);
          },
        });
        this.numpad.setVisible(false);

        this.input.on("pointerdown", (p: Phaser.Input.Pointer) => this.down(p.x, p.y));
        this.input.on("pointermove", (p: Phaser.Input.Pointer) => {
          if (this.dragging) this.pick(p.x, p.y);
        });
        const up = (p: Phaser.Input.Pointer) => this.up(p.x, p.y);
        this.input.on("pointerup", up);
        this.input.on("pointerupoutside", up);

        const off = ctx.net.onSnapshot((s) => {
          // 공유 판이 아닌 값(데모 일부)은 무시한다
          const next = s as EyeballShared | undefined;
          if (!Array.isArray(next?.submitted)) return;
          this.shared = next;
          this.updateStatus();
        });
        this.events.once(Phaser.Scenes.Events.SHUTDOWN, off);
        this.events.once(Phaser.Scenes.Events.DESTROY, off);
      }

      override update() {
        const now = performance.now() - this.start;
        const keys = ctx.input.read().keys ?? [];
        if (this.phase === "input") {
          if (this.stage === 0) this.numpad.handleKeys(keys);
          else if (keys.some((k) => k.t === "submit")) this.submit(this.value);
        }
        this.advance(now);
        if (this.stage === 0 && this.phase === "input") this.numpad.update();
        if (this.stage === 1 && this.phase === "show") this.dirty = true;
        if (this.dirty) this.draw(now);
        this.drawBar(now);
        this.drawButton();
      }

      /** 시계로 지금 단계와 상태를 정한다. 마감이 지났으면 고른 값을 자동으로 낸다 */
      private advance(now: number) {
        // 화면이 오래 멈췄다 돌아와도 지나간 단계를 빠뜨리지 않는다 (점수 칸은 enter가 다시 그린다)
        let stage = this.stage;
        while (stage + 1 < SCHEDULE.length && now >= SCHEDULE[stage + 1]!.start) stage++;
        if (stage !== this.stage) {
          this.stage = stage;
          this.value = null;
          this.dragging = false;
          this.phase = null;
        }
        const time = SCHEDULE[stage]!;
        if (now >= time.close && this.phase === "input") {
          const typed = Number(this.numpad.buffer);
          const last = stage === 0 ? (typed > 0 ? typed : null) : this.value;
          if (last !== null) this.submit(last);
        }
        const answered = this.play.answers[stage] !== null;
        const phase: Phase =
          now < time.start
            ? "ready"
            : now >= time.close || (answered && this.allSubmitted())
              ? "reveal"
              : answered
                ? "sent"
                : now < time.open
                  ? "show"
                  : "input";
        if (phase !== this.phase) this.enter(phase);
      }

      private allSubmitted() {
        return this.shared.submitted[this.stage]!.length >= ctx.players.length;
      }

      /** 상태가 바뀔 때 한 번: 글과 보이는 것들을 맞춘다 */
      private enter(phase: Phase) {
        this.phase = phase;
        this.dirty = true;
        const name = STAGES[this.stage]!;
        const pad = name === "dots" && phase === "input";
        this.numpad.setVisible(pad);
        this.panel.setVisible(!pad);
        this.g.setVisible(!pad);
        if (phase !== "input") {
          this.dragging = false;
          this.buttonDown = false;
        }

        const watching = name === "dots" && (phase === "show" || phase === "ready");
        const { angle, ratio } = this.board;
        this.prompt.setText(
          phase === "ready"
            ? ctx.t("ready")
            : watching
              ? ctx.t("prompt.watch")
              : name === "angle"
                ? ctx.t(`prompt.angle.${angle.dir}`, { value: angle.target })
                : name === "ratio"
                  ? ctx.t("prompt.ratio", { value: ratio.target })
                  : ctx.t(`prompt.${name}`),
        );
        this.hint.setText(
          phase === "sent" || phase === "reveal"
            ? ""
            : ctx.t(watching ? "hint.watch" : `hint.${name}`),
        );
        this.score.setText("");
        this.detail.setText("");
        if (phase === "sent") this.detail.setText(ctx.t("sent"));
        if (phase === "reveal") this.reveal();
        this.drawChips();
        this.updateStatus();
        ctx.events.emit("stage", { stage: this.stage, phase });
      }

      private reveal() {
        const i = this.stage;
        const mine = this.play.answers[i]!;
        const answer = answerOf(this.board, i);
        const points = stageScore(this.board, i, mine);
        this.score.setText(ctx.t("pointsLabel", { value: tenth(points) }));
        this.tweens.add({ targets: this.score, scale: { from: 0.6, to: 1 }, duration: 160 });
        this.detail.setText(this.detailText(answer, mine));
        ctx.sound?.play(points >= GOOD ? "correct" : "wrong");
        ctx.events.emit("score", { stage: i, value: mine, answer, points });
      }

      private detailText(answer: number, mine: number | null) {
        const name = STAGES[this.stage]!;
        if (mine === null) {
          return name === "dots" ? ctx.t("answer.dotsNone", { answer }) : ctx.t("answer.none");
        }
        if (name === "dots") return ctx.t("answer.dots", { answer, mine });
        if (name === "landing") {
          return ctx.t("answer.landing", { error: tenth(Math.abs(answer - mine)) });
        }
        return ctx.t(`answer.${name}`, { answer: answer / 10, mine: tenth(mine) });
      }

      /** 여럿일 때 몇 명이 냈는지 (고르는 중과 기다리는 중). 숫자패드가 있을 때는 자리가 없어 감춘다 */
      private updateStatus() {
        const total = ctx.players.length;
        const show =
          total > 1 && (this.phase === "sent" || (this.phase === "input" && this.stage > 0));
        const n = this.shared.submitted[this.stage]!.length;
        this.status.setText(show ? ctx.t("count", { n, total }) : "");
      }

      /** 답을 보내고 같은 규칙으로 내 상태를 바꾼다. 한 단계에 한 번 */
      private submit(value: number | null) {
        if (value === null) return;
        const move = { stage: this.stage, value };
        const next = rules.move(this.board, this.play, move, performance.now() - this.start);
        if (next === this.play) return;
        this.play = next;
        this.value = value;
        ctx.net.send({ q: this.sent++, a: move });
        ctx.events.emit("answer", move);
      }

      // ── 고르기 ──

      private get canDrag() {
        return this.phase === "input" && this.stage > 0;
      }

      private down(x: number, y: number) {
        if (!this.canDrag) return;
        if (this.inButton(x, y)) {
          this.buttonDown = this.value !== null;
        } else if (y >= PANEL.y && y <= PANEL.y + PANEL.size) {
          this.dragging = true;
          this.pick(x, y);
        }
      }

      private up(x: number, y: number) {
        this.dragging = false;
        const pressed = this.buttonDown;
        this.buttonDown = false;
        if (pressed && this.canDrag && this.inButton(x, y)) this.submit(this.value);
      }

      private inButton(x: number, y: number) {
        return Math.abs(x - BUTTON.x) <= BUTTON.w / 2 && Math.abs(y - BUTTON.y) <= BUTTON.h / 2;
      }

      /** 화면 자리 → 지금 단계의 값 */
      private pick(x: number, y: number) {
        if (!this.canDrag) return;
        const name = STAGES[this.stage]!;
        let v: number;
        if (name === "landing") {
          v = (x - PANEL.x) / SCALE;
        } else if (name === "ratio") {
          const { left, width } = ratioLine(this.board.ratio);
          v = ((x - left) / width) * 1_000;
        } else {
          const dx = x - ANGLE.x;
          const dy = y - ANGLE.y;
          // 중심 바로 위에서는 방향이 튄다
          if (Math.hypot(dx, dy) < 16) return;
          const cw = (Math.atan2(dy, dx) * 1_800) / Math.PI;
          v = Math.round(this.board.angle.dir === "cw" ? cw : -cw);
          // atan2는 오른쪽이 0이라 왼쪽 기준으로 반 바퀴 옮긴다
          v = (v + 1_800 + 3_600) % 3_600;
        }
        const [min, max] = VALUE_RANGE[this.stage]!;
        this.value = Phaser.Math.Clamp(Math.round(v), min, max);
        this.dirty = true;
      }

      // ── 그리기 ──

      private draw(now: number) {
        this.dirty = false;
        const g = this.g.clear();
        if (this.phase === "ready") return;
        const name = STAGES[this.stage]!;
        const reveal = this.phase === "reveal";
        if (name === "dots") {
          if (this.phase === "show" || reveal) this.drawDots(g);
        } else if (name === "landing") this.drawLanding(g, now, reveal);
        else if (name === "angle") this.drawAngle(g, reveal);
        else this.drawRatio(g, reveal);
      }

      private drawDots(g: Phaser.GameObjects.Graphics) {
        g.fillStyle(COLORS.ink, 1);
        for (const [x, y] of this.board.dots) {
          g.fillCircle(PANEL.x + x * SCALE, PANEL.y + y * SCALE, DOT_R);
        }
      }

      private drawLanding(g: Phaser.GameObjects.Graphics, now: number, reveal: boolean) {
        const l = this.board.landing;
        g.lineStyle(6, COLORS.ink, 1).lineBetween(groundX(0), GROUND_Y, groundX(SIZE), GROUND_Y);
        // 출발점은 늘 보인다
        g.fillStyle(COLORS.soft, 1).fillCircle(groundX(l.from), GROUND_Y, 9);
        const at = (s: number) => {
          const p = ballAt(l, s);
          return { x: groundX(p.x), y: GROUND_Y - p.y * SCALE };
        };
        if (this.phase === "show") {
          const time = SCHEDULE[1]!;
          const fly = (now - time.start - BALL_HOLD_MS) / (time.open - time.start - BALL_HOLD_MS);
          const p = at((Phaser.Math.Clamp(fly, 0, 1) * l.cut) / 100);
          g.fillStyle(COLORS.ink, 1).fillCircle(p.x, p.y, BALL_R);
          return;
        }
        if (reveal) {
          g.fillStyle(COLORS.ink, 1);
          for (let i = 0; i <= 40; i++) {
            const p = at(i / 40);
            g.fillCircle(p.x, p.y, 4);
          }
          g.fillCircle(groundX(l.to), GROUND_Y, BALL_R);
        }
        if (this.value !== null) {
          const x = groundX(this.value);
          this.mine(g).lineBetween(x, GROUND_Y - 90, x, GROUND_Y + 60);
          this.knob(g, x, GROUND_Y + 60);
        }
      }

      private drawAngle(g: Phaser.GameObjects.Graphics, reveal: boolean) {
        const { dir, target } = this.board.angle;
        const { x, y, arm, arc } = ANGLE;
        // 기준선: 왼쪽(9시 방향) 점선
        g.fillStyle(COLORS.soft, 1);
        for (let d = 0; d < arm; d += 22) g.fillRect(x - d - 12, y - 3, 12, 6);
        const tip = (v: number, r: number) => {
          const a = angleRad(v, dir);
          return { x: x + Math.cos(a) * r, y: y + Math.sin(a) * r };
        };
        if (reveal) {
          const p = tip(target * 10, arm);
          this.dashed(g, x, y, p.x, p.y);
        }
        const v = this.value ?? 0;
        if (v > 0) {
          const end = angleRad(v, dir);
          this.mine(g).beginPath();
          g.arc(x, y, arc, Math.PI, end, dir === "ccw").strokePath();
        }
        if (this.value !== null || !reveal) {
          const p = tip(v, arm);
          this.mine(g).lineBetween(x, y, p.x, p.y);
          this.knob(g, p.x, p.y);
        }
        g.fillStyle(COLORS.ink, 1).fillCircle(x, y, 10);
        // 도는 방향 화살표 (아직 안 돌렸을 때)
        if (this.value === null && !reveal) this.turnArrow(g, dir);
      }

      /** 기준선에서 도는 쪽을 가리키는 짧은 화살표 */
      private turnArrow(g: Phaser.GameObjects.Graphics, dir: "cw" | "ccw") {
        const sign = dir === "cw" ? 1 : -1;
        const r = ANGLE.arc + 50;
        const from = Math.PI + 0.12 * sign;
        const to = Math.PI + 0.75 * sign;
        g.lineStyle(6, COLORS.soft, 1).beginPath();
        g.arc(ANGLE.x, ANGLE.y, r, from, to, sign < 0).strokePath();
        const at = (a: number, d: number) => ({
          x: ANGLE.x + Math.cos(a) * d,
          y: ANGLE.y + Math.sin(a) * d,
        });
        const head = at(to + 0.2 * sign, r);
        const a = at(to, r - 16);
        const b = at(to, r + 16);
        g.fillStyle(COLORS.soft, 1).fillTriangle(head.x, head.y, a.x, a.y, b.x, b.y);
      }

      private drawRatio(g: Phaser.GameObjects.Graphics, reveal: boolean) {
        const { left, width } = ratioLine(this.board.ratio);
        const y = RATIO.y;
        g.lineStyle(LINE, COLORS.ink, 1)
          .lineBetween(left, y, left + width, y)
          .lineBetween(left, y - 26, left, y + 26)
          .lineBetween(left + width, y - 26, left + width, y + 26);
        if (reveal) {
          const x = left + (width * this.board.ratio.target) / 100;
          this.dashed(g, x, y - 110, x, y + 30);
        }
        if (this.value !== null || !reveal) {
          // 표시는 왼쪽 끝(0%)에서 출발한다 (Q149)
          const x = left + (width * (this.value ?? 0)) / 1_000;
          this.mine(g)
            .lineBetween(left, y, x, y)
            .lineBetween(x, y - 50, x, y + 80);
          this.knob(g, x, y + 80);
        }
      }

      /** 내 답은 플레이어 색(어두운 쪽) 실선, 정답은 먹색 점선이라 색을 못 가려도 구분된다 */
      private mine(g: Phaser.GameObjects.Graphics) {
        return g.lineStyle(LINE, hex(this.color.shade), 1);
      }

      private knob(g: Phaser.GameObjects.Graphics, x: number, y: number) {
        g.fillStyle(hex(this.color.shade), 1)
          .fillCircle(x, y, 26)
          .fillStyle(hex(this.color.fill), 1)
          .fillCircle(x, y, 19);
      }

      private dashed(
        g: Phaser.GameObjects.Graphics,
        x1: number,
        y1: number,
        x2: number,
        y2: number,
      ) {
        const len = Math.hypot(x2 - x1, y2 - y1);
        const at = (d: number) => ({
          x: x1 + ((x2 - x1) * d) / len,
          y: y1 + ((y2 - y1) * d) / len,
        });
        g.lineStyle(LINE, COLORS.ink, 1);
        for (let d = 0; d < len; d += 24) {
          const a = at(d);
          const b = at(Math.min(len, d + 14));
          g.lineBetween(a.x, a.y, b.x, b.y);
        }
      }

      /** 답을 고를 수 있는 시간. 문제만 보이는 동안에는 가득 차 있고, 공개 중에는 없다 */
      private drawBar(now: number) {
        const g = this.bar.clear();
        if (this.phase === "ready" || this.phase === "reveal") return;
        const { open, close } = SCHEDULE[this.stage]!;
        const left = Phaser.Math.Clamp(close - now, 0, close - open);
        g.fillStyle(COLORS.edge, 1).fillRoundedRect(PANEL.x, BAR.y, PANEL.size, BAR.h, BAR.h / 2);
        const w = (PANEL.size * left) / (close - open);
        if (w < BAR.h) return;
        g.fillStyle(left < HURRY_MS ? COLORS.hurry : COLORS.bar, 1).fillRoundedRect(
          PANEL.x,
          BAR.y,
          w,
          BAR.h,
          BAR.h / 2,
        );
      }

      /** 제출 버튼. 아직 고르지 않았으면 흐리게 */
      private drawButton() {
        const state = !this.canDrag
          ? "hidden"
          : this.value === null
            ? "dim"
            : this.buttonDown
              ? "down"
              : "on";
        if (state === this.drawnButton) return;
        this.drawnButton = state;
        const g = this.button.clear();
        this.buttonText.setVisible(state !== "hidden");
        if (state === "hidden") return;
        const fill = { dim: COLORS.buttonDim, down: COLORS.buttonDown, on: COLORS.button }[state];
        g.fillStyle(fill, state === "dim" ? 0.5 : 1).fillRoundedRect(
          BUTTON.x - BUTTON.w / 2,
          BUTTON.y - BUTTON.h / 2,
          BUTTON.w,
          BUTTON.h,
          24,
        );
        this.buttonText.setAlpha(state === "dim" ? 0.7 : 1);
      }

      private chipX(i: number) {
        const total = STAGES.length * CHIP.w + (STAGES.length - 1) * CHIP.gap;
        return (W - total) / 2 + i * (CHIP.w + CHIP.gap);
      }

      /** 위 네 칸: 공개된 단계는 점수, 지금 단계는 진하게, 나머지는 번호 */
      private drawChips() {
        this.chips.forEach(({ box, label }, i) => {
          const now = i === this.stage;
          const scored = i < this.stage || (now && this.phase === "reveal");
          box
            .clear()
            .fillStyle(now ? COLORS.chipNow : COLORS.chip, 1)
            .fillRoundedRect(this.chipX(i), CHIP.y - CHIP.h / 2, CHIP.w, CHIP.h, 16);
          const points = stageScore(this.board, i, this.play.answers[i]!);
          label
            .setText(scored ? ctx.t("pointsLabel", { value: tenth(points) }) : String(i + 1))
            .setColor(now ? TEXT.on : TEXT.ink);
        });
      }

      private text(x: number, y: number, s: string, px: number, color: string) {
        return this.add
          .text(x, y, s, {
            fontFamily: "sans-serif",
            fontSize: `${px}px`,
            fontStyle: "bold",
            color,
            align: "center",
          })
          .setOrigin(0.5);
      }
    },
};

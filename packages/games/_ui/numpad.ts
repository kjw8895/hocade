// 숫자 입력 공용 UI (입력칸 + 숫자패드). 구구단·큐브세기·눈대중이 쓴다.
// 게임이 아니라 공용 씬 UI라 게임 폴더끼리 import하지 않는 규칙의 예외다 — 각 게임 scene.ts만 import한다
// (Phaser를 쓰므로 rules.ts·manifest.ts에서는 쓰지 않는다, ARCHITECTURE ADR-19).
//
// 키보드 입력은 표준 입력 keys(에지, 누른 순서 그대로)로 받고, 터치는 캔버스 안 버튼으로 받는다.
// number 액션은 터치 UI가 자동 배치되지 않으므로 숫자패드는 씬이 그린다 (ARCHITECTURE §11.3).
import type { NumberKey } from "@hocade/shared";
import { SCENE_UI } from "@hocade/shared";
import Phaser from "phaser";

/** 세로 기준 디자인 해상도 (모든 게임 씬과 같다) */
const W = 720;
const H = 1280;

/** 키보드로 눌렀을 때 버튼이 눌린 것처럼 보이는 시간 */
const FLASH_MS = 90;

/** 제출 뒤 정답·오답을 보여 주는 시간 (SPEC M10-6). 빠르게 풀어도 다음 입력을 가리지 않을 만큼 짧게 */
const RESULT_MS = 400;

const COLORS = {
  panel: SCENE_UI.button.panel,
  panelDim: SCENE_UI.button.panelDim,
  outlineSoft: SCENE_UI.outlineSoft,
  accent: SCENE_UI.accent,
  /** 정답·오답 (캐릭터 팔레트 green·red, packages/shared/palette.ts) */
  correct: 0x3ccf6e,
  wrong: 0xff5a5f,
};

const TEXT = {
  normal: SCENE_UI.text.on,
  dim: SCENE_UI.text.dim,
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

export const KEY_W = 200;
export const KEY_H = 120;
export const KEY_GAP = 20;
const PAD_MARGIN = 40;
const PAD_W = KEY_W * 3 + KEY_GAP * 2;
const PAD_H = KEY_H * PAD_ROWS.length + KEY_GAP * (PAD_ROWS.length - 1);
/** 숫자패드는 화면 아래에 붙인다 (엄지가 닿는 자리) */
export const PAD_TOP = H - PAD_MARGIN - PAD_H;
export const PAD_LEFT = (W - PAD_W) / 2;

export interface NumpadOptions {
  /** 입력할 수 있는 최대 자릿수 */
  maxDigits: number;
  /** 입력칸 (가운데 x·y, 크기) */
  box: { x: number; y: number; w: number; h: number };
  /** 확인(Enter·✓). 입력칸이 비어 있으면 부르지 않는다. 부른 뒤 입력칸은 비워진다 */
  onSubmit(value: number): void;
}

export interface Numpad {
  /** 지금 입력칸의 글자 */
  readonly buffer: string;
  /** 키보드 에지 입력(표준 입력 keys)을 누른 순서대로 처리한다. 버튼도 눌린 것처럼 깜빡인다 */
  handleKeys(keys: readonly NumberKey[]): void;
  /** 프레임마다 부른다. 바뀐 것만 다시 그린다 */
  update(): void;
  /**
   * 방금 낸 답의 정답 여부를 잠깐 보여 준다: 입력칸 테두리가 초록·빨강이 되고 오른쪽에 ✓·✕가 떴다 사라진다
   * (SPEC M10-6). 입력은 막지 않는다
   */
  showResult(correct: boolean): void;
  /** 통째로 보이거나 감춘다 (처음에는 보인다). 감춘 동안 버튼은 눌리지 않는다. 숫자를 한때만 받는 게임용 (눈대중) */
  setVisible(visible: boolean): void;
}

export function createNumpad(scene: Phaser.Scene, opts: NumpadOptions): Numpad {
  const { box: BOX } = opts;
  const keys: PadKey[] = [];
  const zones: Phaser.GameObjects.Zone[] = [];
  let buffer = "";
  /** 마지막으로 그린 입력칸 상태(입력값 + 정답 표시). null이면 아직 한 번도 안 그렸다 (빈 칸도 그려야 한다) */
  let answerDrawn: string | null = null;
  /** 이 시각까지 정답 여부를 보여 준다 */
  let resultUntil = 0;
  let resultCorrect = true;

  const answerBox = scene.add.graphics();
  const answerText = scene.add
    .text(BOX.x, BOX.y, "", {
      fontFamily: "sans-serif",
      fontSize: "92px",
      fontStyle: "bold",
      color: TEXT.normal,
    })
    .setOrigin(0.5);
  /** 정답 ✓ · 오답 ✕. 입력칸 오른쪽 끝에 뜬다 */
  const resultMark = scene.add
    .text(BOX.x + BOX.w / 2 - 70, BOX.y, "", {
      fontFamily: "sans-serif",
      fontSize: "84px",
      fontStyle: "bold",
    })
    .setOrigin(0.5)
    .setVisible(false);

  const pushDigit = (d: number) => {
    if (buffer.length >= opts.maxDigits) return;
    // 0만 덩그러니 쌓이지 않게 한다 ("007" 방지)
    if (buffer === "" && d === 0) return;
    buffer += String(d);
  };

  /** 한 자 지우기. 키보드 Backspace와 ⌫ 버튼이 같은 동작이다 */
  const backspace = () => {
    buffer = buffer.slice(0, -1);
  };

  const submit = () => {
    if (buffer === "") return;
    const value = Number(buffer);
    buffer = "";
    opts.onSubmit(value);
  };

  const press = (key: PadKey) => {
    if (key.kind === "digit") pushDigit(key.digit);
    else if (key.kind === "back") backspace();
    else submit();
  };

  const flash = (match: (k: PadKey) => boolean) => {
    const key = keys.find(match);
    if (key) key.flashUntil = scene.time.now + FLASH_MS;
  };

  const drawAnswerBox = () => {
    const showing = scene.time.now < resultUntil;
    const state = `${buffer}|${showing ? (resultCorrect ? "o" : "x") : "-"}`;
    if (answerDrawn === state) return;
    answerDrawn = state;
    answerText.setText(buffer);
    const outline = showing
      ? resultCorrect
        ? COLORS.correct
        : COLORS.wrong
      : buffer === ""
        ? COLORS.outlineSoft
        : COLORS.accent;
    answerBox
      .clear()
      .fillStyle(COLORS.panelDim)
      .fillRoundedRect(BOX.x - BOX.w / 2, BOX.y - BOX.h / 2, BOX.w, BOX.h, 24)
      .lineStyle(showing ? 8 : 4, outline)
      .strokeRoundedRect(BOX.x - BOX.w / 2, BOX.y - BOX.h / 2, BOX.w, BOX.h, 24);
  };

  const drawPad = () => {
    const now = scene.time.now;
    for (const key of keys) {
      // 확인 버튼은 입력칸이 비면 못 누른다
      key.enabled = key.kind !== "submit" || buffer !== "";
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
  };

  PAD_ROWS.forEach((row, r) => {
    row.forEach((spec, c) => {
      const x = PAD_LEFT + c * (KEY_W + KEY_GAP);
      const y = PAD_TOP + r * (KEY_H + KEY_GAP);
      const box = scene.add.graphics();
      const text = scene.add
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
      keys.push(key);

      const zone = scene.add
        .zone(x, y, KEY_W, KEY_H)
        .setOrigin(0, 0)
        .setInteractive({ useHandCursor: true });
      zones.push(zone);
      zone.on("pointerdown", () => {
        key.down = true;
        press(key);
      });
      zone.on("pointerup", () => (key.down = false));
      zone.on("pointerout", () => (key.down = false));
    });
  });
  drawAnswerBox();
  drawPad();

  return {
    get buffer() {
      return buffer;
    },

    handleKeys(input) {
      // 누른 순서 그대로 처리한다. 한 프레임에 "7 제출 8 제출"이 들어와도 두 번 제출된다
      for (const key of input) {
        if (key.t === "digit") {
          pushDigit(key.d);
          flash((k) => k.kind === "digit" && k.digit === key.d);
        } else if (key.t === "back") {
          backspace();
          flash((k) => k.kind === "back");
        } else {
          flash((k) => k.kind === "submit");
          submit();
        }
      }
    },

    update() {
      drawAnswerBox();
      drawPad();
    },

    showResult(correct) {
      resultCorrect = correct;
      resultUntil = scene.time.now + RESULT_MS;
      const color = `#${(correct ? COLORS.correct : COLORS.wrong).toString(16).padStart(6, "0")}`;
      scene.tweens.killTweensOf(resultMark);
      resultMark
        .setText(correct ? "✓" : "✕")
        .setColor(color)
        .setAlpha(1)
        .setScale(0.7)
        .setVisible(true);
      scene.tweens.add({ targets: resultMark, scale: 1, duration: 120, ease: "Back.easeOut" });
      scene.tweens.add({
        targets: resultMark,
        alpha: 0,
        delay: RESULT_MS * 0.5,
        duration: RESULT_MS * 0.5,
      });
      drawAnswerBox();
    },

    setVisible(visible) {
      answerBox.setVisible(visible);
      answerText.setVisible(visible);
      if (!visible) resultMark.setVisible(false);
      for (const key of keys) {
        key.box.setVisible(visible);
        key.text.setVisible(visible);
        if (!visible) key.down = false;
      }
      for (const zone of zones) {
        if (visible) zone.setInteractive({ useHandCursor: true });
        else zone.disableInteractive();
      }
    },
  };
}

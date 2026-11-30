// 2D 아트 공용 팔레트 (docs/ART.md). PlayerSlot.index(0~11)로 캐릭터 색을 고른다.
// 순서는 인원이 적을 때 서로 잘 구분되도록 색상환에서 멀리 떨어진 색부터 둔다.

export interface PlayerColor {
  name: string;
  /** 몸통 */
  fill: string;
  /** 어두운 면·테두리 안쪽 */
  shade: string;
}

export const PLAYER_COLORS: readonly PlayerColor[] = [
  { name: "red", fill: "#ff5a5f", shade: "#c23b40" },
  { name: "blue", fill: "#3d8bff", shade: "#2a62b8" },
  { name: "yellow", fill: "#ffc93c", shade: "#c7921b" },
  { name: "green", fill: "#3ccf6e", shade: "#26934c" },
  { name: "purple", fill: "#9b6bff", shade: "#6c45c2" },
  { name: "orange", fill: "#ff8a3d", shade: "#c46020" },
  { name: "cyan", fill: "#2ed3d3", shade: "#1c9595" },
  { name: "pink", fill: "#ff6fb5", shade: "#c24585" },
  { name: "lime", fill: "#a6e22e", shade: "#77a81a" },
  { name: "navy", fill: "#4b5bd6", shade: "#323e9c" },
  { name: "brown", fill: "#b07a4f", shade: "#7d5333" },
  { name: "gray", fill: "#9aa5b1", shade: "#6b7682" },
];

/** 캐릭터 외 공통 색 */
export const STICKER = {
  /** 흰 스티커 테두리 (SPEC Q26) */
  rim: "#ffffff",
  /** 먹색 외곽선: 가위바위보 손 그림의 외곽선 색. 원 배지 안 캐릭터(편 가르기)에 쓴다 */
  ink: "#38201c",
  /** 어두운 외곽선: 여의봉·스턴 별 같은 소품에 쓴다 */
  outline: "#1f2433",
  /** 바닥 그림자 */
  shadow: "rgba(31, 36, 51, 0.25)",
  /** 여의봉 */
  staff: "#e8b030",
  staffShade: "#a87a14",
  /** 허수아비 */
  dummy: "#e9d8b4",
  dummyShade: "#b9a47a",
} as const;

/**
 * 씬·터치 UI 공용 색 (docs/ART.md "무대 색", SPEC Q50).
 *
 * **무대 배경과 버튼은 반드시 여기서 고른다.** 새 색이 필요하면 여기에 더해야 하고,
 * 더하는 순간 palette.test.ts가 모든 배경 × 버튼 대비를 검사한다 (M5-22).
 * 터치 오버레이(React)는 같은 값을 globals.css의 --color-key로 갖는다.
 */
export const SCENE_UI = {
  bg: {
    /** 밝은 무대 (10초세기·편 가르기·큐브 세기·만국기·순서대로 콕) */
    light: 0xe8e2d2,
    /** 어두운 무대 (구구단·여의봉 무대 밖) */
    dark: 0x2f3647,
  },
  button: {
    /** 평상시 버튼·패널 바탕 */
    panel: 0x3f4860,
    /** 눌린 버튼 */
    panelDown: 0x535e7c,
    /** 못 누르는 버튼 */
    panelDim: 0x353d52,
  },
  /** 빈 입력칸 테두리. 바탕에 묻히지 않게 panel보다 한 단계 밝다 */
  outlineSoft: 0x6b7490,
  /** 강조 (여의봉과 같은 금색): 입력칸 테두리, 누른 숫자 키 */
  accent: 0xe8b030,
  /**
   * 화면에 겹치는 조작부(조이스틱·A·B 버튼)를 무대 밝기에 맞춘 색 (M5-25, manifest.stage).
   * 씬이 그리는 입력 UI(숫자패드)와 달리 무대 위에 떠 있으므로 무대에 녹아들어야 한다 —
   * 어두운 조작부를 크림 무대에 올리면 구멍처럼 뚫려 보인다.
   * well은 조이스틱 바깥 홈, pad는 버튼면, on은 그 위 글자.
   */
  overlay: {
    light: { pad: 0xfbf8f0, well: 0xd8d1bd, on: "#3f4860" },
    dark: { pad: 0x3f4860, well: 0x262c3b, on: "#ffffff" },
  },
  text: {
    /** 버튼 위 글자 */
    on: "#ffffff",
    /** 못 누르는 버튼 위 글자 */
    dim: "#7f8aa3",
  },
} as const;

/** 0xRRGGBB 또는 "#rrggbb" → WCAG 상대 휘도 */
function luminance(color: number | string): number {
  const n = typeof color === "string" ? Number.parseInt(color.replace("#", ""), 16) : color;
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}

/**
 * 두 색의 WCAG 대비비 (1~21). 입력 UI가 바탕에 묻히지 않는지 검사하는 데 쓴다.
 * 색 순서는 상관없다.
 */
export function contrastRatio(a: number | string, b: number | string): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

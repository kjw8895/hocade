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

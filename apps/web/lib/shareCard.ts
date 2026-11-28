// 결과 공유 (M3-7): 최종 순위를 그림 한 장과 글 한 덩이로 만든다.
// 그림은 Canvas 2D로 직접 그린다 — 화면 레이아웃과 분리돼 비율을 자유롭게 잡을 수 있고 의존성이 늘지 않는다.
// 계산(buildShareCard·shareText)은 순수 함수라 단위 테스트가 DOM 없이 돈다.
import { PLAYER_COLORS, type RankEntry, type RoomView } from "@hocade/shared";

/** 카카오톡·슬랙 타임라인에서 잘리지 않는 세로 비율 */
export const CARD_W = 1080;
export const CARD_H = 1350;

export interface ShareRow {
  rank: number;
  nickname: string;
  /** 이미 글로 바꾼 값 ("9점") */
  value: string;
  color: string;
}

export interface ShareCard {
  title: string;
  subtitle: string;
  rows: ShareRow[];
  code: string;
  link: string;
}

/**
 * 순위표 → 카드 줄. 방에 없는 사람(중간에 나간 사람)도 순위표에 있으면 넣는다.
 * 1인 경기처럼 줄의 뜻이 다를 때는 이 함수를 쓰지 않고 직접 만든다
 */
export function rankingRows(
  view: RoomView,
  ranking: readonly RankEntry[],
  format: (value: number) => string,
  /** 방에 없는 사람에게 붙일 이름 (messages의 results.leftPlayer) */
  leftLabel: string,
): ShareRow[] {
  return ranking.map((e) => {
    const player = view.players.find((p) => p.id === e.playerId);
    return {
      rank: e.rank,
      nickname: player?.nickname ?? leftLabel,
      value: format(e.value),
      color: PLAYER_COLORS[player?.index ?? 11]?.fill ?? "#9aa5b1",
    };
  });
}

export function buildShareCard(args: {
  title: string;
  /** 제목 아래 줄 ("3라운드"). 글은 화면이 만든다 */
  subtitle: string;
  rows: ShareRow[];
  code: string;
  origin: string;
}): ShareCard {
  return {
    title: args.title,
    subtitle: args.subtitle,
    rows: args.rows,
    code: args.code,
    link: `${args.origin}/${args.code}`,
  };
}

/** 메신저에 그대로 붙여넣을 글. 마지막 줄은 방 링크라 받는 사람이 바로 들어올 수 있다 */
export function shareText(card: ShareCard): string {
  const lines = card.rows.map((r) => `${r.rank}. ${r.nickname} ${r.value}`);
  return [`hocade ${card.title} (${card.subtitle})`, ...lines, card.link].join("\n");
}

// ── 그리기 (DOM) ────────────────────────────────────────

/** globals.css의 토큰을 그대로 쓴다. 읽을 수 없으면(테스트 등) 같은 값으로 대체 */
function token(name: string, fallback: string): string {
  if (typeof document === "undefined") return fallback;
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

export function drawShareCard(card: ShareCard): HTMLCanvasElement {
  const ink = token("--color-ink", "#1b1e2a");
  const ground = token("--color-ground", "#262a3a");
  const groundUp = token("--color-ground-up", "#343a52");
  const chalk = token("--color-chalk", "#ffffff");
  const chalkDim = token("--color-chalk-dim", "#a8aec4");

  const canvas = document.createElement("canvas");
  canvas.width = CARD_W;
  canvas.height = CARD_H;
  const g = canvas.getContext("2d")!;
  const sans = `system-ui, -apple-system, "Segoe UI", sans-serif`;

  g.fillStyle = ground;
  g.fillRect(0, 0, CARD_W, CARD_H);

  // 머리말
  g.textAlign = "center";
  g.fillStyle = chalkDim;
  g.font = `600 44px ${sans}`;
  g.fillText("hocade", CARD_W / 2, 118);
  g.fillStyle = chalk;
  g.font = `700 92px ${sans}`;
  g.fillText(card.title, CARD_W / 2, 232);
  g.fillStyle = chalkDim;
  g.font = `400 40px ${sans}`;
  g.fillText(card.subtitle, CARD_W / 2, 296);

  // 순위 줄: 인원이 많으면 줄 높이를 줄여 12명까지 들어간다
  const top = 360;
  const bottom = CARD_H - 190;
  const gap = 16;
  const n = Math.max(1, card.rows.length);
  const rowH = Math.min(112, (bottom - top - gap * (n - 1)) / n);
  // 인원이 적으면 줄이 위로 쏠려 아래가 크게 빈다 → 묶음을 세로 가운데에 둔다
  const blockH = rowH * n + gap * (n - 1);
  const startY = top + Math.max(0, (bottom - top - blockH) / 2);
  const left = 90;
  const width = CARD_W - left * 2;

  g.textAlign = "left";
  card.rows.forEach((row, i) => {
    const y = startY + i * (rowH + gap);
    roundRect(g, left, y, width, rowH, 28);
    g.fillStyle = groundUp;
    g.fill();

    const mid = y + rowH / 2;
    g.fillStyle = chalkDim;
    g.font = `700 ${Math.round(rowH * 0.42)}px ${sans}`;
    g.textBaseline = "middle";
    g.fillText(String(row.rank), left + 36, mid);

    g.beginPath();
    g.arc(left + 118, mid, Math.round(rowH * 0.14), 0, Math.PI * 2);
    g.fillStyle = row.color;
    g.fill();
    g.lineWidth = 4;
    g.strokeStyle = ink;
    g.stroke();

    g.fillStyle = chalk;
    g.font = `600 ${Math.round(rowH * 0.4)}px ${sans}`;
    g.fillText(clip(g, row.nickname, width - 360), left + 162, mid);

    g.textAlign = "right";
    g.font = `700 ${Math.round(rowH * 0.4)}px ${sans}`;
    g.fillText(row.value, left + width - 36, mid);
    g.textAlign = "left";
  });

  // 꼬리말: 방 링크
  g.textAlign = "center";
  g.textBaseline = "alphabetic";
  g.fillStyle = chalkDim;
  g.font = `400 36px ${sans}`;
  g.fillText(card.link, CARD_W / 2, CARD_H - 86);

  return canvas;
}

/** 닉네임이 칸을 넘으면 끝을 … 로 줄인다 */
function clip(g: CanvasRenderingContext2D, text: string, max: number): string {
  if (g.measureText(text).width <= max) return text;
  let out = text;
  while (out.length > 1 && g.measureText(`${out}…`).width > max) out = out.slice(0, -1);
  return `${out}…`;
}

function roundRect(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  g.beginPath();
  g.roundRect(x, y, w, h, r);
}

export function cardBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
}

/** 공유 시트를 쓸 수 있으면 쓰고(모바일), 아니면 파일로 내려받는다 */
export type ShareResult = "shared" | "downloaded" | "failed";

export async function shareCardImage(card: ShareCard): Promise<ShareResult> {
  const blob = await cardBlob(drawShareCard(card));
  if (!blob) return "failed";
  const file = new File([blob], `hocade-${card.code}.png`, { type: "image/png" });

  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], text: shareText(card) });
      return "shared";
    } catch {
      // 사용자가 공유 시트를 닫았거나 실패 → 저장으로 넘어간다
    }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = file.name;
  a.click();
  URL.revokeObjectURL(url);
  return "downloaded";
}

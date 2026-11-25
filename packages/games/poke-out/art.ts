// 여의봉 게임 임시 아트 (SPEC Q22, docs/ART.md). SVG 시트 1장 + Phaser 아틀라스(JSON hash)를 코드로 만든다.
// 결과 파일은 assets/에 커밋하고, art.test.ts가 이 함수의 출력과 같은지 확인한다.
// 다시 만들기: UPDATE_ATLAS=1 pnpm --filter @hocade/games test
import { PLAYER_COLORS, STICKER } from "@hocade/shared";

/** 1 무대 단위 = 120px (캐릭터 반지름 0.4 → 48px). 화면 배율은 씬이 정한다 */
export const PX_PER_UNIT = 120;

interface Frame {
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  svg: string;
}

const BODY = 112; // 캐릭터 프레임 한 변
const R_OUTLINE = 52;
const R_RIM = 48;
const R_BODY = 41;

function sticker(fill: string, shade: string, face: string): string {
  const c = BODY / 2;
  return [
    `<circle cx="${c}" cy="${c}" r="${R_OUTLINE}" fill="${STICKER.outline}"/>`,
    `<circle cx="${c}" cy="${c}" r="${R_RIM}" fill="${STICKER.rim}"/>`,
    `<circle cx="${c}" cy="${c}" r="${R_BODY}" fill="${shade}"/>`,
    `<circle cx="${c - 3}" cy="${c - 4}" r="${R_BODY - 4}" fill="${fill}"/>`,
    `<ellipse cx="${c - 16}" cy="${c - 20}" rx="11" ry="7" fill="#ffffff" opacity="0.55" transform="rotate(-30 ${c - 16} ${c - 20})"/>`,
    face,
  ].join("");
}

/** 기본 방향은 오른쪽(+x). 씬이 바라보는 방향으로 회전한다 */
function eyes(): string {
  const c = BODY / 2;
  return [
    `<ellipse cx="${c + 18}" cy="${c - 11}" rx="6" ry="8" fill="${STICKER.outline}"/>`,
    `<ellipse cx="${c + 18}" cy="${c + 11}" rx="6" ry="8" fill="${STICKER.outline}"/>`,
    `<circle cx="${c + 20}" cy="${c - 14}" r="2.2" fill="#ffffff"/>`,
    `<circle cx="${c + 20}" cy="${c + 8}" r="2.2" fill="#ffffff"/>`,
  ].join("");
}

function xEyes(): string {
  const c = BODY / 2;
  const x = (cx: number, cy: number) =>
    `<path d="M${cx - 5} ${cy - 5} L${cx + 5} ${cy + 5} M${cx + 5} ${cy - 5} L${cx - 5} ${cy + 5}" stroke="${STICKER.outline}" stroke-width="4" stroke-linecap="round"/>`;
  const stitch = `<path d="M${c - 22} ${c + 4} L${c - 8} ${c + 4} M${c - 19} ${c - 1} L${c - 19} ${c + 9} M${c - 12} ${c - 1} L${c - 12} ${c + 9}" stroke="${STICKER.dummyShade}" stroke-width="3" stroke-linecap="round"/>`;
  return x(c + 18, c - 11) + x(c + 18, c + 11) + stitch;
}

function staff(w: number, h: number): string {
  const r = h / 2;
  return [
    `<rect x="0" y="0" width="${w}" height="${h}" rx="${r}" fill="${STICKER.outline}"/>`,
    `<rect x="3" y="3" width="${w - 6}" height="${h - 6}" rx="${r - 3}" fill="${STICKER.staffShade}"/>`,
    `<rect x="3" y="3" width="${w - 6}" height="${h - 10}" rx="${r - 5}" fill="${STICKER.staff}"/>`,
    `<rect x="${w - 22}" y="3" width="8" height="${h - 6}" fill="#c0392b"/>`,
    `<rect x="14" y="3" width="8" height="${h - 6}" fill="#c0392b"/>`,
  ].join("");
}

function star(cx: number, cy: number, r: number): string {
  const pts = Array.from({ length: 10 }, (_, i) => {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 === 0 ? r : r * 0.45;
    return `${(cx + rr * Math.cos(a)).toFixed(2)},${(cy + rr * Math.sin(a)).toFixed(2)}`;
  });
  return `<polygon points="${pts.join(" ")}" fill="#ffd93b" stroke="${STICKER.outline}" stroke-width="2.5" stroke-linejoin="round"/>`;
}

export function buildAtlas(): { svg: string; json: string } {
  const frames: Frame[] = [];
  const perRow = 6;
  PLAYER_COLORS.forEach((color, i) => {
    frames.push({
      name: `body-${i}`,
      x: (i % perRow) * BODY,
      y: Math.floor(i / perRow) * BODY,
      w: BODY,
      h: BODY,
      svg: sticker(color.fill, color.shade, eyes()),
    });
  });
  const row3 = 2 * BODY;
  frames.push({
    name: "dummy",
    x: 0,
    y: row3,
    w: BODY,
    h: BODY,
    svg: sticker(STICKER.dummy, STICKER.dummyShade, xEyes()),
  });
  frames.push({
    name: "shadow",
    x: BODY,
    y: row3,
    w: BODY,
    h: 40,
    svg: `<ellipse cx="${BODY / 2}" cy="20" rx="${R_OUTLINE}" ry="16" fill="${STICKER.shadow}"/>`,
  });
  frames.push({
    name: "stun",
    x: BODY,
    y: row3 + 48,
    w: 96,
    h: 40,
    svg: star(18, 22, 14) + star(48, 16, 12) + star(78, 22, 14),
  });
  // 여의봉: 길이 2 단위 = 240px. 씬이 늘어나는 정도에 맞춰 가로로 자른다
  const staffW = 2 * PX_PER_UNIT;
  frames.push({
    name: "staff",
    x: 0,
    y: row3 + BODY,
    w: staffW,
    h: 24,
    svg: staff(staffW, 24),
  });

  const width = perRow * BODY;
  const height = row3 + BODY + 24;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    frames.map((f) => `<g transform="translate(${f.x} ${f.y})">${f.svg}</g>`).join("") +
    `</svg>\n`;

  const json = {
    frames: Object.fromEntries(
      frames.map((f) => [
        f.name,
        {
          frame: { x: f.x, y: f.y, w: f.w, h: f.h },
          rotated: false,
          trimmed: false,
          spriteSourceSize: { x: 0, y: 0, w: f.w, h: f.h },
          sourceSize: { w: f.w, h: f.h },
        },
      ]),
    ),
    meta: { image: "atlas.svg", size: { w: width, h: height }, scale: "1" },
  };
  return { svg, json: JSON.stringify(json, null, 2) + "\n" };
}

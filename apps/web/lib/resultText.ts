// 라운드·최종 결과의 값 글 (components/room/Results.tsx, 데모 페이지, 공유 카드)
import { games, texts } from "@hocade/games";
import type { GameManifest } from "@hocade/shared";
import { DEFAULT_LOCALE, type Locale } from "./i18n/locale";

/** 단위 문구 (messages의 value 묶음). 화면은 useValueText()로 만든다 */
export interface ValueText {
  points(value: number): string;
  seconds(value: string): string;
  labeled(label: string, value: string): string;
  /** 기록이 없을 때 (게임 문구 noRecordLabel이 없으면) */
  noRecord(): string;
  /** 탈락 (SPEC Q94) */
  eliminated(): string;
}

/**
 * 순위표 한 줄을 게임에 맞는 글로 바꾼다. main은 큰 글씨, sub는 곁들이는 글.
 * - manifest.scoring.metric이 points면 점수(게임 문구 pointsLabel이 있으면 그 단위, 땅따먹기 "12칸". scoring.decimals가 있으면
 *   그만큼 소수 자리, 원 그리기 "87.3%"), number면 숫자 그대로(눈치 숫자가 고른 숫자),
 *   survival이면 ms라 0.1초, time이면 1/100초 (10초세기. scoring.decimals가 있으면 그 자리, 그린라이트 "0.287초").
 *   points에 record가 있으면 그 점수에 닿은 시각을 1/100초로 sub에 붙인다 (다른 색 한 칸 "12점 · 21.34초")
 * - record(순위와 함께 보여 줄 기록)가 있으면 기록이 main, 순위를 정한 value가 sub다.
 *   value 이름은 게임 문구의 valueLabel(10초세기: "오차")을 붙인다
 */
export function describeValue(
  gameId: string | null,
  value: number,
  record: number | undefined,
  t: ValueText,
  lang: Locale = DEFAULT_LOCALE,
): { main: string; sub?: string } {
  const scoring: GameManifest["scoring"] | undefined = gameId
    ? games[gameId as keyof typeof games]?.manifest.scoring
    : undefined;
  const metric = gameId ? scoring?.metric : "points";
  const decimals = scoring?.decimals;
  // time은 1/100초가 기본, scoring.decimals가 있으면 그 자리 (그린라이트 "0.287초", SPEC Q136)
  const sec = (ms: number, digits = metric === "time" ? (decimals ?? 2) : 1) =>
    t.seconds((ms / 1000).toFixed(digits));
  if (metric === "points" || metric === undefined) {
    // 소수 자리가 있으면 정수 value를 나눠 보여 준다 (원 그리기: 873 → "87.3", SPEC Q135)
    const shown = decimals ? (value / 10 ** decimals).toFixed(decimals) : String(value);
    // 게임 문구 pointsLabel이 있으면 "점" 대신 그 단위로 (땅따먹기: "12칸", SPEC M5-86)
    const unit = gameText(gameId, lang)?.pointsLabel;
    const main = unit ? unit.replace("{value}", shown) : t.points(Number(shown));
    // 점수에 기록(그 점수에 닿은 시각)이 붙으면 sub로 보인다 (다른 색 한 칸: "12점 · 21.34초", SPEC M5-65)
    return record === undefined ? { main } : { main, sub: sec(record, 2) };
  }
  if (metric === "number") return { main: String(record ?? value) };
  const label = gameText(gameId, lang)?.valueLabel;
  const labeled = label ? t.labeled(label, sec(value)) : sec(value);
  return record === undefined ? { main: labeled } : { main: sec(record), sub: labeled };
}

/** 순위표 한 줄 중 값 글에 쓰는 부분 */
type EntryValue = { value: number; record?: number; noRecord?: true; eliminated?: true };

/**
 * 순위표 한 줄의 값 글. `noRecord`(못 끝냄)면 여럿일 때는 빈 글(순위만), 혼자일 때는 게임 문구
 * noRecordLabel(인내의 계단: "시간 안에 못 올랐어요") 또는 "기록 없음" (SPEC M5-31).
 * `eliminated`(탈락)면 기록이 main, "탈락"이 sub이고 기록이 없으면(안 멈춤) "탈락"만. 혼자여도 같다 (SPEC Q94).
 * 게임 문구가 있으면 "탈락" 대신 쓴다: 기록이 있으면 eliminatedLabel(눈치 숫자: "7 · 겹침"),
 * 기록이 없으면 noPlayLabel(눈치 숫자: "고르지 않음")
 */
export function describeEntry(
  gameId: string | null,
  entry: EntryValue | undefined,
  t: ValueText,
  lang: Locale = DEFAULT_LOCALE,
  solo = false,
): { main: string; sub?: string } {
  if (entry?.noRecord) {
    if (!solo) return { main: "" };
    const label = gameText(gameId, lang)?.noRecordLabel;
    return { main: label ?? t.noRecord() };
  }
  if (entry?.eliminated) {
    const text = gameText(gameId, lang);
    if (entry.record === undefined) return { main: text?.noPlayLabel ?? t.eliminated() };
    // record가 있으면 describeValue의 main이 기록 글이다 ("10.23초")
    return {
      main: describeValue(gameId, entry.value, entry.record, t, lang).main,
      sub: text?.eliminatedLabel ?? t.eliminated(),
    };
  }
  return describeValue(gameId, entry?.value ?? 0, entry?.record, t, lang);
}

/** describeEntry를 한 줄로 */
export function formatEntry(
  gameId: string | null,
  entry: EntryValue | undefined,
  t: ValueText,
  lang?: Locale,
  solo = false,
): string {
  const { main, sub } = describeEntry(gameId, entry, t, lang, solo);
  return sub ? `${main} · ${sub}` : main;
}

/** 게임 문구 (없으면 undefined) */
function gameText(gameId: string | null, lang: Locale): Record<string, string> | undefined {
  const entry = texts[gameId as keyof typeof texts] as
    Partial<Record<Locale, Record<string, string>>> | undefined;
  return entry?.[lang] ?? entry?.[DEFAULT_LOCALE];
}

/** describeValue를 한 줄로 ("9.77초 · 오차 0.23초") */
export function formatValue(
  gameId: string | null,
  value: number,
  record: number | undefined,
  t: ValueText,
  lang?: Locale,
): string {
  const { main, sub } = describeValue(gameId, value, record, t, lang);
  return sub ? `${main} · ${sub}` : main;
}

// 라운드·최종 결과의 값 글 (components/room/Results.tsx, 데모 페이지, 공유 카드)
import { games, texts } from "@hocade/games";
import { DEFAULT_LOCALE, type Locale } from "./i18n/locale";

/** 단위 문구 (messages의 value 묶음). 화면은 useValueText()로 만든다 */
export interface ValueText {
  points(value: number): string;
  seconds(value: string): string;
  labeled(label: string, value: string): string;
  /** 기록이 없을 때 (게임 문구 noRecordLabel이 없으면) */
  noRecord(): string;
}

/**
 * 순위표 한 줄을 게임에 맞는 글로 바꾼다. main은 큰 글씨, sub는 곁들이는 글.
 * - manifest.scoring.metric이 points면 점수, survival이면 ms라 0.1초, time이면 1/100초 (10초세기)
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
  const metric = gameId ? games[gameId as keyof typeof games]?.manifest.scoring.metric : "points";
  if (metric === "points" || metric === undefined) return { main: t.points(value) };
  const sec = (ms: number) => t.seconds((ms / 1000).toFixed(metric === "time" ? 2 : 1));
  const label = gameText(gameId, lang)?.valueLabel;
  const labeled = label ? t.labeled(label, sec(value)) : sec(value);
  return record === undefined ? { main: labeled } : { main: sec(record), sub: labeled };
}

/**
 * 순위표 한 줄의 값 글. `noRecord`(못 끝냄)면 여럿일 때는 빈 글(순위만), 혼자일 때는 게임 문구
 * noRecordLabel(인내의 계단: "시간 안에 못 올랐어요") 또는 "기록 없음" (SPEC M5-31)
 */
export function describeEntry(
  gameId: string | null,
  entry: { value: number; record?: number; noRecord?: true } | undefined,
  t: ValueText,
  lang: Locale = DEFAULT_LOCALE,
  solo = false,
): { main: string; sub?: string } {
  if (entry?.noRecord) {
    if (!solo) return { main: "" };
    const label = gameText(gameId, lang)?.noRecordLabel;
    return { main: label ?? t.noRecord() };
  }
  return describeValue(gameId, entry?.value ?? 0, entry?.record, t, lang);
}

/** describeEntry를 한 줄로 */
export function formatEntry(
  gameId: string | null,
  entry: { value: number; record?: number; noRecord?: true } | undefined,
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

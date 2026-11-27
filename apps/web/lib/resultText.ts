// 라운드·최종 결과의 값 글 (components/room/Results.tsx, 데모 페이지, 공유 카드)
import { games, texts } from "@hocade/games";

/**
 * 순위표 한 줄을 게임에 맞는 글로 바꾼다. main은 큰 글씨, sub는 곁들이는 글.
 * - manifest.scoring.metric이 points면 점수, survival이면 ms라 0.1초, time이면 1/100초 (10초세기)
 * - record(순위와 함께 보여 줄 기록)가 있으면 기록이 main, 순위를 정한 value가 sub다.
 *   value 이름은 게임 문구의 valueLabel(10초세기: "오차")을 붙인다
 */
export function describeValue(
  gameId: string | null,
  value: number,
  record?: number,
): { main: string; sub?: string } {
  const metric = gameId ? games[gameId as keyof typeof games]?.manifest.scoring.metric : "points";
  if (metric === "points" || metric === undefined) return { main: `${value}점` };
  const sec = (ms: number) => `${(ms / 1000).toFixed(metric === "time" ? 2 : 1)}초`;
  const label = (texts[gameId as keyof typeof texts]?.ko as { valueLabel?: string } | undefined)
    ?.valueLabel;
  const labeled = label ? `${label} ${sec(value)}` : sec(value);
  return record === undefined ? { main: labeled } : { main: sec(record), sub: labeled };
}

/** describeValue를 한 줄로 ("9.77초 · 오차 0.23초") */
export function formatValue(gameId: string | null, value: number, record?: number): string {
  const { main, sub } = describeValue(gameId, value, record);
  return sub ? `${main} · ${sub}` : main;
}

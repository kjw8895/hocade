import { texts } from "@hocade/games";
import { DAILY_DIFFICULTY, DAILY_DURATION_SEC, DAILY_GAMES } from "@hocade/games/daily";
import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { publicGameIds } from "../../lib/gameInfo";
import type { Locale } from "../../lib/i18n/locale";

/**
 * 오늘의 도전 소개 (SPEC M10-51, Q145). 빌드 때 그려져 정적 HTML에 들어간다.
 * 오늘 화면(`DailyPlay`)은 `/api/daily`를 받은 뒤에야 그려지므로, 이 글이 없으면 검색엔진이 받는 본문이 비어 있다.
 * 오늘 어떤 게임인지는 날마다 바뀌어 여기 넣지 않는다. 시간·난이도·순환 게임은 상수에서 가져와 문구와 동작이 어긋나지 않게 한다.
 * 소개 페이지가 있는 게임(방에서도 하는 게임)에만 링크를 건다
 */
export async function DailyAbout({ lang }: { lang: Locale }) {
  const t = await getTranslations({ locale: lang, namespace: "daily.about" });
  const tGames = await getTranslations({ locale: lang, namespace: "games" });
  const tDifficulty = await getTranslations({ locale: lang, namespace: "difficulty" });
  const tGameAbout = await getTranslations({ locale: lang, namespace: "gameAbout" });
  const rules = t.raw("rules") as string[];
  const withPage = new Set(publicGameIds());

  return (
    <section
      className="border-ink mx-auto flex w-full max-w-2xl flex-col gap-4 border-t-2 px-6 pt-6 text-sm"
      data-testid="daily-about"
    >
      <h2 className="text-lg font-bold">{t("heading")}</h2>
      <p className="text-chalk-dim">{t("intro", { difficulty: tDifficulty(DAILY_DIFFICULTY) })}</p>

      <div className="flex flex-col gap-2">
        <h3 className="font-bold">{tGames("rules")}</h3>
        <ul className="text-chalk-dim flex list-disc flex-col gap-1.5 pl-5">
          <li>{t("limit", { min: DAILY_DURATION_SEC / 60 })}</li>
          {rules.map((rule) => (
            <li key={rule}>{rule}</li>
          ))}
        </ul>
      </div>

      <div className="flex flex-col gap-2">
        <h3 className="font-bold">{t("gamesHeading")}</h3>
        <p className="text-chalk-dim">{t("gamesNote")}</p>
        <ol className="flex flex-col gap-2">
          {DAILY_GAMES.map((id, i) => (
            <li
              key={id}
              className="bg-ground-up border-ink flex flex-col gap-0.5 rounded-xl border-2 px-3 py-2"
            >
              <span className="font-bold">
                {i + 1}. {texts[id][lang].name}
              </span>
              <span className="text-chalk-dim">{tGameAbout(`${id}.summary`)}</span>
              {withPage.has(id) && (
                <Link className="text-chalk-dim self-start underline" href={`/${lang}/games/${id}`}>
                  {t("rulesLink")}
                </Link>
              )}
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

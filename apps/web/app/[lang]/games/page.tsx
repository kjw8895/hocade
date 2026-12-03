import { texts } from "@hocade/games";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import Image from "next/image";
import Link from "next/link";
import { Footer } from "../../../components/Footer";
import { UseCaseLinks } from "../../../components/UseCaseLinks";
import { gameFacts, gameShotSrc, manifestOf, publicGameIds } from "../../../lib/gameInfo";
import type { Locale } from "../../../lib/i18n/locale";
import { gameIconSrc } from "../../../lib/lobby";
import { pageMetadata } from "../../../lib/seo";
import sizes from "../../../public/games/sizes.json";

// 게임 목록 (M6-4). 검색으로 들어온 사람이 처음 보는 페이지이자, 게임 소개 페이지로 가는 내부 링크다.
// 모바일(640px 미만)은 한 줄에 게임 하나인 아이콘 목록(로비 아이콘·이름·한 줄 소개)이라 게임이 늘어도
// 목록이 천천히 길어진다 (M10-30, M10-12의 2열 썸네일 격자를 바꿈). 게임 화면 그림은 소개 페이지에서 본다.
// 넓은 화면은 2열 격자에 3:4 썸네일과 소개 전체

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string }>;
}): Promise<Metadata> {
  const { lang } = await params;
  const t = await getTranslations({ locale: lang, namespace: "games" });
  return pageMetadata({
    lang,
    path: "/games",
    title: `${t("title")} · hocade`,
    description: t("subtitle"),
  });
}

export default async function GamesPage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  setRequestLocale(lang);
  const t = await getTranslations("games");
  const tCommon = await getTranslations("common");
  const about = await getTranslations("gameAbout");
  const ids = publicGameIds();

  return (
    <main className="mx-auto flex min-h-dvh max-w-3xl flex-col gap-8 p-6" data-page="games">
      <Link className="text-chalk-dim self-start text-sm underline" href={`/${lang}`}>
        ← {tCommon("home")}
      </Link>

      <header className="flex flex-col gap-2 text-center">
        <h1 className="text-3xl font-bold">{t("title")}</h1>
        <p className="text-chalk-dim">{t("subtitle")}</p>
      </header>

      <ul className="flex flex-col gap-2 sm:grid sm:grid-cols-2 sm:gap-4">
        {ids.map((id) => {
          const name = texts[id as keyof typeof texts][lang as Locale].name;
          const facts = gameFacts(manifestOf(id)!);
          const [w, h] = sizes[id as keyof typeof sizes];
          return (
            <li key={id}>
              <Link
                className="bg-ground-up border-ink flex h-full items-center gap-3 overflow-hidden rounded-2xl border-[3px] px-3 py-2 shadow-[0_4px_0_var(--color-ink)] sm:flex-col sm:items-stretch sm:gap-0 sm:p-0"
                href={`/${lang}/games/${id}`}
                data-game={id}
              >
                {/* 모바일: 로비와 같은 선 그림 아이콘 */}
                <Image
                  className="size-12 shrink-0 sm:hidden"
                  src={gameIconSrc(id)}
                  alt=""
                  width={48}
                  height={48}
                />
                <Image
                  // 넓은 화면만. 세로 캔버스(9:16)와 가로 캔버스가 섞여 있다. 잘라내지 않고 전체를 보여 준다
                  className="bg-ground-deep border-ink hidden aspect-[3/4] w-full border-b-[3px] object-contain sm:block"
                  src={gameShotSrc(id, lang as Locale)}
                  alt={t("screenshot", { name })}
                  width={w}
                  height={h}
                />
                {/* 모바일은 이름과 인원·시간을 한 줄에 둬 줄을 낮춘다. 넓은 화면은 이름, 소개, 인원·시간 순 */}
                <div className="grid min-w-0 flex-1 grid-cols-[1fr_auto] items-baseline gap-x-2 sm:flex sm:flex-col sm:gap-1 sm:p-4">
                  <h2 className="truncate font-bold sm:whitespace-normal">{name}</h2>
                  <p className="text-chalk-dim col-span-2 line-clamp-1 text-xs whitespace-pre-line sm:line-clamp-none sm:text-sm">
                    {about(`${id}.summary`)}
                  </p>
                  <p className="text-chalk-faint col-start-2 row-start-1 text-xs sm:mt-1">
                    {t("players", { min: facts.players.min, max: facts.players.max })} ·{" "}
                    {t("duration", { sec: facts.durationSec })}
                  </p>
                </div>
              </Link>
            </li>
          );
        })}
      </ul>

      <UseCaseLinks lang={lang} />

      <Footer />
    </main>
  );
}

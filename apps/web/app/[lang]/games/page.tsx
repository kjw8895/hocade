import { texts } from "@hocade/games";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import Image from "next/image";
import Link from "next/link";
import { Footer } from "../../../components/Footer";
import { gameFacts, manifestOf, publicGameIds } from "../../../lib/gameInfo";
import type { Locale } from "../../../lib/i18n/locale";
import sizes from "../../../public/games/sizes.json";

// 게임 목록 (M6-4). 검색으로 들어온 사람이 처음 보는 페이지이자, 게임 소개 페이지로 가는 내부 링크다

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string }>;
}): Promise<Metadata> {
  const { lang } = await params;
  const t = await getTranslations({ locale: lang, namespace: "games" });
  return {
    title: `${t("title")} · hocade`,
    description: t("subtitle"),
    alternates: { languages: { ko: "/ko/games", en: "/en/games", "x-default": "/en/games" } },
  };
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

      <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {ids.map((id) => {
          const name = texts[id as keyof typeof texts][lang as Locale].name;
          const facts = gameFacts(manifestOf(id)!);
          const [w, h] = sizes[id as keyof typeof sizes];
          return (
            <li key={id}>
              <Link
                className="bg-ground-up border-ink flex h-full flex-col overflow-hidden rounded-2xl border-[3px] shadow-[0_4px_0_var(--color-ink)]"
                href={`/${lang}/games/${id}`}
                data-game={id}
              >
                <Image
                  // 세로 캔버스(9:16)와 가로 캔버스가 섞여 있다. 잘라내지 않고 전체를 보여 준다
                  className="bg-ground-deep border-ink aspect-[3/4] w-full border-b-[3px] object-contain"
                  src={`/games/${id}.png`}
                  alt={t("screenshot", { name })}
                  width={w}
                  height={h}
                />
                <div className="flex flex-col gap-1 p-4">
                  <h2 className="font-bold">{name}</h2>
                  <p className="text-chalk-dim text-sm whitespace-pre-line">
                    {about(`${id}.summary`)}
                  </p>
                  <p className="text-chalk-faint mt-1 text-xs">
                    {t("players", { min: facts.players.min, max: facts.players.max })} ·{" "}
                    {t("duration", { sec: facts.durationSec })}
                  </p>
                </div>
              </Link>
            </li>
          );
        })}
      </ul>

      <Footer />
    </main>
  );
}

import { texts } from "@hocade/games";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Footer } from "../../../../components/Footer";
import { CreateRoom } from "../../../../components/Home";
import { gameShotSrc } from "../../../../lib/gameInfo";
import type { Locale } from "../../../../lib/i18n/locale";
import { pageMetadata } from "../../../../lib/seo";
import { isUseCaseSlug, USE_CASE_SLUGS, useCaseGames } from "../../../../lib/useCases";
import sizes from "../../../../public/games/sizes.json";

// 용도별 소개 (SPEC M10-18·Q89): 상황별 검색어로 들어온 사람에게 맞는 게임과 진행 방법을 보여 주고 바로 방을 만들게 한다.
// 문구는 i18n/messages의 useCases.<slug>, 추천 게임 순서는 lib/useCases.ts

export function generateStaticParams() {
  return USE_CASE_SLUGS.map((slug) => ({ slug }));
}

export const dynamicParams = false;

interface Point {
  title: string;
  body: string;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string; slug: string }>;
}): Promise<Metadata> {
  const { lang, slug } = await params;
  if (!isUseCaseSlug(slug)) return {};
  const t = await getTranslations({ locale: lang, namespace: `useCases.${slug}` });
  return pageMetadata({
    lang,
    path: `/for/${slug}`,
    title: `${t("title")} · hocade`,
    ogTitle: t("heading"),
    description: t("description"),
  });
}

export default async function UseCasePage({
  params,
}: {
  params: Promise<{ lang: string; slug: string }>;
}) {
  const { lang, slug } = await params;
  setRequestLocale(lang);
  if (!isUseCaseSlug(slug)) notFound();

  const t = await getTranslations("useCases");
  const page = await getTranslations(`useCases.${slug}`);
  const tCommon = await getTranslations("common");
  const tGames = await getTranslations("games");
  const points = page.raw("points") as Point[];
  const steps = page.raw("steps") as string[];
  const notes = page.raw("notes") as string[];
  const ids = useCaseGames(slug);

  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col gap-8 p-6" data-use-case={slug}>
      <Link className="text-chalk-dim self-start text-sm underline" href={`/${lang}`}>
        ← {tCommon("home")}
      </Link>

      <header className="flex flex-col gap-3">
        <h1 className="text-3xl font-bold">{page("heading")}</h1>
        <p className="text-chalk-dim">{page("intro")}</p>
      </header>

      <div className="mx-auto w-full max-w-sm">
        <CreateRoom />
      </div>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-bold">{t("pointsTitle")}</h2>
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {points.map((point) => (
            <li
              key={point.title}
              className="bg-ground-up border-ink rounded-2xl border-[3px] p-4 text-sm"
            >
              <strong className="block">{point.title}</strong>
              <span className="text-chalk-dim">{point.body}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="flex flex-col gap-3" data-section="games">
        <h2 className="text-lg font-bold">{t("gamesTitle")}</h2>
        <ul className="flex flex-col gap-3">
          {ids.map((id) => {
            const name = texts[id as keyof typeof texts][lang as Locale].name;
            const [w, h] = sizes[id as keyof typeof sizes];
            return (
              <li key={id}>
                <Link
                  className="bg-ground-up border-ink flex h-full items-center gap-3 rounded-2xl border-[3px] p-3 shadow-[0_4px_0_var(--color-ink)]"
                  href={`/${lang}/games/${id}`}
                  data-game={id}
                >
                  <Image
                    // 세로·가로 캔버스가 섞여 있어 잘라내지 않고 전체를 보여 준다 (홈 게임 카드와 같다)
                    className="bg-ground-deep border-ink aspect-[3/4] w-16 shrink-0 rounded-lg border-2 object-contain"
                    src={gameShotSrc(id, lang as Locale)}
                    alt={tGames("screenshot", { name })}
                    width={w}
                    height={h}
                  />
                  <div className="flex min-w-0 flex-col gap-1">
                    <h3 className="font-bold">{name}</h3>
                    <p className="text-chalk-dim text-sm">{page(`games.${id}`)}</p>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-bold">{t("stepsTitle")}</h2>
        <ol className="text-chalk-dim flex list-decimal flex-col gap-1.5 pl-5">
          {steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-bold">{t("notesTitle")}</h2>
        <ul className="text-chalk-dim flex list-disc flex-col gap-1.5 pl-5">
          {notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      </section>

      <Footer />
    </main>
  );
}

import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { DailyAbout } from "../../../components/daily/DailyAbout";
import { DailyPlay } from "../../../components/daily/DailyPlay";
import { Footer } from "../../../components/Footer";
import type { Locale } from "../../../lib/i18n/locale";
import { pageMetadata } from "../../../lib/seo";

// 오늘의 도전 (SPEC M10-9). 오늘 게임·순위는 날마다 바뀌므로 그 화면은 브라우저 조각(DailyPlay)이 그린다.
// 소개 글(DailyAbout)과 푸터는 빌드 때 그려 정적 HTML에 넣고, 플레이 화면에서는 DailyPlay가 숨긴다 (M10-51)

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string }>;
}): Promise<Metadata> {
  const { lang } = await params;
  const t = await getTranslations({ locale: lang, namespace: "daily" });
  return pageMetadata({
    lang,
    path: "/daily",
    title: t("pageTitle"),
    description: t("description"),
  });
}

export default async function Page({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  setRequestLocale(lang);
  return (
    <main className="flex min-h-dvh flex-col" data-page="daily">
      <DailyPlay>
        <DailyAbout lang={lang as Locale} />
        <div className="mt-auto px-6 pb-6">
          <Footer />
        </div>
      </DailyPlay>
    </main>
  );
}

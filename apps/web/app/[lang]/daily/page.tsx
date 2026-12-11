import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { DailyPlay } from "../../../components/daily/DailyPlay";
import { pageMetadata } from "../../../lib/seo";

// 오늘의 도전 (SPEC M10-9). 오늘 게임·순위는 날마다 바뀌므로 화면은 브라우저 조각(DailyPlay)이 그린다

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
      <DailyPlay />
    </main>
  );
}

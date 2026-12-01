import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PolicyArticle } from "../../../components/PolicyArticle";
import { pageMetadata } from "../../../lib/seo";

// 개인정보처리방침 (M6-5). 본문은 components/PolicyArticle.tsx

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string }>;
}): Promise<Metadata> {
  const { lang } = await params;
  const t = await getTranslations({ locale: lang, namespace: "privacyPage" });
  return pageMetadata({
    lang,
    path: "/privacy",
    title: `${t("title")} · hocade`,
    description: t("description"),
  });
}

export default async function Page({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  setRequestLocale(lang);
  return <PolicyArticle lang={lang} page="privacy" />;
}

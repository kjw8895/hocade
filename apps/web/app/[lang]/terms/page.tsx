import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PolicyArticle } from "../../../components/PolicyArticle";

// 이용약관 (M6-5). 본문은 components/PolicyArticle.tsx

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string }>;
}): Promise<Metadata> {
  const { lang } = await params;
  const t = await getTranslations({ locale: lang, namespace: "termsPage" });
  return {
    title: `${t("title")} · hocade`,
    description: t("description"),
    alternates: { languages: { ko: "/ko/terms", en: "/en/terms", "x-default": "/en/terms" } },
  };
}

export default async function Page({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  setRequestLocale(lang);
  return <PolicyArticle lang={lang} page="terms" />;
}

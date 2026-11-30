"use client";

import { useTranslations } from "next-intl";
import Link from "next/link";

/** 404 화면. 루트 레이아웃 밖이라 바탕·글꼴 클래스를 여기서 건다 */
export function NotFoundBody() {
  const t = useTranslations("notFound");
  return (
    <main
      className="bg-ground text-chalk flex min-h-dvh flex-col items-center justify-center gap-4 p-6 text-center antialiased"
      data-page="not-found"
    >
      <p className="text-2xl font-bold">{t("title")}</p>
      <Link className="underline" href="/">
        {t("home")}
      </Link>
    </main>
  );
}

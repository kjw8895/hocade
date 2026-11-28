"use client";

import { useTranslations } from "next-intl";
import Link from "next/link";
import { useEffect } from "react";
import { currentLocale } from "../lib/i18n/locale";

/** "/"에 들어온 사람을 언어 주소로 보낸다. 뒤로 가기로 다시 "/"에 걸리지 않게 replace */
export function RootRedirect() {
  const t = useTranslations("language");
  useEffect(() => {
    window.location.replace(`/${currentLocale()}`);
  }, []);

  // 스크립트가 꺼져 있어도 들어갈 수 있게 링크를 남긴다
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-4 p-6 text-center">
      <Link className="underline" href="/ko" hrefLang="ko" lang="ko">
        {t("ko")}
      </Link>
      <Link className="underline" href="/en" hrefLang="en" lang="en">
        {t("en")}
      </Link>
    </main>
  );
}

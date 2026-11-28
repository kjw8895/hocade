"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { LanguageSwitch } from "./LanguageSwitch";

/**
 * 공개 페이지(홈·게임 소개)의 푸터. 검색엔진이 소개 페이지를 찾아가는 내부 링크이기도 하다.
 * 정책 페이지 링크는 M6-5에서 여기에 더한다
 */
export function Footer() {
  const t = useTranslations("games");
  const lang = useLocale();
  return (
    <footer className="mt-auto flex flex-col items-center gap-3 pt-8 text-sm">
      <Link className="text-chalk-dim underline" href={`/${lang}/games`}>
        {t("all")}
      </Link>
      <LanguageSwitch />
    </footer>
  );
}

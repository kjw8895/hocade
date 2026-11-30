"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LanguageSwitch } from "./LanguageSwitch";

/**
 * 공개 페이지(홈·게임 소개)의 푸터. 검색엔진이 소개 페이지를 찾아가는 내부 링크이기도 하다.
 * 지금 보고 있는 페이지로 가는 링크는 빼서 자기 자신을 가리키지 않게 한다.
 * 정책 페이지 링크는 M6-5에서 여기에 더한다
 */
export function Footer() {
  const t = useTranslations("games");
  const tCommon = useTranslations("common");
  const lang = useLocale();
  const pathname = usePathname();
  const onHome = pathname === `/${lang}`;
  const onGames = pathname === `/${lang}/games`;

  return (
    <footer className="mt-auto flex flex-col items-center gap-3 pt-8 text-sm">
      <nav className="flex gap-4">
        {!onHome && (
          <Link className="text-chalk-dim underline" href={`/${lang}`}>
            {tCommon("home")}
          </Link>
        )}
        {!onGames && (
          <Link className="text-chalk-dim underline" href={`/${lang}/games`}>
            {t("all")}
          </Link>
        )}
      </nav>
      <LanguageSwitch />
    </footer>
  );
}

"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { CONTACT_EMAIL, POLICY_PAGES } from "../lib/policy";
import { LanguageSwitch } from "./LanguageSwitch";

/**
 * 공개 페이지(홈·게임 소개·정책)의 푸터. 검색엔진이 소개 페이지를 찾아가는 내부 링크이기도 하다.
 * 지금 보고 있는 페이지로 가는 링크는 빼서 자기 자신을 가리키지 않게 한다.
 * 서비스 소개 링크는 M10-53, 정책 링크와 문의 이메일은 M6-5 (문의는 따로 페이지를 두지 않고 이메일 링크로, SPEC Q62)
 */
export function Footer() {
  const t = useTranslations("games");
  const tCommon = useTranslations("common");
  const tPolicy = useTranslations("policy");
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
      <nav className="text-chalk-faint flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs">
        {pathname !== `/${lang}/about` && (
          <Link className="underline" href={`/${lang}/about`}>
            {tPolicy("about")}
          </Link>
        )}
        {POLICY_PAGES.filter((page) => pathname !== `/${lang}/${page}`).map((page) => (
          <Link key={page} className="underline" href={`/${lang}/${page}`}>
            {tPolicy(page)}
          </Link>
        ))}
        <a className="underline" href={`mailto:${CONTACT_EMAIL}`}>
          {tPolicy("contact")}
        </a>
      </nav>
      <LanguageSwitch />
    </footer>
  );
}

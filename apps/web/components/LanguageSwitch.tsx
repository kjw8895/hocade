"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LOCALES, rememberLocale, type Locale } from "../lib/i18n/locale";

/**
 * 언어 전환 (SPEC Q5·Q61). 지금 주소의 lang 자리만 바꾼다.
 * 고른 값을 저장해 두면 주소에 lang이 없는 방 화면(/K7QM)도 같은 언어로 열린다
 */
export function LanguageSwitch() {
  const t = useTranslations("language");
  const active = useLocale();
  const pathname = usePathname();

  const hrefFor = (locale: Locale) => {
    const rest = pathname.split("/").slice(2).join("/");
    return rest ? `/${locale}/${rest}` : `/${locale}`;
  };

  return (
    <nav className="flex justify-center gap-3 text-sm" aria-label={t("label")}>
      {LOCALES.map((locale) => (
        <Link
          key={locale}
          href={hrefFor(locale)}
          hrefLang={locale}
          lang={locale}
          className={locale === active ? "text-chalk font-bold" : "text-chalk-dim underline"}
          aria-current={locale === active ? "true" : undefined}
          onClick={() => rememberLocale(locale)}
        >
          {t(locale)}
        </Link>
      ))}
    </nav>
  );
}

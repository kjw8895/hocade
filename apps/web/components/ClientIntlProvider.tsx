"use client";

import { NextIntlClientProvider } from "next-intl";
import { createContext, useCallback, useEffect, useState, type ReactNode } from "react";
import en from "../i18n/messages/en.json";
import ko from "../i18n/messages/ko.json";
import {
  currentLocale,
  DEFAULT_LOCALE,
  LOCALE_PENDING_CLASS,
  rememberLocale,
  type Locale,
} from "../lib/i18n/locale";

const MESSAGES = { ko, en };

/**
 * 언어 없는 화면에서 그 자리에서 언어를 바꾸는 함수 (설정 창, SPEC M10-25). 고른 값을 저장하고 다시 그린다 —
 * 방 연결은 그대로다. 주소에 lang이 있는 페이지에는 없다(null): 거기서는 다른 언어 주소로 옮긴다
 */
export const LocaleSetterContext = createContext<((locale: Locale) => void) | null>(null);

/**
 * 주소에 lang이 없는 화면(`/`, 방 `/K7QM`, 데모)의 문구. 정적 내보내기라 빌드 때는 언어를 알 수 없어
 * 기본 언어로 그려 두고, 브라우저에서 고른 언어(저장값 → 브라우저 언어)로 바꾼다 (SPEC Q61).
 * 언어가 둘뿐이라 메시지는 둘 다 번들에 담는다.
 * 고른 언어가 ko가 아니면 첫 그림 전에 LocaleGateScript가 화면을 가려 두고, 그 언어로 그린 뒤에 여기서 걷는다 (SPEC M10-15).
 * 설정 창이 LocaleSetterContext로 언어를 바꾸면 저장하고 다시 그린다
 */
export function ClientIntlProvider({ children }: { children: ReactNode }) {
  const [locale, setLocale] = useState<Locale>(DEFAULT_LOCALE);

  useEffect(() => {
    const picked = currentLocale();
    setLocale(picked);
    document.documentElement.lang = picked;
  }, []);

  useEffect(() => {
    if (locale === currentLocale()) document.documentElement.classList.remove(LOCALE_PENDING_CLASS);
  }, [locale]);

  const change = useCallback((next: Locale) => {
    rememberLocale(next);
    setLocale(next);
    document.documentElement.lang = next;
  }, []);

  return (
    <LocaleSetterContext.Provider value={change}>
      <NextIntlClientProvider locale={locale} messages={MESSAGES[locale]}>
        {children}
      </NextIntlClientProvider>
    </LocaleSetterContext.Provider>
  );
}

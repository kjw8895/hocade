// next-intl 라우팅 설정 (SPEC Q5·Q61).
// 정적 내보내기라 미들웨어가 돌지 않는다 → lang 접두사 필수(always), 서버 언어 협상 없음
import { defineRouting } from "next-intl/routing";
import { DEFAULT_LOCALE, LOCALES } from "../lib/i18n/locale";

export const routing = defineRouting({
  locales: LOCALES,
  defaultLocale: DEFAULT_LOCALE,
  localePrefix: "always",
});

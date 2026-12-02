import type { Metadata, Viewport } from "next";
import { hasLocale, NextIntlClientProvider } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { AdSenseScript } from "../../components/AdSenseScript";
import { GuestInit } from "../../components/GuestInit";
import { routing } from "../../i18n/routing";
import { LOCALES } from "../../lib/i18n/locale";
import { ICONS, SITE_NAME, SITE_URL, SITE_VERIFICATION } from "../../lib/seo";
import "../globals.css";

/**
 * iPhone 노치·홈 인디케이터 영역까지 그린다. 이게 있어야 env(safe-area-inset-*)가 0이 아닌 값이 되어
 * 터치 조작부·로비 아래 버튼·경기 화면이 그 영역을 피한다 (SPEC M5-23). 루트 레이아웃이 둘이라 양쪽에 둔다
 */
export const viewport: Viewport = { viewportFit: "cover" };

export const metadata: Metadata = {
  // hreflang·OG 주소를 절대 주소로 만든다 (Lighthouse hreflang 감사는 상대 주소를 받지 않는다).
  // 운영 도메인은 SPEC Q1, 연결은 M0-10
  metadataBase: new URL(SITE_URL),
  title: SITE_NAME,
  icons: ICONS,
  verification: SITE_VERIFICATION,
};

/** 정적 내보내기라 ko·en 두 벌을 빌드 때 만든다. 그 밖의 lang은 주소로 만들 수 없다 */
export function generateStaticParams() {
  return LOCALES.map((lang) => ({ lang }));
}

export const dynamicParams = false;

export default async function LangLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  if (!hasLocale(routing.locales, lang)) notFound();
  // 정적 렌더링에 필요하다 (미들웨어 없이 언어를 알려 준다)
  setRequestLocale(lang);
  return (
    <html lang={lang}>
      <head>
        <AdSenseScript />
      </head>
      <body className="bg-ground text-chalk min-h-dvh antialiased">
        <GuestInit />
        <NextIntlClientProvider>{children}</NextIntlClientProvider>
      </body>
    </html>
  );
}

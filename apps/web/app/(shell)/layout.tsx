import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { AdSenseScript } from "../../components/AdSenseScript";
import { ClientIntlProvider } from "../../components/ClientIntlProvider";
import { GuestInit } from "../../components/GuestInit";
import { LocaleGateScript } from "../../components/LocaleGateScript";
import { DEFAULT_LOCALE } from "../../lib/i18n/locale";
import { ICONS, SITE_NAME, SITE_URL, SITE_VERIFICATION } from "../../lib/seo";
import "../globals.css";

// 주소에 lang이 없는 화면들(`/`, 방 `/K7QM`, 데모 페이지)의 루트 레이아웃.
// 언어 페이지(app/[lang])는 자기 레이아웃을 따로 갖는다 — Next의 루트 레이아웃이 둘이다
/**
 * iPhone 노치·홈 인디케이터 영역까지 그린다. 이게 있어야 env(safe-area-inset-*)가 0이 아닌 값이 되어
 * 터치 조작부·로비 아래 버튼·경기 화면이 그 영역을 피한다 (SPEC M5-23). 루트 레이아웃이 둘이라 양쪽에 둔다
 */
export const viewport: Viewport = { viewportFit: "cover" };

export const metadata: Metadata = {
  // 방 초대 미리보기(room/page.tsx)·`/` 미리보기의 OG 그림 주소를 절대 주소로 만든다
  metadataBase: new URL(SITE_URL),
  title: SITE_NAME,
  icons: ICONS,
  verification: SITE_VERIFICATION,
};

export default function ShellLayout({ children }: { children: ReactNode }) {
  return (
    // 언어 가리기 스크립트(M10-15)가 첫 그림 전에 <html>에 클래스를 달 수 있어 그 차이는 경고하지 않는다
    <html lang={DEFAULT_LOCALE} suppressHydrationWarning>
      <head>
        <LocaleGateScript />
        <AdSenseScript />
      </head>
      <body className="bg-ground text-chalk min-h-dvh antialiased">
        <GuestInit />
        <ClientIntlProvider>{children}</ClientIntlProvider>
      </body>
    </html>
  );
}

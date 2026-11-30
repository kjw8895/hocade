import type { Metadata } from "next";
import type { ReactNode } from "react";
import { AdSenseScript } from "../../components/AdSenseScript";
import { ClientIntlProvider } from "../../components/ClientIntlProvider";
import { GuestInit } from "../../components/GuestInit";
import { DEFAULT_LOCALE } from "../../lib/i18n/locale";
import "../globals.css";

// 주소에 lang이 없는 화면들(`/`, 방 `/K7QM`, 데모 페이지)의 루트 레이아웃.
// 언어 페이지(app/[lang])는 자기 레이아웃을 따로 갖는다 — Next의 루트 레이아웃이 둘이다
export const metadata: Metadata = {
  title: "hocade",
};

export default function ShellLayout({ children }: { children: ReactNode }) {
  return (
    <html lang={DEFAULT_LOCALE}>
      <head>
        <AdSenseScript />
      </head>
      <body className="bg-ground text-chalk min-h-dvh antialiased">
        <GuestInit />
        <ClientIntlProvider>{children}</ClientIntlProvider>
      </body>
    </html>
  );
}

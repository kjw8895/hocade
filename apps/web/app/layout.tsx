import type { Metadata } from "next";
import type { ReactNode } from "react";
import { GuestInit } from "../components/GuestInit";
import "./globals.css";

export const metadata: Metadata = {
  title: "hocade",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ko">
      <body className="min-h-dvh bg-slate-50 text-slate-900 antialiased">
        <GuestInit />
        {children}
      </body>
    </html>
  );
}

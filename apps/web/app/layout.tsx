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
      <body className="bg-ground text-chalk min-h-dvh antialiased">
        <GuestInit />
        {children}
      </body>
    </html>
  );
}

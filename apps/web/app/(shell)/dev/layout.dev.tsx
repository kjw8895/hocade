import type { Metadata } from "next";
import type { ReactNode } from "react";

// 개발용 데모 페이지. 검색에 노출하지 않고, production 빌드에서는 빠진다 (SPEC Q23)
export const metadata: Metadata = {
  title: "hocade dev",
  robots: { index: false, follow: false },
};

export default function DevLayout({ children }: { children: ReactNode }) {
  return <main className="mx-auto max-w-2xl p-6">{children}</main>;
}

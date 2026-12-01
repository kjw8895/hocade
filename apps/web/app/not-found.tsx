import "./globals.css";
import { ClientIntlProvider } from "../components/ClientIntlProvider";
import { LocaleGateScript } from "../components/LocaleGateScript";
import { NotFoundBody } from "../components/NotFoundBody";

// 없는 주소. Worker가 out/404.html을 404 상태로 돌려준다 (INFRA §2).
// 루트 레이아웃이 둘(언어 페이지·셸)이라 이 화면은 어느 쪽에도 감싸이지 않는다 — 배경·문구를 직접 건다
export default function NotFound() {
  return (
    <ClientIntlProvider>
      {/* <head>를 직접 갖지 않아 본문 맨 앞에 둔다. 그 뒤 내용이 그려지기 전에 돈다 (M10-15) */}
      <LocaleGateScript />
      <NotFoundBody />
    </ClientIntlProvider>
  );
}

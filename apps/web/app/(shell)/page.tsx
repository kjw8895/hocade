import type { Metadata } from "next";
import { RootRedirect } from "../../components/RootRedirect";

// "/"는 언어 접두사가 없다. 정적 내보내기라 서버가 Accept-Language를 볼 수 없어
// 브라우저에서 /ko · /en 중 하나로 보낸다 (SPEC Q61). 검색엔진에는 x-default로 /en을 알린다
export const metadata: Metadata = {
  title: "hocade",
  alternates: {
    languages: { ko: "/ko", en: "/en", "x-default": "/en" },
  },
};

export default function RootPage() {
  return <RootRedirect />;
}

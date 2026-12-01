import type { Metadata } from "next";
import { RootRedirect } from "../../components/RootRedirect";
import { languageAlternates, OG_IMAGE, ROOT_PREVIEW, SITE_NAME } from "../../lib/seo";

// "/"는 언어 접두사가 없다. 정적 내보내기라 서버가 Accept-Language를 볼 수 없어
// 브라우저에서 /ko · /en 중 하나로 보낸다 (SPEC Q61). 검색엔진에는 x-default로 /en을 알린다
// 주소창에 hocade.com만 붙여 공유하는 경우가 많아 미리보기(OG)도 준다 (두 언어를 함께, lib/seo.ts)
export const metadata: Metadata = {
  title: SITE_NAME,
  description: ROOT_PREVIEW.description,
  alternates: { languages: languageAlternates("") },
  openGraph: {
    type: "website",
    siteName: SITE_NAME,
    url: "/",
    title: ROOT_PREVIEW.title,
    description: ROOT_PREVIEW.description,
    images: [OG_IMAGE],
  },
  twitter: {
    card: "summary_large_image",
    title: ROOT_PREVIEW.title,
    description: ROOT_PREVIEW.description,
    images: [OG_IMAGE],
  },
};

export default function RootPage() {
  return <RootRedirect />;
}

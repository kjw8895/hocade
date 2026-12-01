import type { Metadata } from "next";
import { RoomShell } from "../../../components/room/RoomShell";
import { INVITE_PREVIEW, OG_IMAGE, SITE_NAME } from "../../../lib/seo";

// 방 화면 셸. Worker가 짧은 주소(/K7QM)에 이 페이지를 돌려준다 (INFRA §2). 방 링크는 검색에 노출하지 않는다.
// 카톡·슬랙에 붙인 초대 링크의 미리보기는 OG 태그로 준다 (M10-1, 두 언어를 함께, lib/seo.ts)
export const metadata: Metadata = {
  title: SITE_NAME,
  description: INVITE_PREVIEW.description,
  robots: { index: false, follow: false },
  openGraph: {
    type: "website",
    siteName: SITE_NAME,
    title: INVITE_PREVIEW.title,
    description: INVITE_PREVIEW.description,
    images: [OG_IMAGE],
  },
  twitter: {
    card: "summary_large_image",
    title: INVITE_PREVIEW.title,
    description: INVITE_PREVIEW.description,
    images: [OG_IMAGE],
  },
};

export default function RoomPage() {
  return <RoomShell />;
}

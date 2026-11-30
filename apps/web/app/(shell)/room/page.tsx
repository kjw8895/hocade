import type { Metadata } from "next";
import { RoomShell } from "../../../components/room/RoomShell";

// 방 화면 셸. Worker가 짧은 주소(/K7QM)에 이 페이지를 돌려준다 (INFRA §2). 방 링크는 검색에 노출하지 않는다
export const metadata: Metadata = {
  title: "hocade",
  robots: { index: false, follow: false },
};

export default function RoomPage() {
  return <RoomShell />;
}

// 짧은 방 주소(/K7QM)에서 방 코드 읽기 (INFRA §2)
import { normalizeRoomCode } from "@hocade/shared";

/** 주소의 첫 경로 조각이 방 코드 형식이면 대문자 코드, 아니면 null */
export function readRoomCode(pathname: string): string | null {
  const segment = pathname.split("/").filter(Boolean)[0] ?? "";
  return normalizeRoomCode(segment);
}

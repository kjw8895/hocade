// 접속 기기 (D1 판 기록 match_players, SPEC M7-21). 웹소켓 접속 요청의 User-Agent로만 판단한다.
// iPad Safari는 기본으로 맥 User-Agent를 보내 pc로 잡힌다 (2026-12-02 사용자 결정으로 수용)
import { z } from "zod";

export const ClientInfoSchema = z.object({
  /** User-Agent가 없으면 unknown */
  device: z.enum(["pc", "mobile", "tablet", "unknown"]),
  /** 앱 안 브라우저. 아니면 "" */
  inApp: z.enum(["kakaotalk", "instagram", "facebook", "naver", "line", ""]),
});
export type ClientInfo = z.infer<typeof ClientInfoSchema>;

/** 앱 안 브라우저 표시 (User-Agent 안의 글자). 위에서부터 먼저 맞는 것 */
const IN_APP: [RegExp, ClientInfo["inApp"]][] = [
  [/KAKAOTALK/i, "kakaotalk"],
  [/Instagram/, "instagram"],
  [/FBAN|FBAV/, "facebook"],
  [/NAVER\(inapp/, "naver"],
  [/\bLine\//, "line"],
];

/** 기기를 모르는 자리 (M7-21 배포 전에 저장된 방, User-Agent 없는 테스트 연결) */
export const UNKNOWN_CLIENT: ClientInfo = { device: "unknown", inApp: "" };

export function clientOf(userAgent: string | null | undefined): ClientInfo {
  const ua = userAgent ?? "";
  const inApp = IN_APP.find(([re]) => re.test(ua))?.[1] ?? "";
  if (!ua) return { device: "unknown", inApp };
  if (/iPad|Tablet/.test(ua) || (/Android/.test(ua) && !/Mobile/.test(ua))) {
    return { device: "tablet", inApp };
  }
  if (/Mobi|iPhone|iPod|Android/.test(ua)) return { device: "mobile", inApp };
  return { device: "pc", inApp };
}

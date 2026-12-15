// 접속 기기·나라·엣지 (D1 판 기록 match_players SPEC M7-21·M7-22, 이용 통계 SPEC M7-25). 웹소켓 접속 요청에서만 판단한다:
// 기기는 User-Agent, 나라는 Cloudflare가 IP에서 뽑은 request.cf.country, 엣지는 요청을 받은 Cloudflare 데이터센터
// request.cf.colo (IP는 쓰지 않는다)
// iPad Safari는 기본으로 맥 User-Agent를 보내 pc로 잡힌다 (2026-12-02 사용자 결정으로 수용)
import { z } from "zod";

/** 나라를 모를 때 (Cloudflare CF-IPCountry 표기, 이용 통계 room_create와 같다) */
export const UNKNOWN_COUNTRY = "XX";

/** ISO 3166-1 두 글자. Cloudflare 특수값(Tor는 T1)도 이 모양이다 */
const COUNTRY = /^[A-Z0-9]{2}$/;

/** Cloudflare 데이터센터 코드 (공항 IATA 세 글자, 예: ICN·LAX) */
const COLO = /^[A-Z]{3}$/;

/** request.cf.colo가 데이터센터 코드 모양이면 그대로, 아니면 "" (테스트 연결에는 없다) */
export function coloOf(cfColo: unknown): string {
  return typeof cfColo === "string" && COLO.test(cfColo) ? cfColo : "";
}

export const ClientInfoSchema = z.object({
  /** User-Agent가 없으면 unknown */
  device: z.enum(["pc", "mobile", "tablet", "unknown"]),
  /** 앱 안 브라우저. 아니면 "" */
  inApp: z.enum(["kakaotalk", "instagram", "facebook", "naver", "line", ""]),
  /** 접속한 나라. 모르면 XX (M7-22 배포 전에 저장된 방도 XX) */
  country: z.string().regex(COUNTRY).default(UNKNOWN_COUNTRY),
  /** 접속한 엣지. 모르면 "" (M7-25 배포 전에 저장된 방도 "") */
  colo: z.union([z.string().regex(COLO), z.literal("")]).default(""),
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

/** 기기·나라를 모르는 자리 (M7-21 배포 전에 저장된 방, User-Agent 없는 테스트 연결) */
export const UNKNOWN_CLIENT: ClientInfo = {
  device: "unknown",
  inApp: "",
  country: UNKNOWN_COUNTRY,
  colo: "",
};

/** userAgent는 User-Agent 헤더, cfCountry·cfColo는 request.cf?.country·colo (테스트 연결에는 없다) */
export function clientOf(
  userAgent: string | null | undefined,
  cfCountry?: unknown,
  cfColo?: unknown,
): ClientInfo {
  const ua = userAgent ?? "";
  const inApp = IN_APP.find(([re]) => re.test(ua))?.[1] ?? "";
  const country =
    typeof cfCountry === "string" && COUNTRY.test(cfCountry) ? cfCountry : UNKNOWN_COUNTRY;
  return { device: deviceOf(ua), inApp, country, colo: coloOf(cfColo) };
}

function deviceOf(ua: string): ClientInfo["device"] {
  if (!ua) return "unknown";
  if (/iPad|Tablet/.test(ua) || (/Android/.test(ua) && !/Mobile/.test(ua))) return "tablet";
  if (/Mobi|iPhone|iPod|Android/.test(ua)) return "mobile";
  return "pc";
}

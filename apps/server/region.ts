// 방 DO를 둘 지역 (SPEC M4-18, INFRA §1).
// GameRoom DO는 처음 요청이 들어온 곳 근처에 만들어지고 그 자리에 고정된다. 힌트가 없을 때
// 한국에서 연 방은 왕복 144ms였다 (2026-11-28 staging: 엣지까지 38ms, 엣지 → DO 약 106ms).
// 그래서 첫 접속자(방장)의 위치로 지역 힌트를 준다. 힌트는 DO가 처음 만들어질 때만 쓰이고,
// 지역 안에서 어느 데이터센터에 둘지는 Cloudflare가 고른다

/** 동북아시아 (Cloudflare 지역 apac-ne) */
const NORTHEAST_ASIA = new Set(["KR", "JP", "TW", "HK", "MO", "CN", "MN"]);

/** request.cf 중 지역을 고를 때 쓰는 것 */
type Where = Partial<Pick<IncomingRequestCfProperties, "country" | "continent" | "longitude">>;

/** 첫 접속자 위치에 맞는 DO 지역 힌트. 위치를 모르면 undefined (Cloudflare 기본 배치) */
export function roomRegion(cf: Where | undefined): DurableObjectLocationHint | undefined {
  if (!cf) return undefined;
  if (cf.country && NORTHEAST_ASIA.has(cf.country)) return "apac-ne";
  switch (cf.continent) {
    case "AS":
      return "apac";
    case "OC":
      return "oc";
    case "EU":
      return "weur";
    case "NA":
      // 서경 100도(대략 미국 중부)보다 서쪽이면 서부
      return Number(cf.longitude) < -100 ? "wnam" : "enam";
    case "SA":
      return "sam";
    case "AF":
      return "afr";
    default:
      return undefined;
  }
}

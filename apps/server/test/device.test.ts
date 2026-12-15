// M7-21·M7-22: 접속 User-Agent·request.cf.country → 기기·앱 안 브라우저·나라 (판 기록 match_players)
import { describe, expect, it } from "vitest";
import { clientOf, coloOf } from "../device";

const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const ANDROID_PHONE =
  "Mozilla/5.0 (Linux; Android 15; SM-S921N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const ANDROID_TABLET =
  "Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const IPAD_OLD =
  "Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
/** iPadOS 13+ Safari 기본값은 맥과 같다 → pc로 잡힌다 (사용자 결정으로 수용) */
const IPAD_DESKTOP_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15";
const WINDOWS =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

describe("clientOf", () => {
  it.each([
    ["iPhone", IPHONE, "mobile"],
    ["Android 폰", ANDROID_PHONE, "mobile"],
    ["Android 태블릿 (Mobile 없음)", ANDROID_TABLET, "tablet"],
    ["예전 iPad UA", IPAD_OLD, "tablet"],
    ["iPadOS Safari 기본 (맥 UA)", IPAD_DESKTOP_UA, "pc"],
    ["Windows", WINDOWS, "pc"],
  ])("%s → %s", (_name, ua, device) => {
    expect(clientOf(ua)).toEqual({ device, inApp: "", country: "XX", colo: "" });
  });

  it("User-Agent가 없으면 unknown", () => {
    expect(clientOf(null)).toEqual({ device: "unknown", inApp: "", country: "XX", colo: "" });
    expect(clientOf("")).toEqual({ device: "unknown", inApp: "", country: "XX", colo: "" });
  });

  it.each([
    ["카카오톡", `${IPHONE} KAKAOTALK 10.9.0`, "kakaotalk"],
    ["인스타그램", `${ANDROID_PHONE} Instagram 360.0.0.0.0 Android`, "instagram"],
    ["페이스북", `${IPHONE} [FBAN/FBIOS;FBAV/480.0.0.0]`, "facebook"],
    ["네이버", `${ANDROID_PHONE} NAVER(inapp; search; 2000; 12.10.0)`, "naver"],
    ["라인", `${IPHONE} Line/14.20.0`, "line"],
  ])("앱 안 브라우저: %s", (_name, ua, inApp) => {
    expect(clientOf(ua)).toEqual({ device: "mobile", inApp, country: "XX", colo: "" });
  });

  it.each([
    ["KR", "KR"],
    ["XX (Cloudflare도 모름)", "XX"],
    ["T1 (Tor)", "T1"],
  ])("나라: %s → 그대로", (_name, country) => {
    expect(clientOf(IPHONE, country).country).toBe(country);
  });

  it.each([
    ["없음", undefined],
    ["빈 문자열", ""],
    ["세 글자", "KOR"],
    ["소문자", "kr"],
    ["문자열 아님", 82],
  ])("나라 형식이 아니면 XX: %s", (_name, country) => {
    expect(clientOf(IPHONE, country).country).toBe("XX");
  });

  it("엣지: 데이터센터 코드면 그대로 (SPEC M7-25)", () => {
    expect(clientOf(IPHONE, "KR", "LAX")).toEqual({
      device: "mobile",
      inApp: "",
      country: "KR",
      colo: "LAX",
    });
  });

  it.each([
    ["없음", undefined],
    ["빈 문자열", ""],
    ["소문자", "lax"],
    ["네 글자", "LAXX"],
    ["숫자 섞임", "LA1"],
    ["문자열 아님", 1],
  ])("엣지 형식이 아니면 빈 값: %s", (_name, colo) => {
    expect(coloOf(colo)).toBe("");
    expect(clientOf(IPHONE, "KR", colo).colo).toBe("");
  });
});

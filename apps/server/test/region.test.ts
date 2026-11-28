import { describe, expect, it } from "vitest";
import { roomRegion } from "../region";

describe("roomRegion (방 DO 지역 힌트, SPEC M4-18)", () => {
  it("한국·일본·대만은 동북아시아", () => {
    expect(roomRegion({ country: "KR", continent: "AS" })).toBe("apac-ne");
    expect(roomRegion({ country: "JP", continent: "AS" })).toBe("apac-ne");
    expect(roomRegion({ country: "TW", continent: "AS" })).toBe("apac-ne");
  });

  it("그 밖의 아시아는 아시아·태평양", () => {
    expect(roomRegion({ country: "SG", continent: "AS" })).toBe("apac");
    expect(roomRegion({ country: "IN", continent: "AS" })).toBe("apac");
  });

  it("대륙별 지역", () => {
    expect(roomRegion({ country: "AU", continent: "OC" })).toBe("oc");
    expect(roomRegion({ country: "DE", continent: "EU" })).toBe("weur");
    expect(roomRegion({ country: "BR", continent: "SA" })).toBe("sam");
    expect(roomRegion({ country: "ZA", continent: "AF" })).toBe("afr");
  });

  it("북미는 경도로 서부·동부를 가른다 (cf.longitude는 문자열)", () => {
    expect(roomRegion({ country: "US", continent: "NA", longitude: "-122.4" })).toBe("wnam");
    expect(roomRegion({ country: "US", continent: "NA", longitude: "-74.0" })).toBe("enam");
    expect(roomRegion({ country: "US", continent: "NA" })).toBe("enam"); // 경도를 모르면 동부
  });

  it("위치를 모르면 힌트 없음 (Cloudflare 기본 배치)", () => {
    expect(roomRegion(undefined)).toBeUndefined();
    expect(roomRegion({})).toBeUndefined();
    expect(roomRegion({ continent: "AN" })).toBeUndefined(); // 남극: 맞는 지역 힌트가 없다
  });
});

// 정책 페이지 본문 조각 나누기 (M6-5)
import { describe, expect, it } from "vitest";
import en from "../i18n/messages/en.json";
import ko from "../i18n/messages/ko.json";
import { CONTACT_EMAIL, POLICY_PAGES, policyPieces, type PolicySection } from "./policy";

describe("policyPieces", () => {
  it("주소와 {email}을 링크 조각으로 나누고 나머지는 글로 둔다", () => {
    expect(
      policyPieces("설정(https://adssettings.google.com)에서 끌 수 있어요. 문의: {email}"),
    ).toEqual([
      { kind: "text", text: "설정(" },
      { kind: "url", text: "https://adssettings.google.com" },
      { kind: "text", text: ")에서 끌 수 있어요. 문의: " },
      { kind: "email", text: CONTACT_EMAIL },
    ]);
  });

  it("주소 뒤의 쉼표는 주소에 넣지 않는다", () => {
    expect(policyPieces("센터(https://privacy.kisa.or.kr, 118)")).toEqual([
      { kind: "text", text: "센터(" },
      { kind: "url", text: "https://privacy.kisa.or.kr" },
      { kind: "text", text: ", 118)" },
    ]);
  });

  it("링크할 것이 없으면 한 조각", () => {
    expect(policyPieces("그대로")).toEqual([{ kind: "text", text: "그대로" }]);
  });
});

describe("정책 본문", () => {
  for (const [locale, catalog] of Object.entries({ ko, en })) {
    for (const page of POLICY_PAGES) {
      it(`${locale} ${page}: 절마다 제목과 본문이 있고, 남는 {자리}가 없다`, () => {
        const sections = catalog[`${page}Page`].sections as PolicySection[];
        expect(sections.length).toBeGreaterThan(0);
        for (const { heading, body } of sections) {
          expect(heading.length).toBeGreaterThan(0);
          expect(body.length).toBeGreaterThan(0);
          for (const line of body) {
            const leftover = policyPieces(line)
              .filter((p) => p.kind === "text")
              .some((p) => /\{\w+\}/.test(p.text));
            expect({ line, leftover }).toEqual({ line, leftover: false });
          }
        }
      });
    }
  }

  it("개인정보처리방침에 문의 이메일과 로그 보관 기간(7일)이 있다 (SPEC Q62)", () => {
    const text = (sections: PolicySection[]) => sections.flatMap((s) => s.body).join("\n");
    expect(text(ko.privacyPage.sections)).toContain("{email}");
    expect(text(ko.privacyPage.sections)).toContain("7일");
    expect(text(en.privacyPage.sections)).toContain("{email}");
    expect(text(en.privacyPage.sections)).toContain("7 days");
  });

  it("개인정보처리방침에 이용 통계(Analytics Engine)와 보관 기간(3개월)이 있다 (SPEC M7-2)", () => {
    const text = (sections: PolicySection[]) => sections.flatMap((s) => s.body).join("\n");
    expect(text(ko.privacyPage.sections)).toContain("Analytics Engine");
    expect(text(ko.privacyPage.sections)).toContain("이용 통계는 3개월");
    expect(text(en.privacyPage.sections)).toContain("Analytics Engine");
    expect(text(en.privacyPage.sections)).toContain(
      "Usage statistics are deleted automatically after 3 months",
    );
  });

  it("개인정보처리방침에 판 기록(D1)의 항목과 보관 기간(90일)이 있다 (SPEC M7-21·M7-22)", () => {
    const text = (sections: PolicySection[]) => sections.flatMap((s) => s.body).join("\n");
    const ko_ = text(ko.privacyPage.sections);
    const en_ = text(en.privacyPage.sections);
    for (const word of [
      "판 기록: 시작한 경기마다 게스트 ID, 닉네임, 기기 종류",
      "접속한 나라",
      "IP 주소는 저장하지 않아요",
      "방 코드와 방 식별값",
      "판 기록(D1)",
      "90일",
    ])
      expect(ko_).toContain(word);
    for (const word of [
      "Match records: for every match that starts, we record your guest ID, nickname, device type",
      "the country you connected from",
      "your IP address is not stored",
      "room code and room identifier",
      "match records (D1)",
      "90 days after the match started",
    ])
      expect(en_).toContain(word);
  });

  it("개인정보처리방침에 오늘의 도전 기록의 항목·공개 범위·보관 기간이 있다 (SPEC M10-9)", () => {
    const text = (sections: PolicySection[]) => sections.flatMap((s) => s.body).join("\n");
    for (const word of [
      "오늘의 도전 기록: 오늘의 도전을 그날 처음 시작하면",
      "1~3위의 닉네임과 풀이 시간은 홈과 오늘의 도전 화면에서 누구나 볼 수 있어요",
      "오늘의 도전 기록은 도전한 날부터 90일",
      "오늘의 도전 기록(D1)",
    ])
      expect(text(ko.privacyPage.sections)).toContain(word);
    for (const word of [
      "Daily Challenge records: when you start the Daily Challenge for the first time that day",
      "fastest three players are visible to everyone",
      "Daily Challenge records are deleted automatically 90 days",
      "Daily Challenge records (D1)",
    ])
      expect(text(en.privacyPage.sections)).toContain(word);
  });
});

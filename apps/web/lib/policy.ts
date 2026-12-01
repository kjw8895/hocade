// 정책 페이지(M6-5) 값. 문구는 i18n 메시지의 privacyPage·termsPage, 여기는 언어와 상관없는 값만 둔다 (SPEC Q62)

/** 문의·개인정보 보호책임자 이메일. 푸터와 정책 본문의 {email} 자리에 들어간다 */
export const CONTACT_EMAIL = "kjw4840@gmail.com";

/** 정책 시행일. 본문을 바꾸면 같이 고친다 */
export const POLICY_EFFECTIVE_DATE = "2026-12-01";

/** 정책 페이지 종류 = 주소(/[lang]/privacy, /[lang]/terms)이자 메시지 묶음 이름의 앞부분 */
export const POLICY_PAGES = ["privacy", "terms"] as const;
export type PolicyPage = (typeof POLICY_PAGES)[number];

export interface PolicySection {
  heading: string;
  body: string[];
}

/** 본문 한 줄을 글·주소·이메일 조각으로 나눈다. 주소와 이메일은 링크로 그린다 */
export type PolicyPiece =
  { kind: "text"; text: string } | { kind: "url"; text: string } | { kind: "email"; text: string };

const LINKABLE = /(https?:\/\/[^\s),]+|\{email\})/g;

export function policyPieces(line: string): PolicyPiece[] {
  return line
    .split(LINKABLE)
    .filter((part) => part !== "")
    .map((part): PolicyPiece => {
      if (part === "{email}") return { kind: "email", text: CONTACT_EMAIL };
      if (/^https?:\/\//.test(part)) return { kind: "url", text: part };
      return { kind: "text", text: part };
    });
}

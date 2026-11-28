// 닉네임 기억하기. 입력 화면(M2-11)이 쓴다. 게스트 토큰과 따로 저장해 토큰이 만료돼도 닉네임은 남는다
import {
  checkNickname,
  pickNicknameLocale,
  randomNickname,
  type NicknameCheck,
} from "@hocade/shared";
import { currentLocale } from "./i18n/locale";

export const NICKNAME_STORAGE_KEY = "hocade.nickname";

type Store = Pick<Storage, "getItem" | "setItem">;

/**
 * 저장된 닉네임이 규칙에 맞으면 그것, 아니면 무작위 닉네임.
 * 무작위 닉네임의 언어는 지금 화면 언어를 따른다 (SPEC Q36, M6-1부터). ja 목록은 남아 있지만
 * 화면 언어가 ko·en뿐이라 지금은 뽑히지 않는다 (SPEC Q5)
 */
export function initialNickname(
  storage: Store = localStorage,
  language: string | undefined = currentLocale(),
  random?: () => number,
): { nickname: string; saved: boolean } {
  const saved = storage.getItem(NICKNAME_STORAGE_KEY);
  const check = saved === null ? null : checkNickname(saved);
  if (check?.ok) return { nickname: check.nickname, saved: true };
  return { nickname: randomNickname(pickNicknameLocale(language), random), saved: false };
}

/** 규칙에 맞으면 앞뒤 공백을 지운 값으로 저장한다 */
export function saveNickname(input: string, storage: Store = localStorage): NicknameCheck {
  const check = checkNickname(input);
  if (check.ok) storage.setItem(NICKNAME_STORAGE_KEY, check.nickname);
  return check;
}

import { LOCALE_GATE_SCRIPT } from "../lib/i18n/locale";

/**
 * 언어 없는 화면에서 고를 언어가 ko가 아니면 문구를 바꿀 때까지 화면을 가린다 (SPEC M10-15).
 * 첫 그림 전에 돌아야 하므로 `<head>`(없으면 `<body>` 맨 앞)에 인라인으로 둔다
 */
export function LocaleGateScript() {
  return <script dangerouslySetInnerHTML={{ __html: LOCALE_GATE_SCRIPT }} />;
}

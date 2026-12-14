// E2E 공용: 그린라이트에서 q번 문제의 초록이 켜지면 0.12초 뒤 스페이스를 누른다 (dev-green-light·green-light).
// 초록 뒤 1초 안에 눌러야 하는데, 부하가 걸리면 Playwright 왕복(상태 보기 → 키 누르기)만으로 1초를 넘긴다.
// 그래서 페이지 안에서 프레임마다 신호등을 보고 그 자리에서 키를 쏜다 (match.spec·stairs.ts와 같은 방식).
// 창구는 운영과 같다: window의 keydown을 createKeyboardInput이 읽고 이벤트 시각(timeStamp)을 누른 시각으로 쓴다
import type { Page } from "@playwright/test";

/** 신호등을 어디서 읽을지: 혼자 플레이 데모(window.__hocade.greenLight) 또는 방(씬 알림 sceneEvent) */
export type Source = "dev" | "room";

/** 초록을 처음 본 뒤 누르기까지 (0.1초 미만 실격에 걸리지 않게) */
export const PRESS_AFTER_MS = 120;

/**
 * 눌렀으면 true. 프레임이 1초 넘게 멈춰 초록을 한 번도 그리지 못하고 늦음으로 끝났으면 누르지 않고 false
 * (방 E2E처럼 창이 여럿이면 부하에서 생긴다. 사람 화면이 그렇게 멈추면 똑같이 늦음이다)
 */
export async function pressOnGreen(page: Page, q: number, source: Source): Promise<boolean> {
  return page.evaluate(
    ({ q, source, after }) =>
      new Promise<boolean>((resolve, reject) => {
        const read = (type: "lamps" | "mark") => {
          const h = window.__hocade;
          return source === "dev"
            ? (h?.greenLight?.() as Record<string, unknown> | undefined)?.[type]
            : h?.sceneEvent?.(type);
        };
        const lamps = () =>
          read("lamps") as { q: number; started: boolean; green: boolean } | undefined;
        const markQ = () => (read("mark") as { q: number } | undefined)?.q ?? -1;
        const giveUp = setTimeout(() => reject(new Error(`${q}번 문제 초록을 보지 못함`)), 20_000);
        const look = () => {
          const l = lamps();
          if (l?.q === q && l.started && l.green) {
            setTimeout(() => {
              window.dispatchEvent(new KeyboardEvent("keydown", { code: "Space" }));
              window.dispatchEvent(new KeyboardEvent("keyup", { code: "Space" }));
              clearTimeout(giveUp);
              resolve(true);
            }, after);
            return;
          }
          if (markQ() >= q) {
            clearTimeout(giveUp);
            resolve(false);
            return;
          }
          requestAnimationFrame(look);
        };
        look();
      }),
    { q, source, after: PRESS_AFTER_MS },
  );
}

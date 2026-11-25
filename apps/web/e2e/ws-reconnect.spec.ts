// M2-12: 네트워크가 끊겼다 돌아오면 같은 방·같은 자리로 자동 복귀한다
// 방 생성은 Cloudflare Turnstile 공개 테스트 키로 실제 확인 서버를 부른다 (SPEC Q41)
import { expect, test, type WebSocketRoute } from "@playwright/test";

test("네트워크 끊김 → 다시 연결되면 자동 복귀 (같은 자리)", async ({ page }) => {
  const created = await page.request.post("/api/rooms", {
    data: { turnstileToken: "XXXX.DUMMY.TOKEN.XXXX" },
  });
  expect(created.status()).toBe(201);
  const { code } = (await created.json()) as { code: string };

  // WebSocket을 가운데에서 이어 주다가, 테스트가 양쪽을 끊어 네트워크 끊김을 흉내 낸다
  const links: { page: WebSocketRoute; server: WebSocketRoute }[] = [];
  await page.routeWebSocket(/\/ws\//, (ws) => {
    links.push({ page: ws, server: ws.connectToServer() });
  });

  await page.goto(`/dev/ws?code=${code}`);
  const status = page.locator("[data-ws-status]");
  await expect(status).toHaveAttribute("data-ws-status", "open");
  await expect(status).toHaveAttribute("data-ws-opens", "1");
  await expect(page.locator("[data-ws-players]")).toHaveAttribute("data-ws-players", "1");
  const seatBefore = await page.locator("li").first().textContent();

  // 오프라인: 연결이 끊기고, 다시 붙으려 해도 티켓 요청이 실패한다
  await page.context().setOffline(true);
  const link = links.at(-1)!;
  await link.server.close();
  await link.page.close({ code: 1006 });
  await expect(status).toHaveAttribute("data-ws-status", "reconnecting");

  // 온라인으로 돌아오면 새 티켓으로 다시 붙어 같은 자리로 복귀
  await page.context().setOffline(false);
  await expect(status).toHaveAttribute("data-ws-status", "open", { timeout: 20_000 });
  await expect(status).toHaveAttribute("data-ws-opens", "2");
  await expect(page.locator("[data-ws-players]")).toHaveAttribute("data-ws-players", "1");
  await expect(page.locator("li").first()).toHaveText(seatBefore!);
  expect(links.length).toBe(2);
});

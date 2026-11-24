import { runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import type { GameRoom } from "../index";

describe("worker", () => {
  it("GET /api/health → 200 { ok: true }", async () => {
    const res = await exports.default.fetch("https://hocade.test/api/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  it("알 수 없는 /api 경로 → 404", async () => {
    const res = await exports.default.fetch("https://hocade.test/api/nope");
    expect(res.status).toBe(404);
  });
});

describe("GameRoom DO", () => {
  it("DO Storage에 쓰고 읽을 수 있다", async () => {
    const stub = env.GAME_ROOM.getByName("TEST");
    const value = await runInDurableObject(stub, async (_room: GameRoom, state) => {
      await state.storage.put("probe", 42);
      return state.storage.get<number>("probe");
    });
    expect(value).toBe(42);
  });
});

import { DurableObject } from "cloudflare:workers";

/** 짧은 방 코드 발급·조회·만료 (M2-4에서 구현) */
export class RoomHub extends DurableObject<Env> {}

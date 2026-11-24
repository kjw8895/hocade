import { DurableObject } from "cloudflare:workers";

/** 방 1개 = 인스턴스 1개. 연결·메시지 분배·저장/복구만 담당 (M2-7에서 구현) */
export class GameRoom extends DurableObject<Env> {}

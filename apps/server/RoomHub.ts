import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from "@hocade/shared";
import { DurableObject } from "cloudflare:workers";

/** 들어온 사람 없이 이만큼 지나면 코드 해제 (SPEC Q27) */
export const UNUSED_ROOM_TTL_MS = 10 * 60 * 1000;
/** 빈 코드를 찾는 최대 시도 횟수. 코드 92만 개 중 절반이 차도 실패 확률 ≈ 1e-6 */
const MAX_ATTEMPTS = 20;

/** 전역 인스턴스 하나만 쓴다. Worker는 env.ROOM_HUB.getByName(ROOM_HUB_NAME) 으로 부른다 */
export const ROOM_HUB_NAME = "global";

/**
 * 짧은 방 코드 ↔ GameRoom ID (ARCHITECTURE §6.1, INFRA §1).
 * 방마다 무작위 GameRoom ID를 만들어 코드에 묶는다. 코드로 DO 이름을 만들면 코드를 다시 쓸 때
 * 처음 만든 지역에 방이 고정되기 때문이다 (RESEARCH "Full Tilt 교훈").
 *
 * 만료 (SPEC Q27): 생성 후 10분 안에 아무도 들어오지 않으면 해제. 누가 들어오면 GameRoom이 activate()로
 * 만료를 풀고, 마지막 참가자의 재접속 유예가 끝나면 release()로 해제한다 (room/lobby.ts).
 * 둘 다 코드와 GameRoom ID가 함께 맞을 때만 바꾼다 (M7-18): 정리된 방이 늦게 온 티켓으로 깨어나도,
 * 그 사이 같은 코드를 받은 다른 방의 코드를 풀거나 지우지 못한다
 */
export class RoomHub extends DurableObject<Env> {
  private readonly sql: SqlStorage;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    // expires_at NULL = 사용 중(만료 없음)
    this.sql.exec(`CREATE TABLE IF NOT EXISTS rooms (
      code TEXT PRIMARY KEY,
      room_id TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      expires_at INTEGER
    )`);
  }

  /** 새 코드를 발급하고 GameRoom ID를 묶는다 */
  async create(): Promise<{ code: string; roomId: string }> {
    const now = Date.now();
    // SQL 호출은 동기라 확인~저장 사이에 다른 요청이 끼어들지 않는다
    for (let i = 0; i < MAX_ATTEMPTS; i++) {
      const code = randomCode();
      if (this.lookup(code, now)) continue;
      const roomId = this.env.GAME_ROOM.newUniqueId().toString();
      const expiresAt = now + UNUSED_ROOM_TTL_MS;
      this.sql.exec(
        "INSERT OR REPLACE INTO rooms (code, room_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
        code,
        roomId,
        now,
        expiresAt,
      );
      await this.scheduleCleanup(expiresAt);
      return { code, roomId };
    }
    throw new Error("room code space exhausted");
  }

  /** 코드에 묶인 GameRoom ID. 없거나 만료됐으면 null */
  resolve(code: string): string | null {
    return this.lookup(code, Date.now())?.room_id ?? null;
  }

  /** 첫 참가자가 들어오면 만료를 푼다. 코드가 없거나, 만료됐거나, 다른 방에 묶여 있으면 false */
  activate(code: string, roomId: string): boolean {
    if (this.lookup(code, Date.now())?.room_id !== roomId) return false;
    this.sql.exec(
      "UPDATE rooms SET expires_at = NULL WHERE code = ? AND room_id = ?",
      code,
      roomId,
    );
    return true;
  }

  /** 방이 정리되면 코드를 해제한다. 코드가 이미 다른 방에 묶여 있으면 그대로 둔다 */
  release(code: string, roomId: string): void {
    this.sql.exec("DELETE FROM rooms WHERE code = ? AND room_id = ?", code, roomId);
  }

  /** 만료된 코드를 지우고, 남은 만료 예정 중 가장 이른 시각에 다시 깨어난다 */
  override async alarm(): Promise<void> {
    const now = Date.now();
    this.sql.exec("DELETE FROM rooms WHERE expires_at IS NOT NULL AND expires_at <= ?", now);
    const next = this.sql
      .exec<{ next: number | null }>(
        "SELECT MIN(expires_at) AS next FROM rooms WHERE expires_at IS NOT NULL",
      )
      .one().next;
    if (next !== null) await this.ctx.storage.setAlarm(next);
  }

  private lookup(code: string, now: number): { room_id: string } | null {
    const row = this.sql
      .exec<{ room_id: string; expires_at: number | null }>(
        "SELECT room_id, expires_at FROM rooms WHERE code = ?",
        code,
      )
      .toArray()[0];
    if (!row) return null;
    if (row.expires_at !== null && row.expires_at <= now) return null;
    return row;
  }

  /** 알람이 없거나 더 늦게 잡혀 있으면 at으로 당긴다 */
  private async scheduleCleanup(at: number): Promise<void> {
    const current = await this.ctx.storage.getAlarm();
    if (current === null || current > at) await this.ctx.storage.setAlarm(at);
  }
}

const N = ROOM_CODE_ALPHABET.length;
/** 256은 31로 나누어떨어지지 않으므로 이 값(31×8=248) 이상인 바이트는 버려 문자 치우침을 없앤다 */
const BYTE_LIMIT = 256 - (256 % N);

export function randomCode(): string {
  let code = "";
  while (code.length < ROOM_CODE_LENGTH) {
    for (const b of crypto.getRandomValues(new Uint8Array(ROOM_CODE_LENGTH * 2))) {
      if (b < BYTE_LIMIT && code.length < ROOM_CODE_LENGTH)
        code += ROOM_CODE_ALPHABET.charAt(b % N);
    }
  }
  return code;
}

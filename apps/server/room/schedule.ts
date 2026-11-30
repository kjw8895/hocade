import type { RoomEvent } from "./context";

/**
 * 방 예약 목록 (ARCHITECTURE §6.1, ADR-12). DO SQLite에 행으로 두고, DO alarm은 가장 이른 예약 하나에만 건다.
 * DO alarm은 하나뿐이므로 alarm을 거는 곳은 이 클래스의 rearm 한 곳이다
 */
export class Scheduler {
  private readonly sql: SqlStorage;

  constructor(private readonly storage: DurableObjectStorage) {
    this.sql = storage.sql;
    this.ensureTable();
  }

  /** 예약 표를 만든다. storage.deleteAll()로 방을 정리한 뒤에도 다시 부른다 */
  ensureTable(): void {
    this.sql.exec(`CREATE TABLE IF NOT EXISTS room_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      at INTEGER NOT NULL,
      kind TEXT NOT NULL,
      key TEXT NOT NULL,
      data TEXT NOT NULL
    )`);
  }

  /** kind·key가 같은 예약은 바꿔 쓴다 */
  async add(at: number, event: RoomEvent): Promise<void> {
    const key = event.key ?? "";
    this.sql.exec("DELETE FROM room_events WHERE kind = ? AND key = ?", event.kind, key);
    this.sql.exec(
      "INSERT INTO room_events (at, kind, key, data) VALUES (?, ?, ?, ?)",
      at,
      event.kind,
      key,
      JSON.stringify(event.data ?? null),
    );
    await this.rearm();
  }

  /** kind의 예약이 하나라도 걸려 있는지 */
  has(kind: string): boolean {
    return (
      this.sql.exec("SELECT 1 FROM room_events WHERE kind = ? LIMIT 1", kind).toArray().length > 0
    );
  }

  async cancel(kind: string, key?: string): Promise<void> {
    if (key === undefined) this.sql.exec("DELETE FROM room_events WHERE kind = ?", kind);
    else this.sql.exec("DELETE FROM room_events WHERE kind = ? AND key = ?", kind, key);
    await this.rearm();
  }

  /**
   * at ≤ now인 예약을 시각 순(같은 시각은 등록 순)으로 실행하고 지운다.
   * 한 예약이 실패해도 로그만 남기고 지운 뒤 다음으로 넘어간다 (실패한 예약이 알람 재시도를 붙잡지 않게).
   * 앞 예약의 처리 중에 취소된 예약은 실행하지 않는다
   */
  async runDue(now: number, run: (kind: string, data: unknown) => unknown): Promise<void> {
    const due = this.sql
      .exec<{ id: number; kind: string; data: string }>(
        "SELECT id, kind, data FROM room_events WHERE at <= ? ORDER BY at, id",
        now,
      )
      .toArray();
    for (const event of due) {
      const stillThere =
        this.sql.exec("SELECT 1 FROM room_events WHERE id = ?", event.id).toArray().length > 0;
      if (!stillThere) continue;
      try {
        await run(event.kind, JSON.parse(event.data));
      } catch (err) {
        // data에는 참가자 id가 들어 있을 수 있어 kind만 남긴다
        console.error(`room event failed: ${event.kind}`, err);
      }
      this.sql.exec("DELETE FROM room_events WHERE id = ?", event.id);
    }
    await this.rearm();
  }

  /** 남은 예약 중 가장 이른 시각에 alarm을 맞춘다. 없으면 alarm을 지운다 */
  private async rearm(): Promise<void> {
    const { next } = this.sql
      .exec<{ next: number | null }>("SELECT MIN(at) AS next FROM room_events")
      .one();
    if (next === null) await this.storage.deleteAlarm();
    else await this.storage.setAlarm(next);
  }
}

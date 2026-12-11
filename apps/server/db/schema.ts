// D1 판 기록 (SPEC M7-21, ARCHITECTURE §10). 시작된 경기만 남긴다. 표를 바꾸면 `pnpm --filter @hocade/server db:generate`로
// 마이그레이션 SQL(apps/server/drizzle/)을 만들고, 원격은 배포 전에 사용자가 적용한다 (INFRA §4)
// 게스트 기록은 90일 뒤 크론이 지운다 (index.ts scheduled, 개인정보처리방침 2절)
import { index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

/** 판 하나. 시작할 때 만들고 끝날 때 채운다 */
export const matches = sqliteTable(
  "matches",
  {
    /** 판 ID: 시작 시각(UTC yyyyMMddHHmmss)-무작위 6자 (room/match.ts newMatchId, Analytics Engine blob5와 같은 값) */
    id: text("id").primaryKey(),
    /** 방(DO) 고유 ID. 다시 쓰이지 않아 한 방의 연속 판을 묶는다 */
    roomId: text("room_id").notNull(),
    /** 4자리 방 코드. 방이 닫히면 다른 방이 다시 쓴다 */
    roomCode: text("room_code").notNull(),
    startedAt: integer("started_at").notNull(),
    /**
     * 최종 결과에 들어간 시각, abandoned면 마지막 사람이 빠진 시각. 진행 중이거나 기록을 잃었으면 null
     * (playing으로 남은 판은 INFRA §7 판 기록 참고)
     */
    endedAt: integer("ended_at"),
    /** playing → finished, 경기 중 모두 나가 방이 닫히면 abandoned */
    status: text("status", { enum: ["playing", "finished", "abandoned"] }).notNull(),
    /** 시작한 방장의 player_ref */
    hostRef: text("host_ref").notNull(),
    playerCount: integer("player_count").notNull(),
    /** 설정 라운드 수 */
    roundCount: integer("round_count").notNull(),
    /** 방 설정 난이도 (라운드가 실제로 쓴 값은 match_rounds) */
    difficulty: text("difficulty").notNull(),
  },
  (t) => [index("matches_started_at").on(t.startedAt)],
);

/** 한 판의 한 사람. 그 판에서 빠질 때(도중 이탈 또는 최종 결과) 채운다 */
export const matchPlayers = sqliteTable(
  "match_players",
  {
    matchId: text("match_id")
      .notNull()
      .references(() => matches.id, { onDelete: "cascade" }),
    /** 게스트 ID (회원이 생기면 회원 ID, SPEC Q102 ②) */
    playerRef: text("player_ref").notNull(),
    playerKind: text("player_kind", { enum: ["guest"] }).notNull(),
    /** 시작 때 닉네임 */
    nickname: text("nickname").notNull(),
    /** 접속 요청 User-Agent로 본 기기 (device.ts) */
    device: text("device", { enum: ["pc", "mobile", "tablet", "unknown"] }).notNull(),
    /** 앱 안 브라우저, 아니면 "" */
    inApp: text("in_app", {
      enum: ["kakaotalk", "instagram", "facebook", "naver", "line", ""],
    }).notNull(),
    /** 접속 요청 request.cf.country (Cloudflare가 IP에서 뽑은 두 글자), 모르면 XX (device.ts, SPEC M7-22) */
    country: text("country").notNull().default("XX"),
    /** 시작 때 방장이면 true */
    isHost: integer("is_host", { mode: "boolean" }).notNull(),
    /** 그 판에서 빠진 시각 (끝까지 하면 최종 결과 시각). 진행 중이면 null */
    leftAt: integer("left_at"),
    endReason: text("end_reason", { enum: ["finished", "grace", "kick", "leave"] }),
    /** 끝까지 한 사람만 */
    finalRank: integer("final_rank"),
    score: integer("score"),
  },
  (t) => [
    primaryKey({ columns: [t.matchId, t.playerRef] }),
    index("match_players_player_ref").on(t.playerRef),
  ],
);

/** 한 판의 라운드. 카운트다운에 들어갈 때 만든다 */
export const matchRounds = sqliteTable(
  "match_rounds",
  {
    matchId: text("match_id")
      .notNull()
      .references(() => matches.id, { onDelete: "cascade" }),
    /** 1부터 */
    roundNo: integer("round_no").notNull(),
    gameId: text("game_id").notNull(),
    gameVersion: integer("game_version").notNull(),
    /** pick: 방장이 직접 지정, random: 무작위로 뽑힘 */
    source: text("source", { enum: ["pick", "random"] }).notNull(),
    /** 라운드가 실제로 쓴 난이도 */
    difficulty: text("difficulty").notNull(),
    /** 라운드 결과 순위표 인원. 결과 전이면 null */
    playerCount: integer("player_count"),
  },
  (t) => [primaryKey({ columns: [t.matchId, t.roundNo] })],
);

/** 무작위 라운드가 있는 판에서 무작위에서 뺀 게임 */
export const matchExcluded = sqliteTable(
  "match_excluded",
  {
    matchId: text("match_id")
      .notNull()
      .references(() => matches.id, { onDelete: "cascade" }),
    gameId: text("game_id").notNull(),
  },
  (t) => [primaryKey({ columns: [t.matchId, t.gameId] })],
);

/**
 * 오늘의 도전 기록 (SPEC M10-9). 게스트 1명의 그날 첫 시작 판 하나. 시작할 때 만들고, 완주하면 시간을 채운다.
 * 두 번째부터는 연습이라 남기지 않는다. 90일 뒤 크론이 지운다 (index.ts scheduled)
 */
export const dailyRecords = sqliteTable(
  "daily_records",
  {
    /** 한국 날짜 YYYY-MM-DD (packages/games/daily.ts dailyDateKey) */
    date: text("date").notNull(),
    gameId: text("game_id").notNull(),
    /** 게스트 ID */
    playerRef: text("player_ref").notNull(),
    /** 시작할 때 닉네임. 랭킹에 보인다 */
    nickname: text("nickname").notNull(),
    /** 서버가 시작 요청을 받은 시각 */
    startedAt: integer("started_at").notNull(),
    /** 서버가 잰 풀이 시간(ms). 못 풀었으면 null */
    timeMs: integer("time_ms"),
    /** 완주를 받은 서버 시각. 같은 시간이면 먼저 낸 사람이 높은 순위 */
    finishedAt: integer("finished_at"),
  },
  (t) => [
    primaryKey({ columns: [t.date, t.playerRef] }),
    index("daily_records_rank").on(t.date, t.timeMs, t.finishedAt),
    index("daily_records_started_at").on(t.startedAt),
  ],
);

/**
 * 오늘의 도전 일정 (SPEC M10-9). 그날 첫 요청 때 서버가 정해 넣고(지난 게임의 다음 게임, 날짜 시드),
 * 그 뒤로는 이 값을 쓴다. 미리 넣어 둔 행이 있으면 그 값을 쓴다. 개인정보가 없어 지우지 않는다
 */
export const dailyChallenges = sqliteTable("daily_challenges", {
  /** 한국 날짜 YYYY-MM-DD */
  date: text("date").primaryKey(),
  /** packages/games/daily.ts DAILY_GAMES 안의 게임 */
  gameId: text("game_id").notNull(),
  /** 32비트 부호 없는 정수 */
  seed: integer("seed").notNull(),
  createdAt: integer("created_at").notNull(),
});

// 클라이언트 ↔ GameRoom 메시지 (ARCHITECTURE §8). 받은 메시지는 전부 여기 스키마로 검증한 뒤 처리한다
import { z } from "zod";

/**
 * 메시지 모양이나 의미가 바뀌면 올린다 (review-checklist 2-4).
 * 8: 로비 나가기 `leave` (SPEC M5-56) — 이전 서버는 모르는 메시지라 badMessage로 거부한다
 * 9: 설정 `excluded`(무작위에서 뺄 게임, SPEC M5-74)
 * 10: 판형 공유 판 `board`, round `players`(경기 시작 인원) (SPEC M5-85, ADR-48)
 * 11: 이모지 반응 id `like`→`tease`, `clown`→`smirk`, 반응은 로비·라운드 결과·최종 결과에서만 (SPEC M7-14, Q30)
 * 12: lane input의 닿음 주장 `c` (SPEC M5-104, ADR-53) — 이전 서버는 모르는 필드라 넘김이 확정되지 않는다
 */
export const PROTOCOL_VERSION = 12;

// ── 공통 값 ────────────────────────────────────────────

export const MAX_PLAYERS = 12;
export const MIN_CAPACITY = 2;
export const MAX_ROUNDS = 5;

/** guestId(M2-2), 회원 id(M8) 모두 이 형식 */
export const PlayerIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
/** 게임 id ("gugudan") 또는 "random" */
const GameIdSchema = z.string().regex(/^[a-z0-9-]{1,32}$/);
const DifficultySchema = z.string().regex(/^[a-z0-9-]{1,16}$/);
/** 이모지 반응 8종 (SPEC Q30). 화면에 그릴 그림은 웹 lib/reactions.ts */
export const EMOJI_IDS = [
  "tease",
  "laugh",
  "scream",
  "cry",
  "think",
  "clap",
  "poop",
  "smirk",
] as const;
export const EmojiIdSchema = z.enum(EMOJI_IDS);
export type EmojiId = z.infer<typeof EmojiIdSchema>;
/** 반응은 연결당 windowMs 안에 count번까지. 넘는 것은 무시한다 (SPEC Q30) */
export const REACTION_LIMIT = { count: 3, windowMs: 1000 } as const;
const RoundNoSchema = z.number().int().min(1).max(MAX_ROUNDS); // 1부터

/** 방 코드 문자: 숫자·영대문자 36자에서 헷갈리는 0·O·1·I·L을 뺀 31자 */
export const ROOM_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const ROOM_CODE_LENGTH = 4;
export const RoomCodeSchema = z
  .string()
  .regex(new RegExp(`^[${ROOM_CODE_ALPHABET}]{${ROOM_CODE_LENGTH}}$`));

/** 사용자가 입력한 코드를 대문자로 바꿔 검사한다. 형식이 틀리면 null */
export function normalizeRoomCode(input: string): string | null {
  const code = input.trim().toUpperCase();
  return RoomCodeSchema.safeParse(code).success ? code : null;
}

export const RoomSettingsSchema = z.object({
  /** 정원 2~12 (SPEC Q12). 현재 인원보다 작은지는 lobby가 검사한다 */
  capacity: z.number().int().min(MIN_CAPACITY).max(MAX_PLAYERS),
  /** 라운드별 게임 id 또는 "random", 1~5개 (SPEC Q13·Q14) */
  rounds: z.array(GameIdSchema).min(1).max(MAX_ROUNDS),
  difficulty: DifficultySchema,
  /**
   * 무작위 라운드에 나오지 않게 뺀 게임 id (SPEC M5-74). 지정 라운드에는 영향이 없다.
   * 이 필드가 없던 저장분은 빈 목록
   */
  excluded: z.array(GameIdSchema).max(64).default([]),
});
export type RoomSettings = z.infer<typeof RoomSettingsSchema>;

// ── 클라이언트 → 서버 ──────────────────────────────────

/**
 * input 메시지 하나에 실을 수 있는 틱(걸음) 수. lane은 평소 걸음 tickRate / snapshotRate개(인내의 계단 3개)를 묶고,
 * 밀린 걸음을 따라잡을 때 이만큼씩 나눠 보낸다. 한 무대형은 4개를 넘겨 보내지 않는다 (SPEC M5-52에서 4 → 12)
 */
export const INPUT_MAX_PER_MESSAGE = 12;

export const ClientMsgSchema = z.discriminatedUnion("t", [
  z.object({
    t: z.literal("hello"),
    v: z.number().int().min(0),
    ticket: z.string().min(1).max(2048),
    client: z.object({
      platform: z.enum(["web", "ios", "android"]),
      build: z.string().min(1).max(32),
    }),
  }),
  z.object({ t: z.literal("settings"), settings: RoomSettingsSchema }),
  z.object({ t: z.literal("start") }),
  z.object({
    t: z.literal("answer"),
    round: RoundNoSchema,
    q: z.number().int().min(0).max(9999),
    a: z.unknown(),
  }),
  z.object({
    t: z.literal("input"),
    /** i[0]의 번호. 틱마다 1씩 늘고, 서버는 받은 순서대로 틱마다 하나씩 쓴다 (ADR-23) */
    seq: z.number().int().min(0),
    /** 연속된 틱의 입력 (보통 틱마다 하나씩 초당 20회, INPUT_BATCH). 한 메시지에 최대 INPUT_MAX_PER_MESSAGE틱 */
    i: z.array(z.unknown()).min(1).max(INPUT_MAX_PER_MESSAGE),
    /**
     * 이 입력을 만들 때 화면에 상대를 그리던 서버 틱. 서버는 (이 입력을 쓰는 틱 − view)만큼 이 사람의 판정을 되감는다
     * (MAX_REWIND_TICKS로 자른다, M4-22). 없으면 되감지 않는다
     */
    view: z.number().int().min(0).optional(),
    /**
     * lane 닿음 주장 (SPEC M5-104, ADR-53): 묶음 안 k번째 걸음(seq + k)의 몸이 그때 화면에 그리던 to의 걸음 m 몸에 닿았다.
     * 서버는 그 걸음을 적용한 뒤 두 몸으로 게임 touch를 다시 돌려 확정한다 (LaneTouchClaim)
     */
    c: z
      .array(
        z.object({
          k: z
            .number()
            .int()
            .min(0)
            .max(INPUT_MAX_PER_MESSAGE - 1),
          to: PlayerIdSchema,
          m: z.number().int().min(0),
        }),
      )
      .max(INPUT_MAX_PER_MESSAGE)
      .optional(),
  }),
  z.object({ t: z.literal("ping"), c: z.number() }),
  z.object({ t: z.literal("kick"), target: PlayerIdSchema }),
  /** 로비에서 직접 나가기. 유예 없이 자리를 바로 뺀다 (SPEC M5-56). 경기 중에는 무시된다 */
  z.object({ t: z.literal("leave") }),
  z.object({ t: z.literal("rematch") }),
  z.object({ t: z.literal("react"), e: EmojiIdSchema }),
]);
export type ClientMsg = z.infer<typeof ClientMsgSchema>;

// ── 서버 → 클라이언트 ──────────────────────────────────

export const RoomPhaseSchema = z.enum(["lobby", "countdown", "playing", "roundResult", "final"]);
export type RoomPhase = z.infer<typeof RoomPhaseSchema>;

/**
 * 이모지 반응을 보내고 받는 페이즈 (SPEC Q30, M7-14). 카운트다운·플레이 중에는 없다.
 * 라운드 결과는 앞부분 공개 구간(manifest.revealSec)까지 포함한다. 서버 판정과 웹 표시가 같은 목록을 읽는다
 */
export const REACTION_PHASES: readonly RoomPhase[] = ["lobby", "roundResult", "final"];
export const reactionsOpen = (phase: RoomPhase): boolean => REACTION_PHASES.includes(phase);

export const RoomPlayerSchema = z.object({
  id: PlayerIdSchema,
  nickname: z.string().min(1).max(64),
  /** 색상·시작 위치용 자리 번호 0~11 */
  index: z
    .number()
    .int()
    .min(0)
    .max(MAX_PLAYERS - 1),
  /** false면 재접속 유예 중 */
  connected: z.boolean(),
});
export type RoomPlayer = z.infer<typeof RoomPlayerSchema>;

/** 클라이언트가 보는 방 상태. players는 입장 순서 */
export const RoomViewSchema = z.object({
  code: RoomCodeSchema,
  phase: RoomPhaseSchema,
  /**
   * 지금 페이즈가 끝나는 서버 절대 시각(ms). lobby에서는 null. 페이즈가 바뀔 때마다 phase와 같은 patch로 온다 (SPEC Q44).
   * 클라이언트는 시간 동기화 오프셋으로 남은 시간을 그린다 (표시용, 판정은 서버)
   */
  endsAt: z.number().nullable(),
  hostId: PlayerIdSchema,
  players: z.array(RoomPlayerSchema).max(MAX_PLAYERS),
  settings: RoomSettingsSchema,
});
export type RoomView = z.infer<typeof RoomViewSchema>;

export const ErrorCodeSchema = z.enum([
  "badMessage", // 스키마 검증 실패
  "badTicket", // 티켓 위조·만료·다른 방
  "notHost", // 방장만 할 수 있는 동작
  "badSettings", // 설정 값이 현재 방에 맞지 않음 (정원 < 현재 인원 등)
  "roomFull", // 정원 초과. 보낸 뒤 연결 종료 (SPEC Q32)
  "kicked", // 강퇴됨. 보낸 뒤 연결 종료
  "replaced", // 같은 참가자가 다른 창에서 접속해 자리를 넘김. 보낸 뒤 연결 종료, 자동 재접속하지 않는다 (SPEC Q38)
]);
export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

/** 순위 한 줄 (game.ts RankEntry). 서버는 경기 중 라운드 순위를 이 모양으로 저장한다 */
export const RankEntrySchema = z.object({
  playerId: PlayerIdSchema,
  rank: z.number().int().min(1),
  value: z.number(),
  /** 순위와 함께 보여 줄 기록(ms). 선택 필드라 이전 클라이언트는 버리고 value만 보여 준다 */
  record: z.number().optional(),
  /** 보여 줄 기록이 없다 (못 끝냄). 선택 필드라 이전 클라이언트는 버리고 value를 보여 준다 */
  noRecord: z.literal(true).optional(),
  /** 탈락 (SPEC Q94). rank는 이미 꼴찌라 선택 필드다. 이전 클라이언트는 버리고 기록·오차를 보여 준다 */
  eliminated: z.literal(true).optional(),
});

export const ServerMsgSchema = z.discriminatedUnion("t", [
  z.object({
    t: z.literal("welcome"),
    you: PlayerIdSchema,
    state: RoomViewSchema,
    serverTime: z.number(),
  }),
  z.object({ t: z.literal("state"), patch: RoomViewSchema.partial() }),
  z.object({
    t: z.literal("round"),
    round: RoundNoSchema,
    gameId: GameIdSchema,
    gameVersion: z.number().int().min(1),
    seed: z.number().int(),
    difficulty: DifficultySchema,
    endsAt: z.number(),
    /**
     * 경기 시작 인원 (SPEC Q19). 판 크기를 인원으로 정하는 판형 게임(땅따먹기)이 서버와 같은 판을 만드는 데 쓴다
     * (`BoardRules.board`의 playerCount, SPEC M5-85). 없으면(이전 서버) 지금 인원으로 대신한다
     */
    players: z.number().int().min(1).max(MAX_PLAYERS).optional(),
  }),
  /**
   * 판형 공유 판 (SPEC M5-85, ADR-48). 공유 판이 있는 게임만, 판이 바뀌면 모아서 BOARD_SEND_MS마다 모두에게 보낸다.
   * ack는 참가자별로 이 판에 반영된 수의 개수 = 다음에 받을 q. 브라우저는 이보다 뒤의 내 수만 판 위에 겹쳐 그린다
   */
  z.object({
    t: z.literal("board"),
    round: RoundNoSchema,
    s: z.unknown(),
    ack: z.record(PlayerIdSchema, z.number().int().min(0)),
  }),
  z.object({
    t: z.literal("snap"),
    tick: z.number().int().min(0),
    s: z.unknown(),
    /** 참가자별로 이 스냅샷에 반영된 마지막 입력 seq. 브라우저 예측이 아직 반영 안 된 입력을 구분한다 (ADR-23) */
    ack: z.record(PlayerIdSchema, z.number().int().min(0)).optional(),
    /** 참가자별로 서버가 지금 쓰는 되감기 틱 수 (0은 뺀다). 브라우저 예측이 상대의 찌르기를 서버처럼 되감는다 (M4-22) */
    lag: z.record(PlayerIdSchema, z.number().int().min(0)).optional(),
  }),
  z.object({
    t: z.literal("result"),
    ranking: z.array(RankEntrySchema),
    scores: z.record(PlayerIdSchema, z.number()),
  }),
  z.object({ t: z.literal("pong"), c: z.number(), s: z.number() }),
  z.object({ t: z.literal("error"), code: ErrorCodeSchema }),
  z.object({ t: z.literal("upgradeRequired"), minBuild: z.string().min(1).max(32) }),
  z.object({ t: z.literal("reaction"), from: PlayerIdSchema, e: EmojiIdSchema }),
  /** 경기 중 입장 대기 (SPEC Q7) */
  z.object({ t: z.literal("waiting"), reason: z.literal("matchInProgress") }),
]);
export type ServerMsg = z.infer<typeof ServerMsgSchema>;

// ── 파싱 ───────────────────────────────────────────────

/** WebSocket 원문(JSON 문자열)을 검증한다. 형식이 틀리면 null */
export function parseClientMsg(raw: unknown): ClientMsg | null {
  return parseWith(ClientMsgSchema, raw);
}

export function parseServerMsg(raw: unknown): ServerMsg | null {
  return parseWith(ServerMsgSchema, raw);
}

function parseWith<T>(schema: z.ZodType<T>, raw: unknown): T | null {
  if (typeof raw !== "string") return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  const result = schema.safeParse(data);
  return result.success ? result.data : null;
}

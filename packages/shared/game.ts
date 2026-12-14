// 게임 계약 (ARCHITECTURE §5). 서버·웹 양쪽에서 쓰므로 Phaser는 타입으로만 참조한다.
import type Phaser from "phaser";
import type { Rng } from "./rng";

// ── 공통 ────────────────────────────────────────────────

export type PlayerId = string;

/**
 * 게임 형태 (ARCHITECTURE §5, ADR-47). 큰 묶음 둘 아래 세부 형태가 둘씩 있다 (GameGroup).
 * - 문제 풀이형(solve): 문제열형(parallel) 같은 문제열을 각자 푼다 · 판형(board) 라운드에 판 하나를 모두 같이 받고 각자 수를 둔다
 * - 실시간형(live): 한 무대형(realtime) 한 무대에서 실시간으로 겨룬다 ·
 *   각자 진행형(lane) 같은 무대를 실시간으로 달리지만 서로 부딪히지 않아, 서버가 사람마다 자기 입력 순서대로 진행한다
 */
export type GameKind = "parallel" | "board" | "realtime" | "lane";

/**
 * 게임 형태의 큰 묶음 (SPEC M5-84).
 * solve(문제 풀이형): answer 메시지로 답·수를 보내고, 라운드 상태를 DO Storage에 저장한다. 틱이 없다.
 * live(실시간형): input 메시지와 틱 스냅샷으로 진행하고, 라운드 상태는 메모리에만 둔다.
 * 묶음으로 갈리는 판단은 gameGroup으로 하고, 세부 형태마다 다른 것(runner, net, allDoneEndSec 등)은 kind로 가른다
 */
export type GameGroup = "solve" | "live";

export const GAME_GROUP: Readonly<Record<GameKind, GameGroup>> = {
  parallel: "solve",
  board: "solve",
  realtime: "live",
  lane: "live",
};

/**
 * 게임의 큰 묶음. 실시간형(live)은 카운트다운 끝에 게임 화면을 먼저 보여 주고 3·2·1을 겹쳐 다같이 준비하게 한다
 * (SPEC M5-35·M5-37). 문제 풀이형은 첫 문제가 미리 보여서 하지 않는다
 */
export const gameGroup = (manifest: GameManifest | undefined): GameGroup | undefined =>
  manifest ? GAME_GROUP[manifest.kind] : undefined;

/**
 * 설명이 끝난 뒤 **따로** 그 게임의 화면을 띄우고 3·2·1만 겹치는 시간 (SPEC Q43, M5-42: 설명 10초 + 준비 3초).
 * 서버(room/match.ts)가 카운트다운 길이에 더하고, 웹(MatchScreen)이 남은 시간으로 가른다
 */
export const STAGE_READY_MS = 3_000;

/** 라운드 결과 화면 길이 (SPEC Q18). 공개 시간(`revealSec`)이 있는 게임은 그 앞에 공개가 붙는다 */
export const ROUND_RESULT_MS = 6_000;

/**
 * roundResult 페이즈 길이 = 공개(`manifest.revealSec`) + 결과 6초 (SPEC M5-62). 서버(room/match.ts)가 이 길이로
 * 마감을 잡고, 웹(MatchScreen)은 마감 − ROUND_RESULT_MS까지를 공개로 본다
 */
export const roundResultMs = (manifest: GameManifest | undefined) =>
  (manifest?.revealSec ?? 0) * 1000 + ROUND_RESULT_MS;

/** 카운트다운 중 **마지막 이만큼**부터 큰 숫자를 센다 (앞쪽은 숫자 없이 설명만, 사용자 결정 M5-42) */
export const COUNT_FROM_MS = 5_000;

/**
 * 표준 입력 액션 (ARCHITECTURE §11.3). 게임은 필요한 것만 매니페스트에 선언한다.
 * run은 버튼이 아니라 이동 2연타 동작이라 터치 버튼이 생기지 않는다 (move와 함께 선언).
 * direction·number는 터치 UI를 자동 배치하지 않는다 — 씬이 직접 그린다.
 * pointer는 캔버스 안을 누르는(클릭·탭) 게임이 선언한다. 표준 입력 값은 없고 씬이 Phaser 포인터 이벤트로 받는다 (만국기·카드 짝맞추기)
 */
export type InputAction =
  "move" | "action1" | "action2" | "number" | "run" | "direction" | "pointer";

/** direction 액션이 내는 방향 하나 */
export type Dir = "left" | "right" | "up" | "down";

/** lib/input이 키보드·터치를 바꿔 만드는 표준 입력 */
export interface StandardInput {
  /** 이동 방향, 각 축 -1 ~ 1 */
  move?: { x: number; y: number };
  action1?: boolean;
  /**
   * 지난 read() 이후 action1을 처음 누른 순간의 `performance.now()` 기준 시각 (에지, DOM 이벤트의 timeStamp).
   * 화면 갱신 주기와 상관없이 누른 시각이 필요한 게임(10초세기)이 쓴다. 누르지 않았으면 없다
   */
  action1At?: number;
  action2?: boolean;
  /**
   * 지난 read() 이후 누른 방향을 **누른 순서 그대로** (에지).
   * move와 달리 누르고 있어도 한 번만 들어온다 — 문제 풀이형 공통 규칙 (docs/GAMES.md "문제 풀이형 공통 규칙 › 조작")
   */
  dirs?: readonly Dir[];
  /** 지금 눌려 있는 숫자 키 중 마지막 것(상태). 여러 자리 입력에는 keys를 쓴다 */
  number?: number;
  /**
   * 지난 read() 이후 누른 숫자·제출·지우기를 **누른 순서 그대로** (에지).
   * 한 번 읽는 사이에 "7 제출 8 제출"이 들어올 수 있으므로 종류별 플래그로는 표현할 수 없다
   */
  keys?: readonly NumberKey[];
  /** 달리기 중: 이동 2연타로 켜지고 이동을 멈추면 꺼진다. 달리면 무엇이 달라지는지는 게임 규칙이 정한다 */
  run?: boolean;
}

/** number 액션의 에지 입력 한 건 */
export type NumberKey = { t: "digit"; d: number } | { t: "submit" } | { t: "back" };

/** 경기에 참가하는 자리. index(0~11)는 색상·시작 위치에 쓴다 */
export interface PlayerSlot {
  id: PlayerId;
  index: number;
}

/** 한 틱의 입력 모음. 이번 틱에 입력이 없는 사람은 키가 없다 */
export type InputFrame<I> = Readonly<Record<PlayerId, I>>;

/** 라운드 순위 한 줄. rank는 1부터, 동점이면 같은 rank. value는 manifest.scoring.metric 값 */
export interface RankEntry {
  playerId: PlayerId;
  rank: number;
  value: number;
  /**
   * 순위와 함께 보여 줄 게임 기록(ms). 순위·점수 계산에는 쓰지 않는다.
   * 10초세기는 value가 오차, record가 멈춘 기록이다 (ParallelRules.record)
   */
  record?: number;
  /**
   * 보여 줄 기록이 없다 (인내의 계단: 제한시간 안에 못 오름). 화면은 값 글 없이 순위만 보여 준다.
   * value는 순위·점수 계산에 쓰이지 않는 자리값이다
   */
  noRecord?: true;
  /**
   * 탈락 (SPEC Q94, ADR-38. 판형: 눈치 숫자의 겹침·미선택 등). rank는 인원 수(공동 꼴찌)라 0점이다.
   * value·record는 보여 주기만 한다
   */
  eliminated?: true;
}

/** 문제열형 답안 채점 결과 한 건. atMs는 라운드 시작 기준 제출 시각 */
export interface AnswerResult {
  q: number;
  correct: boolean;
  atMs: number;
  /** 게임이 답에서 뽑은 값 (ParallelRules.value). 10초세기는 브라우저가 잰 기록(ms) */
  value?: number;
}

// ── 5.1 매니페스트 ─────────────────────────────────────

export interface GameManifest<D extends string = string> {
  id: string;
  /** 규칙이 바뀌면 증가 (클라이언트 호환 판단) */
  version: number;
  kind: GameKind;
  /**
   * 방 인원이 이 범위를 벗어나면 후보에서 제외 (조 나누기 없음, SPEC Q20). max ≤ 12.
   * solo: true면 min이 더 커도 혼자(1명)는 할 수 있다. 그 사이 인원은 안 된다 (눈치 숫자: 1명·3~12명, SPEC Q17)
   */
  players: { min: number; max: number; solo?: true };
  /** 난이도가 하나뿐이면 방 설정을 무시한다 (SPEC Q3) */
  difficulties: readonly D[];
  defaultDifficulty: D;
  /** 제한시간 */
  durationSec: number;
  scoring: {
    /** points: 점수 "7점", time·survival: ms를 초로, number: 숫자 그대로 "7" (눈치 숫자가 고른 숫자) */
    metric: "points" | "time" | "survival" | "number";
    order: "desc" | "asc";
    tieBreak: "earliest" | "shared";
    /**
     * 화면의 소수 자리. points(1·2): value는 정수로 두고 10^decimals로 나눠 보여 준다 (원 그리기: value 873 → "87.3%",
     * SPEC Q135). time(1~3): ms를 초로 보여 줄 소수 자리, 없으면 2 (그린라이트: 287 → "0.287초", SPEC Q136).
     * 순위·동점은 정수 value로 정한다
     */
    decimals?: 1 | 2 | 3;
  };
  /**
   * actions: 쓰는 입력. touchButtons: false면 action1·action2를 선언해도 터치 기기에 버튼을 자동으로 그리지 않는다
   * (키보드로만 쓰고 터치는 씬이 캔버스 안에 직접 버튼을 그리는 게임. 눈치 숫자의 가리기: Space와 씬 버튼).
   * touchButton: "center"면 조이스틱 없이 버튼 하나만 쓰는 게임에서 그 버튼을 화면 아래 가운데에 크게(지름 144px) 그린다
   * (연타 게임. 달리기, SPEC M5-109)
   */
  input: { actions: readonly InputAction[]; touchButtons?: false; touchButton?: "center" };
  /**
   * 무대 밝기. 씬 배경과 화면에 겹치는 조작부(TouchControls)가 같은 값을 본다 (M5-25).
   * 밝으면 크림 조작부 + 진한 글자, 어두우면 네이비 조작부 + 흰 글자 — SCENE_UI.overlay
   */
  stage: "light" | "dark";
  /**
   * 세로 캔버스 비율. 없으면 9:16(720×1280). "3:4"면 720×960으로 그려, 세로가 짧은 화면(브라우저 주소창이 있는 폰)에서
   * 높이 대신 너비에 맞춰 더 크게 보인다. 판을 꽉 채워 누르는 게임용 (땅따먹기, ADR-49). 가로 캔버스(한 무대형)는 그대로다
   */
  stageAspect?: "9:16" | "3:4";
  /**
   * 상단 남은 시간을 게이지만 보여 주고 숫자는 감춘다. 남은 초가 곧 답이 되는 게임용 —
   * 10초세기는 제한시간 15초라 남은 5초가 경과 10.00초다 (어려움의 숫자 가림도 무력해진다)
   */
  hideTimerSeconds?: boolean;
  /**
   * 상단 남은 시간 막대를 아예 그리지 않는다. 게임이 남은 시간을 따로 보여 주는 경우용 —
   * 폭탄 돌리기는 폭탄 위 남은 초와 반짝임이 있고, 라운드는 대개 제한시간 전에 폭발로 끝난다 (SPEC M5-106, Q140)
   */
  hideTimer?: boolean;
  /**
   * 라운드 결과 앞 공개 시간(초, 정수). 있으면 roundResult가 이만큼 길어지고(`roundResultMs`) 그동안 게임 화면이 남아
   * 씬이 라운드 순위를 받아 연출한다 (`GameSceneContext.reveal`, SPEC M5-62. 눈치 숫자 10초)
   */
  revealSec?: number;
  /**
   * 참가자가 **모두 끝나면** 이 초 뒤에 플레이를 끝낸다 (정수 ≥ 0, SPEC M5-69). 그 시각이 제한시간보다 늦으면 제한시간에 끝난다.
   * 판형은 게임 `done` 훅이 있어야 쓴다 (블록 굴리기 5). lane은 없으면 0(바로 종료, 미로탈출·인내의 계단)이고,
   * 문제열형·한 무대형은 쓰지 않는다. 마감은 `match.finishRoundAfter` 한 곳에서 당긴다
   */
  allDoneEndSec?: number;
  /**
   * 판형 전용, 0~1000 정수 ms. 플레이 마감(endsAt) 뒤 이만큼 안에 서버에 **도착한** 수도 받는다 (SPEC Q122).
   * 판형은 서버가 받은 시각으로 마감을 보므로, 마감 직전에 누른 수가 지연 때문에 버려져 화면에서 되돌아가는 것을 줄인다.
   * 화면의 남은 시간(endsAt)은 그대로이고, 채점(플레이 끝 알람)만 이만큼 늦는다 (`match.enterPhase`). 없으면 0
   */
  lateMs?: number;
  platforms: { keyboard: boolean; touch: boolean };
  /**
   * realtime·lane 전용, 기본 20. realtime은 서버 틱(진행·스냅샷), lane은 **게임 걸음** 주기다 —
   * 한 걸음 = 1000 / tickRate ms, 입력 하나 = 걸음 하나 (SPEC M5-52, ADR-35)
   */
  tickRate?: number;
  /**
   * lane 전용, 기본 20. 서버 스냅샷과 브라우저 입력 메시지 주기다. 걸음(tickRate)이 이보다 잦으면
   * 메시지 하나에 걸음 tickRate / snapshotRate개를 묶어 보낸다 — 걸음을 잘게 해도 메시지 수(DO 요청)는 이 값을 따른다
   */
  snapshotRate?: number;
  tags: readonly string[];
  /**
   * 이 게임을 할 수 있는 곳 (SPEC M10-49, ADR-52). 없으면 `["room"]`. 읽을 때는 `gameModes()`를 쓴다.
   * - `"room"`: 방 경기의 로비 선택지·무작위 후보·소개 페이지 (`selectableGames`)
   * - `"daily"`: 오늘의 도전 순환 (`@hocade/games/daily`의 `DAILY_GAMES`가 이 값으로 만들어진다)
   * - `[]`: 게임을 내린다. 레지스트리에는 남아 진행 중 라운드·지난 결과·데모 페이지는 그대로 읽힌다
   */
  modes?: readonly GameMode[];
}

/** 게임을 할 수 있는 곳 (GameManifest.modes) */
export type GameMode = "room" | "daily";

/** 매니페스트의 modes. 없으면 방 경기만 (`["room"]`) */
export const gameModes = (manifest: Pick<GameManifest, "id" | "modes">): readonly GameMode[] =>
  manifest.modes ?? ["room"];

// ── 5.2 규칙 — 문제열형 ─────────────────────────────────────

export interface ParallelRules<Cfg = unknown, Puzzle = unknown, Answer = unknown> {
  config(difficulty: string): Cfg;
  /** 같은 시드 → 같은 문제 */
  generate(rng: Rng, cfg: Cfg, index: number): Puzzle;
  check(puzzle: Puzzle, answer: Answer): boolean;
  /** 정답 수·오답 감점·시간 */
  score(results: readonly AnswerResult[], cfg: Cfg): number;
  /**
   * 선택: 답에서 채점에 쓸 숫자를 뽑는다 (AnswerResult.value). 클라이언트가 보낸 값이라 모양을 믿지 않고,
   * 쓸 수 없으면 undefined. 10초세기가 브라우저가 잰 기록을 score까지 넘기는 데 쓴다 (ADR-18)
   */
  value?(puzzle: Puzzle, answer: unknown): number | undefined;
  /** 선택: 순위표에 함께 실을 기록 (RankEntry.record). 없으면 undefined */
  record?(results: readonly AnswerResult[], cfg: Cfg): number | undefined;
  /**
   * 선택: 탈락인지 (RankEntry.eliminated). 탈락자는 공동 꼴찌, 0점이다.
   * 처음 쓴 10초세기의 탈락은 M5-92에서 없앴고, 지금 이 훅을 쓰는 문제열형 게임은 없다 (ADR-38)
   */
  eliminated?(results: readonly AnswerResult[], cfg: Cfg): boolean;
}

// ── 5.2b 규칙 — 판형 ────────────────────────────────

/** 판형 채점 결과. value는 manifest.scoring.metric 값 */
export interface BoardResult {
  value: number;
  /** tieBreak earliest의 기준 시각(라운드 시작 기준 ms). 없으면 가장 뒤 */
  atMs?: number;
  /** 순위표에 함께 실을 기록 (RankEntry.record) */
  record?: number;
  /**
   * 보여 줄 기록이 없다 (예: 시간 안에 못 끝냄) → RankEntry.noRecord. M5-59 다른 색 한 칸에서 만들었고,
   * 그 게임이 점수 채점으로 바뀐 뒤(M5-65) 쓰는 판형 게임은 없다. room 모듈 테스트가 전달을 지킨다.
   * 순위는 여전히 value로 정하므로 못 끝낸 사람을 뒤로 보내는 값은 게임이 정한다
   */
  noRecord?: true;
  /**
   * 탈락: value와 상관없이 rank = 인원 수(공동 꼴찌, 0점) → RankEntry.eliminated (rankByValue, SPEC Q94).
   * 눈치 숫자: 남과 겹치거나 고르지 않음 (SPEC M5-61·M5-63)
   */
  eliminated?: true;
}

/**
 * 판형 (ARCHITECTURE §5.2b, ADR-21): 라운드에 판 하나를 모두 같이 받고, 각자 수(move)를 순서대로 보낸다.
 * 선택을 바꾸고 제출하는 게임(만국기), 카드를 뒤집어 짝을 맞추는 게임(카드 짝맞추기)이 쓴다.
 * 수는 문제열형과 같은 answer 메시지로 오고(q = 그 사람이 보낸 수의 순번), 서버는 참가자별 Play를 저장한다
 */
export interface BoardRules<Cfg = unknown, Board = unknown, Play = unknown, Shared = unknown> {
  config(difficulty: string): Cfg;
  /**
   * 같은 시드·같은 인원 → 같은 판. playerCount는 **경기 시작 인원**(SPEC Q19, round 메시지의 players)이라 서버와
   * 브라우저가 같은 값을 넘긴다. 판 크기를 인원으로 정하는 게임만 쓰고(땅따먹기, SPEC M5-85), 나머지는 무시한다
   */
  board(rng: Rng, cfg: Cfg, playerCount: number): Board;
  /** 참가자별 시작 상태. DO Storage에 그대로 저장하므로 JSON으로 왕복해도 같아야 한다 */
  start(board: Board, cfg: Cfg): Play;
  /**
   * 수 하나 반영. 클라이언트가 보낸 값이라 모양을 믿지 않는다.
   * 받을 수 없는 수(시간 전, 제출 뒤, 잘못된 카드)는 play를 그대로 돌려준다. atMs는 라운드 시작 기준 받은 시각
   */
  move(board: Board, play: Play, move: unknown, atMs: number, cfg: Cfg): Play;
  /** 라운드 끝 채점. endMs = 제한시간(ms). `settle`이 있으면 순위에는 쓰지 않는다 */
  result(board: Board, play: Play, cfg: Cfg, endMs: number): BoardResult;
  /**
   * 선택: 남의 play에 따라 결과가 갈리는 게임(눈치 숫자: 겹쳤는지, SPEC M5-61)은 제한시간이 끝날 때
   * **모든 참가자의 play를 한꺼번에** 받아 사람마다 결과를 낸다. 있으면 `result` 대신 이것으로 순위를 정한다.
   * plays에는 참가자 전원이 들어 있다 (수를 두지 않은 사람은 `start`의 play). 빠진 사람은 value 0이다.
   * 공유 판이 있는 게임은 끝난 공유 판(`shared`)을 함께 받는다 (땅따먹기: 칸 수, SPEC M5-85)
   */
  settle?(
    board: Board,
    plays: Readonly<Record<PlayerId, Play>>,
    cfg: Cfg,
    endMs: number,
    shared?: Shared,
  ): Readonly<Record<PlayerId, BoardResult>>;
  /**
   * 선택: 이 사람이 끝났는가 (더 둘 수가 없다. 블록 굴리기: 구멍에 들어감). 한 번 참이면 계속 참이어야 한다.
   * 매니페스트 `allDoneEndSec`와 함께 쓴다: 참가자가 모두 끝나면 그 초 뒤에 라운드가 끝난다 (SPEC M5-69)
   */
  done?(board: Board, play: Play, cfg: Cfg): boolean;
  /**
   * 공유 판 (선택, `share`와 둘 다 두거나 둘 다 두지 않는다 — SPEC M5-85, ADR-48).
   * 남이 둔 수가 라운드 중에 모두의 화면에 보여야 하는 게임(땅따먹기: 칸 주인)이 쓴다. 라운드 시작의 공유 판이다.
   * DO Storage에 저장하고 그대로 모두에게 보내므로 작은 JSON 값으로 둔다 (칸마다 자리 번호처럼)
   */
  shared?(board: Board, cfg: Cfg): Shared;
  /**
   * 수 하나를 공유 판에 반영한 새 공유 판. 서버는 **받은 순서대로** 부르고, 브라우저는 서버 판 위에 아직 확인되지 않은
   * 내 수를 같은 함수로 겹쳐 그린다. 받은 공유 판을 바꾸지 않고, 모양이 이상한 수는 공유 판을 그대로 돌려준다.
   * who는 수를 둔 사람(자리 번호 포함), atMs는 `move`와 같은 기준. 사람별 상태는 지금처럼 `move`가 바꾼다
   */
  share?(
    board: Board,
    shared: Shared,
    who: PlayerSlot,
    move: unknown,
    atMs: number,
    cfg: Cfg,
  ): Shared;
}

// ── 5.3 규칙 — 한 무대형 ─────────────────────────────────────

export interface RealtimeRules<Cfg = unknown, State = unknown, Input = unknown> {
  config(difficulty: string): Cfg;
  init(players: readonly PlayerSlot[], rng: Rng, cfg: Cfg): State;
  /**
   * 결정적: 같은 상태·입력·dtMs → 같은 결과. **rng는 쓰지 않는다** — 브라우저가 같은 step으로 판 전체를 미리 계산하는데
   * 서버의 rng 상태는 모른다 (ADR-24). 난수가 필요하면 init에서 시드를 뽑아 상태에 담는다 (계약 테스트 step-rng)
   *
   * `views`(선택): 사람마다 그 사람 화면에 상대가 보이던 과거 상태 (되감기 판정, M4-22·ADR-28). 상대를 맞히는 판정은
   * 이 상태의 상대 위치로 하고, 결과(넉백 등)는 지금 상태에 적용한다. 없는 사람은 지금 상태로 판정한다 —
   * 쓰지 않는 게임은 무시하면 된다. 서버와 브라우저 예측이 같은 views를 넘긴다
   */
  step(
    state: State,
    inputs: InputFrame<Input>,
    dtMs: number,
    rng: Rng,
    views?: Readonly<Record<PlayerId, State>>,
  ): State;
  isOver(state: State, elapsedMs: number): boolean;
  ranking(state: State): RankEntry[];
  /** 스냅샷 직렬화 */
  encode(state: State): object;
  decode(data: unknown): State;
}

// ── 5.3b 규칙 — 각자 진행형 ────────────────────────────

/** 순위를 매길 때 사람마다 넘기는 것. finishedStep은 끝난(finished가 처음 참이 된) 걸음 수, 못 끝냈으면 없다 */
export interface LaneEntry<Body = unknown> {
  playerId: PlayerId;
  body: Body;
  finishedStep?: number;
}

/**
 * 각자 진행형 (ARCHITECTURE §5.3b, ADR-31): 모두 같은 무대(world)를 받고, 몸(body)끼리는 부딪히지 않는다.
 * 그래서 서버는 사람마다 **그 사람 입력 순서대로** 한 입력 = 한 걸음(dtMs)씩 진행한다. 네트워크가 늦어도
 * 같은 입력 순서 → 같은 결과라 브라우저 예측(내 몸)이 서버와 어긋나지 않는다 (한 무대형은 줄이 비면 서버가 입력 없음으로
 * 진행해 어긋난다). 시간은 서버 시계가 아니라 그 사람의 걸음 수로 센다
 */
export interface LaneRules<Cfg = unknown, World = unknown, Body = unknown, Input = unknown> {
  config(difficulty: string): Cfg;
  /**
   * 같은 시드 → 같은 무대. 브라우저도 라운드 시드로 직접 만든다 (스냅샷에 싣지 않는다).
   * players는 플레이 시작 때 자리에 있던 참가자 id를 정렬한 것이다 (`laneParticipants`). 누가 무엇을 들고 시작하는지처럼
   * 참가자를 알아야 하는 게임만 쓴다 (폭탄 돌리기, SPEC M5-104). 브라우저는 첫 스냅샷의 bodies로 같은 목록을 만든다
   */
  world(rng: Rng, cfg: Cfg, players?: readonly PlayerId[]): World;
  /** 자리마다 시작 몸 */
  start(world: World, slot: PlayerSlot, cfg: Cfg): Body;
  /**
   * 한 걸음. 결정적이고 난수를 쓰지 않으며 받은 body를 바꾸지 않는다 (서버·브라우저 예측 공용).
   * input은 클라이언트가 보낸 값이라 모양을 믿지 않는다. undefined는 입력 없음
   */
  step(world: World, body: Body, input: Input | undefined, dtMs: number): Body;
  /** 끝났는지 (꼭대기 도착 등). 한 번 참이 되면 그 사람은 더 진행하지 않는다 */
  finished(world: World, body: Body): boolean;
  /** 라운드 순위. 플레이 시작 때 자리에 있던 사람 모두가 들어온다 */
  ranking(entries: readonly LaneEntry<Body>[], cfg: Cfg): RankEntry[];
  /** 스냅샷 직렬화 (몸 하나) */
  encode(body: Body): object;
  decode(data: unknown): Body;
  /**
   * 공유 사건 (선택, SPEC M5-50, ADR-36): 이 걸음(before → after)에서 **모두의 무대**에 적용할 사건이 생겼는지.
   * 미로탈출의 벽 부수기처럼 한 사람의 걸음이 남의 무대를 바꾸는 게임만 둔다. 결정적, 받은 값을 바꾸지 않는다.
   * emit·apply는 둘 다 두거나 둘 다 두지 않는다 (checkLaneContract가 확인)
   */
  emit?(world: World, before: Body, after: Body, arriveStep: number): object | undefined;
  /**
   * 닿음 판정 (선택, SPEC M5-104, ADR-53): actor의 걸음 n 몸이 target의 걸음 m 몸(actor 화면에 보이던 몸)에 닿아
   * 모두의 무대에 적용할 사건이 생기는지 (폭탄 넘김). 브라우저가 actor 화면에서 먼저 판정해 주장(`LaneTouchClaim`)으로 보내고,
   * 서버가 같은 몸으로 다시 판정해 확정한다 (`touchLaneEvent`). 결정적, 받은 값을 바꾸지 않는다. apply가 있어야 쓴다.
   * - 몸이 막히거나 밀리는 판정은 여기서 하지 않는다 (그런 게임은 한 무대형)
   * - arriveStep 전에는 받는 사람의 몸이 바뀌지 않게 사건을 만든다 — 그래야 이미 앞서 예측한 받는 사람의 몸이 고쳐지지 않는다.
   *   서버는 지금 흐른 걸음 + 앞섬 한도 + 1을 넘긴다 (`laneArriveStep`, 보장 범위는 거기 주석). emit의 arriveStep도 같다
   */
  touch?(
    world: World,
    actor: LaneActor<Body>,
    target: LaneActor<Body>,
    arriveStep: number,
  ): object | undefined;
  /**
   * 사건을 반영한 새 world. 순수·결정적, 받은 world를 바꾸지 않는다. 사건은 서버가 만든 것이지만 모양을 믿지 않는다 —
   * 맞지 않으면 world를 그대로 돌려준다
   */
  apply?(world: World, event: unknown): World;
}

/** 닿음 판정에 넘기는 한 사람: id와 그 걸음의 몸 */
export interface LaneActor<Body = unknown> {
  id: PlayerId;
  body: Body;
}

/**
 * 닿음 주장 (SPEC M5-104, ADR-53). input 메시지의 c에 싣는다: 묶음 안 k번째 걸음(seq + k)의 몸이,
 * 그때 화면에 그리던 to의 기록 중 걸음 m의 몸에 닿았다. 서버는 그 두 몸으로 touch를 다시 돌려 확정한다
 */
export interface LaneTouchClaim {
  k: number;
  to: PlayerId;
  m: number;
}

/**
 * 공유 사건 하나 (SPEC M5-50, ADR-36). `e`는 emit이 낸 사건, `at[p]`는 서버가 적용한 순간 p의 걸음 수 —
 * p에게는 걸음 `at[p] + 1`부터 유효하다. 플레이 시작 때 자리에 있던 사람마다 하나씩 있다
 */
export interface LaneEvent {
  e: object;
  at: Record<PlayerId, number>;
}

/**
 * 각자 진행형의 스냅샷 (서버 snap의 s, 씬이 받는 snapshot·confirmed·past 모두 이 모양).
 * bodies는 사람마다 encode한 몸, done은 끝낸 사람의 걸음 수. 무대는 싣지 않는다 (씬이 시드로 world를 만든다).
 * events는 지금까지의 공유 사건 전부 (적용 순서대로, 없으면 뺀다). 사건은 사람당 몇 개뿐이라 매번 전부 싣는다 —
 * 스냅샷을 놓치거나 다시 접속해도 따로 맞출 필요가 없다. 씬은 시드 world에 이것을 차례로 apply해 그린다
 */
export interface LaneSnapshot {
  bodies: Record<PlayerId, unknown>;
  done?: Record<PlayerId, number>;
  events?: LaneEvent[];
}

/** lane 그리기 한 사람분: encode한 앞뒤 몸과 그 사이 비율 alpha(0~1) */
export interface LaneDraw {
  prev: unknown;
  curr: unknown;
  alpha: number;
}

/**
 * lane 연결의 net.frame()이 돌려주는 그릴 상태 (SPEC M5-52·M5-76, ADR-35·ADR-46). 몸은 encode한 값이다.
 * - `me`: 내 몸의 직전 걸음(prev)과 지금 걸음(curr), 그 사이 비율. 걸음 시계 기준이라 한 걸음(1000 / tickRate ms) 늦게 그린다
 * - `others`: 상대마다 **걸음 번호 축**에서 그릴 앞뒤 몸과 비율. 재생 걸음 = 걸음 시계 − 그 사람의 지연(도착 흔들림에 맞춰
 *   자동 조절). `done`은 재생 걸음이 결승 걸음을 지났는지. 로컬 루프(혼자)에는 없다
 */
export interface LaneFrame {
  me?: LaneDraw;
  others?: Record<PlayerId, LaneDraw & { done: boolean }>;
}

/** 게임 목록(packages/games/index.ts)과 room/match.ts가 다루는 묶음. kind로 rules 형태가 정해진다 */
export type GameModule =
  | { manifest: GameManifest & { kind: "parallel" }; rules: ParallelRules }
  | { manifest: GameManifest & { kind: "board" }; rules: BoardRules }
  | { manifest: GameManifest & { kind: "realtime" }; rules: RealtimeRules }
  | { manifest: GameManifest & { kind: "lane" }; rules: LaneRules };

// ── 5.4 씬 ─────────────────────────────────────────────

export interface AssetManifest {
  atlases?: readonly { key: string; textureUrl: string; atlasUrl: string }[];
  images?: readonly { key: string; url: string }[];
  sounds?: readonly { key: string; urls: readonly string[] }[];
}

/**
 * 효과음 이름 (SPEC M10-5, Q84). 씬은 correct·wrong·stop(10초세기 멈춤, M10-20)을 내고, 나머지(카운트다운 틱·
 * 시작·라운드 끝·최종 1위)는 방 화면(React)이 페이즈에 맞춰 낸다. 소리 자체는 apps/web/lib/sound.ts가 Web Audio로 만든다
 */
export const SOUND_NAMES = ["tick", "go", "correct", "wrong", "stop", "roundEnd", "win"] as const;

export type SoundName = (typeof SOUND_NAMES)[number];

/** 배경 소리 이름 (SPEC M10-21, Q91). 10초세기 플레이 동안 까는 두근두근 */
export type BedName = "heartbeat";

export interface GameSceneContext {
  me: PlayerId;
  players: readonly (PlayerSlot & { nickname: string })[];
  difficulty: string;
  /**
   * 이번 라운드 시드 (서버 round 메시지, ARCHITECTURE §7).
   * 문제 풀이형 씬은 이것으로 createRng(seed)를 만들어 서버와 같은 문제를 같은 순서로 생성한다
   */
  seed: number;
  /**
   * 경기 시작 인원 (round 메시지의 players, SPEC Q19). 판 크기를 인원으로 정하는 판형 씬이 `rules.board`에 넘긴다
   * (땅따먹기, SPEC M5-85). 없으면(데모 일부) players.length를 쓴다
   */
  playerCount?: number;
  /**
   * 플레이 시작 시각(서버 endsAt − 제한시간)을 이 브라우저의 `performance.now()` 기준으로 바꾼 값.
   * 씬 로딩이 늦어도 모두 같은 순간부터 잴 수 있다 (10초세기). 없으면 씬이 만들어진 시각을 쓴다
   */
  startedAt?: number;
  /**
   * 이번 판 제한시간(초). 없으면 manifest.durationSec. 오늘의 도전은 일반 경기와 달리 10분이라 이 값을 넘긴다
   * (SPEC M10-9). 제한시간으로 입력을 막는 씬은 `ctx.durationSec ?? manifest.durationSec`을 쓴다
   */
  durationSec?: number;
  /** 현재 표준 입력 읽기 */
  input: { read(): StandardInput };
  /** 혼자 플레이(M1-9)는 브라우저 안의 로컬 루프, 멀티(M4)는 서버 연결이 같은 모양으로 들어온다 */
  net: {
    send(input: unknown): void;
    /**
     * 구독 해제 함수를 돌려준다.
     * - `snapshot`: 그릴 상태. 멀티 한 무대형에서는 서버 상태에서 지금 시점까지 진행한 예측이다 (ARCHITECTURE §7)
     * - `confirmed`: 서버가 확인한 마지막 상태 (encode 형태). 예측은 틀릴 수 있으므로 낙사처럼 **되돌릴 수 없는
     *   연출**은 이것으로 판단한다 (SPEC M4-19)
     * - `past`: **상대**를 그릴 서버 상태 (encode 형태). 받은 스냅샷을 조금 늦게 한 틱씩 따라간다 — 상대 입력은 미리 알 수
     *   없으므로 실제로 있던 자리만 그려야 튀지 않는다 (SPEC M4-21, ADR-26). 나와 입력 없는 사물은 `snapshot`으로 그린다
     *
     * 로컬 루프처럼 그 자체가 판정인 곳에서는 `confirmed`·`past`가 없다 → `snapshot`이 확인된 상태다
     *
     * 공유 판이 있는 판형 게임(`BoardRules.shared`, SPEC M5-85)은 `snapshot`이 그릴 공유 판(서버 판 + 아직 확인되지 않은
     * 내 수), `confirmed`가 서버가 보낸 공유 판이다. 공유 판이 없는 판형·문제열형은 서버가 보내는 것이 없다
     */
    onSnapshot(cb: (snapshot: unknown, confirmed?: unknown, past?: unknown) => void): () => void;
    /**
     * 선택: 씬이 **매 프레임 update 처음에** 부른다. 시계상 밀린 걸음을 진행하고(입력 전송 포함) 그릴 상태를 돌려준다.
     * 걸음 진행을 화면 프레임에 맞추고 시계 기준으로 보간해, 타이머가 흔들려도 끊겨 보이지 않게 한다 (SPEC M5-52, ADR-35).
     * lane 연결(laneNet·로컬 루프)은 LaneFrame을 돌려준다. 없거나 undefined면 onSnapshot으로 받은 상태를 그린다
     */
    frame?(): unknown;
  };
  /**
   * 씬 → React 알림 (점수 변화, 결과). 점수형 숫자 입력 게임(구구단·큐브세기)은 답을 낼 때마다
   * `feedback`({ q, correct })을 낸다 — 데모 페이지가 E2E에 보여 주는 용도 (SPEC M10-6)
   */
  events: { emit(type: string, payload?: unknown): void };
  /**
   * 효과음 (SPEC M10-5). 씬은 답을 낸 즉시 정답·오답 소리를 낸다. 켜고 끄기·소리 만들기는 웹이 맡고
   * 꺼져 있으면 아무 일도 하지 않는다. 없으면(데모 일부·테스트) 소리 없이 진행한다
   */
  sound?: {
    play(name: SoundName): void;
    /**
     * 배경 소리를 seconds초 동안 깔고 멈추는 함수를 돌려준다 (SPEC M10-21). 씬은 멈출 때와 씬이 내려갈 때
     * 이 함수를 부른다. 꺼져 있으면 아무것도 깔지 않는다
     */
    bed?(name: BedName, seconds: number): () => void;
  };
  /** 화면 조작 UI 연결 (없으면 씬이 알아서 표시). 프레임마다 불러도 된다 (React state를 거치지 않는다) */
  hud?: {
    /** 터치 조작 기기인지. 아니면(키보드) 화면에 버튼이 없으므로 씬이 쿨타임 등을 직접 그린다 */
    touch: boolean;
    /** 터치 버튼의 쿨타임 남은 비율: 1 = 방금 사용, 0 = 사용 가능 */
    setCooldown(action: "action1" | "action2", remaining: number): void;
  };
  /**
   * 게임 i18n 문구 (packages/games/<id>/i18n.ts). `{이름}` 자리는 vars로 채운다
   * (예: `t("target", { seconds: "10.00" })`). 없는 키는 키 그대로 돌아온다
   */
  t(key: string, vars?: Record<string, string | number>): string;
  /**
   * 라운드 결과 앞 공개 시간 (`manifest.revealSec`, SPEC M5-62). 공개 동안 게임 화면이 그대로 남고
   * 라운드 순위가 오면 cb를 부른다. 이미 와 있으면 구독하자마자 한 번 부른다. 해제 함수를 돌려준다.
   * 없을 수 있으므로(데모·테스트) 씬은 `ctx.reveal?.`로 부른다
   */
  reveal?: { onRanking(cb: (ranking: readonly RankEntry[]) => void): () => void };
}

export interface GameScene {
  create(ctx: GameSceneContext): Phaser.Types.Scenes.SceneType;
  preloadAssets?: AssetManifest;
}

# Hocade 아키텍처

> 작성일: 2026-11-24 · 수정: 2026-11-24 (단순화: 헥사고날·FSD·패키지 분할 제거)
> 조사 근거는 [RESEARCH.md](./RESEARCH.md), 배포·클라우드 구성은 [INFRA.md](./INFRA.md), 작업 단위는 [../SPEC.md](../SPEC.md), 게임별 규칙은 [GAMES.md](./GAMES.md), 아트 규칙은 [ART.md](./ART.md).

---

## 1. 설계 목표

**단순한 멀티플레이 보드게임 모음 웹**이다. 큰 팀·복잡한 도메인용 구조는 쓰지 않고, 아래 목표에 꼭 필요한 것만 둔다.

| # | 목표 | 방법 |
|---|---|---|
| G1 | **게임을 계속 추가**할 수 있다 | 게임 하나 = 폴더 하나. 정해진 계약(manifest·rules·scene)만 구현하고 목록에 한 줄 추가. 방 로직은 수정하지 않음 |
| G2 | 게임마다 **인원 제한·난이도**가 다르다 | 게임 manifest에 `players.min/max`, `difficulties` 선언. 방 로직이 이를 읽어 게임 선택을 제한 |
| G3 | **회원/비회원** 모두 플레이 | 플레이어 신원은 `guest \| member` 하나의 타입. 1단계는 비회원만 |
| G4 | 서버·브라우저가 **같은 게임 규칙 코드** 사용 | 게임 규칙은 순수 함수. 서버는 판정, 브라우저는 내 캐릭터 예측에 사용 |
| G5 | 개발량 최소 | 패키지 2개, 인터페이스는 게임 계약에만. 인프라는 Cloudflare로 고정 |
| G6 | 웹·앱 같은 코드 | Next.js 정적 내보내기 + Capacitor |

---

## 2. 채택한 구조

| 영역 | 채택 | 이유 |
|---|---|---|
| 레포 | **pnpm 모노레포** (앱 2개 + 패키지 2개) | 서버·웹이 게임 규칙과 메시지 타입을 공유해야 함. 그 이상 쪼개지 않음 |
| 게임 | **게임 계약 + 순수 함수 규칙** (boardgame.io 설계 아이디어 차용) | 게임 추가가 쉽고, 같은 규칙을 서버·브라우저에서 실행. 테스트 쉬움 |
| 서버 | **GameRoom DO + `room/` 모듈** (로비·경기·문제열형·판형·한 무대형·각자 진행형 라운드 파일 분리) + 계산 로직은 순수 함수 | 방 하나 = DO 하나라는 모델이 이미 단순함. 인터페이스 계층 없이 파일만 역할별로 나누고, 게임 형태 분기는 한 곳에 모음 |
| 웹 | **일반적인 Next.js 구조** (`app/`, `components/`, `lib/`) | 화면은 홈·게임 소개·방·프로필 정도라 별도 레이어 규칙 불필요 |

### 채택하지 않은 것

| 후보 | 이유 |
|---|---|
| 헥사고날 (Ports & Adapters) | 구현이 하나뿐인 인터페이스·어댑터가 늘어 개발량 증가. Cloudflare 외 플랫폼으로 옮길 계획 없음 |
| 순수 함수 방 코어 + Effect 패턴 | 방 로직 테스트는 `@cloudflare/vitest-plugin`으로 DO를 로컬에서 직접 테스트하면 충분 |
| Feature-Sliced Design | 6단계 레이어 규칙이 화면 수에 비해 과함 |
| 패키지 세분화 (core, protocol, netcode, input 등), Turborepo | package.json·빌드 설정 관리 부담. 패키지 몇 개는 pnpm workspace만으로 충분 |

boardgame.io는 턴제 엔진이라 그대로 쓰지 않고, "게임 = 순수 함수 묶음 + 시드 난수" 아이디어만 실시간용으로 확장한다.

**나중에 다른 플랫폼으로 옮겨야 한다면**: 게임 규칙과 점수 함수는 순수 함수라 그대로 쓰고, `room/GameRoom.ts`(DO 연결 부분)와 D1 호출 부분만 다시 작성한다.

---

## 3. 시스템 구성

```mermaid
flowchart LR
  subgraph Client["브라우저 (웹·앱 같은 코드)"]
    Web["apps/web\nNext.js 정적"]
    Scene["게임 씬 (Phaser)\npackages/games/*/scene"]
  end
  subgraph CF["Cloudflare"]
    Worker["apps/server Worker\n라우터 · 게스트 토큰 · 티켓"]
    Hub["RoomHub DO\n코드 → 방 ID"]
    Room["GameRoom DO\n방 로직 · 틱 · 전송"]
    D1[("D1\n판 기록 · 회원")]
    KV[("KV\n원격 설정")]
  end
  Rules["packages/games/*/rules\n게임 규칙 (순수 함수)"]

  Web -- HTTPS --> Worker
  Web -- WebSocket --> Worker
  Worker --> Hub
  Worker --> Room
  Worker --> D1
  Worker --> KV
  Room -- 판정 --> Rules
  Scene -- 예측 --> Rules
```

---

## 4. 레포 구조와 규칙

```
hocade/
├ apps/
│  ├ web/                    Next.js (output: 'export')
│  │  ├ app/                 페이지: [lang]/ 홈, [lang]/games/[id] 소개, [lang]/for/[slug] 용도별 소개, [lang]/about 서비스 소개, [lang]/privacy·terms 정책, room/ 방
│  │  ├ components/          UI 컴포넌트, GameCanvas (Phaser 생성·파괴)
│  │  └ lib/                 ws 클라이언트, netcode(나 예측·상대 과거 상태·입력 전송), input, i18n, 광고
│  ├ server/                 Cloudflare Worker
│  │  ├ index.ts             라우터, 게스트 토큰, 접속 티켓
│  │  ├ token.ts             HMAC 서명 토큰 (게스트 토큰, 접속 티켓)
│  │  ├ turnstile.ts         Turnstile 서버 검증 (방 생성)
│  │  ├ RoomHub.ts           방 코드 발급·조회
│  │  └ room/
│  │     ├ GameRoom.ts       DO 클래스: 연결, 메시지 분배, 저장·복구
│  │     ├ context.ts        RoomContext 타입 (방 상태 + 전송·예약 함수)
│  │     ├ schedule.ts       예약 목록 (SQLite 행 + DO alarm 하나)
│  │     ├ handshake.ts      hello 전 연결 거부 규칙 (GameRoom·없는 방 공용)
│  │     ├ lobby.ts          입장·퇴장·강퇴·설정(정원 포함)·방장 위임·재접속·이모지(현재 꺼 둠)
│  │     ├ match.ts          상태 머신, 라운드 전환, 점수 집계
│  │     ├ parallelRound.ts  문제열형: 시드 배포, 답안 채점, 시간 종료
│  │     ├ boardRound.ts     판형: 판 하나, 참가자별 play에 수 반영, 시간 종료
│  │     ├ answerSave.ts     문제 풀이형 답안 2초 묶음 저장
│  │     ├ realtimeRound.ts  한 무대형: 틱 루프, 입력, 스냅샷
│  │     └ laneRound.ts      각자 진행형: 입력마다 그 사람 몸을 한 걸음, 스냅샷
│  └ mobile/                 Capacitor (M9)
└ packages/
   ├ shared/                 서버·웹 공용
   │  ├ protocol.ts          메시지 zod 스키마 + PROTOCOL_VERSION, 방 코드 형식
   │  ├ nickname.ts          닉네임 규칙·금칙어 검사·무작위 닉네임 (웹 입력과 서버 입장이 같이 씀)
   │  ├ rng.ts               시드 난수
   │  ├ game.ts              게임 계약 타입 (GameManifest, ParallelRules, BoardRules, RealtimeRules, LaneRules, GameScene)
   │  ├ netcode.ts            보간 계수·예측 보정 시간·기본 틱·입력 줄 값·isIdle (씬·웹 넷코드·서버가 같이 쓴다)
   │  ├ scoring.ts           라운드 점수·최종 순위 계산, 순위 도우미(rankByValue·rankByFinish)
   │  ├ selection.ts         게임 선택, 인원 필터, 시작 가능 여부
   │  ├ features.ts          기능 on/off 플래그 (서버·웹이 같은 값을 읽는다. 이모지 반응만 있고 켜져 있다)
   │  └ testing.ts           게임 계약 테스트 하네스
   └ games/
      ├ index.ts             게임 목록 (서버용 rules, 웹용 lazy scene, 게임 이름 등 문구 texts)
      ├ _ui/numpad.ts        공용 씬 UI: 입력칸 + 숫자패드 (구구단·큐브세기, ADR-19)
      ├ _ui/nameTags.ts      공용 씬 UI: 캐릭터 밑 닉네임 (미로탈출·인내의 계단·폭탄 돌리기, SPEC M5-107)
      ├ _template-parallel/  `pnpm new:game` 원본 (문제열형). 등록하지 않지만 typecheck·lint·계약 테스트를 탄다
      ├ _template-board/     `pnpm new:game --kind board` 원본 (판형)
      ├ _template-realtime/  `pnpm new:game --kind realtime` 원본 (한 무대형)
      ├ _template-lane/      `pnpm new:game --kind lane` 원본 (각자 진행형)
      ├ gugudan/             manifest.ts, rules.ts, scene.ts, i18n.ts, assets/
      ├ patience-stairs/
      └ ...
```

### 규칙 (린트로 강제하는 것은 1개)

1. **`packages/shared`와 `packages/games/*/rules.ts`·`manifest.ts`는 Phaser·React·Cloudflare·DOM을 import 금지.** 서버와 브라우저 양쪽에서 실행돼야 하기 때문 (ESLint `no-restricted-imports`)

나머지는 관례로 지킨다.

- 게임 폴더끼리 서로 import하지 않는다. 예외는 게임이 아닌 공용 씬 UI `packages/games/_ui/`이고, 각 게임 `scene.ts`만 import한다 (Phaser를 쓰므로 `rules.ts`·`manifest.ts`에서는 쓰지 않는다, ADR-19)
- Worker 진입 파일 `apps/server/index.ts`는 default 핸들러와 DO 클래스만 export한다. 상수·함수를 export하면 workerd가 시작하지 못한다 (`test/worker.test.ts`가 확인). 테스트할 함수는 별도 파일에 둔다
- 서버 번들에 Phaser가 섞이지 않도록 `games/index.ts`에서 scene은 동적 import로만 연결한다
- `packages/shared`·`packages/games`는 빌드 산출물 없이 **TS 소스를 직접 참조**한다(`exports: "./index.ts"`). 번들링은 웹(Next `transpilePackages`)과 서버(wrangler)가 각자 하고, 패키지의 `build`는 타입 검사(`tsc`)만 한다

---

## 5. 게임 계약 (가장 중요)

게임 하나는 폴더 하나이고, 아래 파일을 가진다.

| 파일 | 내용 | 누가 쓰나 |
|---|---|---|
| `manifest.ts` | 메타데이터 (순수 데이터) | 서버·웹·SEO 페이지 |
| `rules.ts` | 규칙 (순수 함수) | 서버(판정), 브라우저(예측) |
| `scene.ts` | Phaser 씬 | 웹 (동적 import로 코드 분할) |
| `i18n.ts` | 게임 이름·설명·안내 문구 (ko, en) | 웹 |
| `art.ts`·`assets/` | SVG 아틀라스 생성 (쓰는 게임만). 캐릭터 도형·포즈는 `@hocade/shared/art` 공용이고 여기에는 게임 전용 그림과 시트 배치만 둔다 | 웹 (씬) |
| 그 밖의 `*.ts` | 씬이 쓰는 순수 판단 함수처럼 게임 안에서만 쓰는 모듈 (쓰는 게임만). Phaser를 import하지 않아 단위 테스트로 고정한다 | 웹 (씬) |

### 5.0 게임 형태

게임 형태는 **큰 묶음 둘**(`GameGroup`)과 그 아래 **세부 형태 넷**(`GameKind`, 매니페스트 `kind`)이다 (SPEC M5-84, ADR-47). 규칙 파일은 [.claude/rules/game-kinds.md](../.claude/rules/game-kinds.md).

| 큰 묶음 | 세부 형태 (`kind`) | 하는 것 | 게임 |
|---|---|---|---|
| **문제 풀이형** (`solve`) | 문제열형 (`parallel`) | 같은 시드로 만든 문제열을 각자 차례로 푼다 (§5.2) | 구구단, 큐브세기, 편 가르기, 가위바위보, 10초세기, 글자 말고 색깔 |
| | 판형 (`board`) | 판 하나를 모두 같이 받고 각자 수를 둔다 (§5.2b) | 만국기, 순서대로 콕, 다른 색 한 칸, 눈치 숫자, 블록 굴리기, 땅따먹기(공유 판), 파이프 연결, 도형 맞추기, 한붓그리기, 원 그리기(공유 판·공개) |
| **실시간형** (`live`) | 한 무대형 (`realtime`) | 한 무대에서 몸끼리 막고 밀며 겨룬다. 서버가 상태 하나를 틱마다 진행 (§5.3, §7) | 없음 (기반만 유지) |
| | 각자 진행형 (`lane`) | 같은 무대를 달리지만 몸끼리 막거나 밀지 않는다. 서버가 사람마다 입력 순서대로 진행 (§5.3b, §7.1). 닿음 판정(폭탄 넘김)은 넘긴 사람 화면 기준 + 서버 검증으로 넓힌다 (ADR-53) | 인내의 계단, 미로탈출 |

큰 묶음으로 갈리는 것은 `gameGroup(manifest)`(`packages/shared/game.ts`)로 판단한다.

| | 문제 풀이형 (`solve`) | 실시간형 (`live`) |
|---|---|---|
| 클라이언트 → 서버 | `answer { round, q, a }` | `input { seq, i }` |
| 틱·스냅샷 | 없음 | `playing`에서만 |
| 라운드 상태 | DO Storage (2초 묶음 저장, ADR-13) | 메모리만 (ADR-15, SPEC Q53) |
| 카운트다운 | 설명 10초 | 설명 10초 + 게임 화면 준비 3초 (`STAGE_READY_MS`) |

세부 형태마다 다른 것(runner, rules 모양, 웹 net, 혼자 플레이 루프, 계약 테스트, 템플릿)은 `kind`로 가른다. 묶음을 가로지르는 값도 `kind`로 본다: `allDoneEndSec`는 판형·각자 진행형, `snapshotRate`는 각자 진행형만, 가로 캔버스는 한 무대형만이다.

### 5.1 매니페스트

```ts
// packages/shared/game.ts
export type GameKind = "parallel" | "board" | "realtime" | "lane";   // §5.0

export interface GameManifest<D extends string = string> {
  id: string;                     // "gugudan"
  version: number;                // 규칙이 바뀌면 증가 (클라이언트 호환 판단)
  kind: GameKind;
  players: { min: number; max: number; solo?: true };
  // 방 인원 > players.max 이면 후보에서 제외 (조 나누기 없음, SPEC Q20).
  // solo: true면 min(≥ 3)이 커도 혼자는 할 수 있다. 그 사이 인원은 안 된다 (눈치 숫자: 1명·3~12명, §6.3, SPEC Q17)
  difficulties: readonly D[];     // ["easy", "normal", "hard"]
  defaultDifficulty: D;
  durationSec: number;            // 제한시간
  scoring: {
    metric: "points" | "time" | "survival" | "number";  // number: 숫자 그대로 "7" (눈치 숫자가 고른 숫자)
    decimals?: 1 | 2 | 3; // 화면 소수 자리. points(1·2): 정수 value를 10^decimals로 나눠 표시 (원 그리기 873 → "87.3%", SPEC Q135). time(1~3): 초 소수 자리, 없으면 2 (그린라이트 "0.287초", SPEC Q136)
    order: "desc" | "asc";
    tieBreak: "earliest" | "shared";  // 동점 처리는 게임마다 다르다: shared=공동 순위, earliest=먼저 도달한 사람이 위 (SPEC Q47)
  };
  input: { actions: readonly InputAction[]; touchButtons?: false; touchButton?: "center" }; // ["move", "action1"] 등 필요한 조작. touchButtons: false면 터치 A·B 버튼을 자동으로 그리지 않는다 (§11.3). touchButton: "center"면 버튼 하나를 아래 가운데에 크게 (연타 게임, 달리기)
  stage: "light" | "dark";        // 무대 밝기. 씬 배경과 화면에 겹치는 조작부가 같은 값을 본다 (M5-25)
  stageAspect?: "9:16" | "3:4";   // 세로 캔버스 비율. 없으면 9:16(720×1280), "3:4"면 720×960 (땅따먹기·파이프 연결·도형 맞추기·한붓그리기, §11.2, ADR-49)
  hideTimerSeconds?: boolean;     // 상단 남은 시간을 게이지만 보여 준다 (남은 초가 곧 답인 10초세기)
  hideTimer?: boolean;            // 상단 남은 시간 막대를 아예 숨긴다 (남은 시간을 게임이 따로 보여 주는 폭탄 돌리기, SPEC M5-106)
  revealSec?: number;             // 라운드 결과 앞 공개 시간(초). roundResult가 공개 + 6초가 된다 (눈치 숫자 10초, 원 그리기 6초, §6.2, SPEC M5-62)
  lateMs?: number;                // board 전용: 제한시간 뒤 이 ms까지 온 수를 받는다 (0~1000, 땅따먹기 300). 화면 마감(endsAt)은 그대로 (§7.2, SPEC Q122)
  allDoneEndSec?: number;         // board·lane: 참가자가 모두 끝나면 이 초 뒤 플레이 끝 (제한시간을 넘으면 제한시간). 판형은 done 훅 필요, lane은 없으면 0 = 바로 (§6.2, SPEC M5-69)
  platforms: { keyboard: boolean; touch: boolean };
  tickRate?: number;              // realtime: 서버 틱, lane: 걸음 (기본 20. 인내의 계단 60)
  snapshotRate?: number;          // lane 전용: 스냅샷·입력 메시지 주기 (기본 20, tickRate 이하. ADR-35)
  tags: readonly string[];        // "math", "reflex", "versus" ...
  modes?: readonly ("room" | "daily")[];  // 할 수 있는 곳. 없으면 ["room"], []은 내린 게임 (아래, SPEC M10-49)
}
```

**`modes` (할 수 있는 곳, SPEC M10-49, ADR-52).** 읽을 때는 `gameModes(manifest)`를 쓴다 (없으면 `["room"]`).

| 값 | 뜻 |
|---|---|
| 없음 또는 `["room"]` | 방 경기만 (지금 게임 대부분) |
| `["room", "daily"]` | 방 경기와 오늘의 도전 순환 (블록 굴리기·도형 맞추기·한붓그리기) |
| `["daily"]` | 오늘의 도전 전용. 혼자만 하므로 `players`는 `{min: 1, max: 1}`이다 (`checkManifest`). 방 인원 규칙(1명·2명 진행)은 적용하지 않고, 나중에 방에 넣을 때 확인한다 |
| `[]` | 게임을 내린다 |

`modes`에 `"room"`이 없는 게임은 세 곳에서 한꺼번에 빠진다: 로비 라운드 선택지, 무작위 라운드 후보, 게임 소개 페이지(목록·홈 게임 띠·sitemap 포함). 필터는 `packages/shared/selection.ts`의 `selectableGames(games)` 하나뿐이고, 서버는 `ctx.games`(GameRoom이 넣는다), 웹은 `lib/lobby.ts`의 `SELECTABLE_GAMES`와 `lib/gameInfo.ts`의 `publicGameIds()`가 그 결과를 쓴다. **서버까지 강제한다**: `settingsAllowed`가 거부하고 `blockedRounds`가 막아, 설정 메시지를 직접 보내도 그 라운드는 시작되지 않는다. 환경(로컬·E2E·staging·prod)마다 다르지 않다. 오늘의 도전 순환은 `"daily"`가 있는 게임이다 (§10.1).

전체 레지스트리(`@hocade/games`의 `games`)는 그대로 남는다. 진행 중 라운드의 게임 조회(`match.ts`의 `registered`), 게임 이름·설명(`gameName`·`gameIntro`), 데모 페이지가 이것을 쓴다. 내리기 전에 시작된 라운드와 저장된 방 설정이 그대로 읽혀야 한다.

방에 없는 게임이 **로비에 머물던 방의 저장된 설정**에 남아 있으면 그 라운드가 `blockedRounds`에 걸려 시작 버튼이 비활성화되고 로비의 그 라운드 줄이 빨간 테두리로 표시된다 (게임 이름·그림은 그대로 보인다). 방장이 다른 게임으로 바꾸면 풀린다.

### 5.2 규칙 — 문제열형 (parallel)

```ts
export interface ParallelRules<Cfg, Puzzle, Answer> {
  config(difficulty: string): Cfg;
  generate(rng: Rng, cfg: Cfg, index: number): Puzzle;   // 같은 시드 → 같은 문제
  check(puzzle: Puzzle, answer: Answer): boolean;
  score(results: AnswerResult[], cfg: Cfg): number;      // 정답 수·오답 감점·시간
  value?(puzzle: Puzzle, answer: unknown): number | undefined;          // 선택: 답에서 채점에 쓸 숫자 → AnswerResult.value
  record?(results: AnswerResult[], cfg: Cfg): number | undefined;       // 선택: 순위표에 함께 실을 기록 → RankEntry.record
  eliminated?(results: AnswerResult[], cfg: Cfg): boolean;              // 선택: 탈락(공동 꼴찌, 0점) → RankEntry.eliminated
}
```

`value`·`record`는 답의 정오만으로 순위를 낼 수 없는 게임용이다 (10초세기: 브라우저가 잰 기록, ADR-18). `eliminated`는 value와 상관없이 꼴찌로 보낼 사람을 고른다 (ADR-38. 처음 쓴 10초세기의 탈락이 M5-92에서 없어져 지금 이 훅을 쓰는 문제열형 게임은 없다. 판형은 `BoardResult.eliminated`). 없는 게임은 `check`·`score`만 쓴다.

### 5.2b 규칙 — 판형 (board)

라운드에 **판 하나**를 모두 같이 받고, 각자 선택을 바꾸거나 카드를 뒤집거나 타일을 누르는 **수(move)**를 순서대로 둔다 (만국기, 카드 짝맞추기, 순서대로 콕). 문제를 하나씩 푸는 문제열형(`parallel`)과 달리 문제열이 없고, 참가자별 상태(`Play`)가 있다 (ADR-21).

```ts
export interface BoardRules<Cfg, Board, Play, Shared = unknown> {
  config(difficulty: string): Cfg;
  board(rng: Rng, cfg: Cfg, playerCount: number): Board;   // 같은 시드·같은 경기 시작 인원 → 같은 판
  start(board: Board, cfg: Cfg): Play;                     // 참가자별 시작 상태 (JSON 값만)
  move(board: Board, play: Play, move: unknown, atMs: number, cfg: Cfg): Play; // 받을 수 없는 수는 play 그대로
  result(board: Board, play: Play, cfg: Cfg, endMs: number): BoardResult;   // { value, atMs?, record?, noRecord?, eliminated? }
  settle?(board: Board, plays: Record<PlayerId, Play>, cfg: Cfg, endMs: number, shared?: Shared): Record<PlayerId, BoardResult>; // 선택
  done?(board: Board, play: Play, cfg: Cfg): boolean;    // 선택: 이 사람이 끝났는가 (allDoneEndSec와 함께, SPEC M5-69)
  shared?(board: Board, cfg: Cfg): Shared;               // 선택: 모두가 같이 바꾸는 판의 처음 값 (share와 짝, SPEC M5-85)
  share?(board: Board, shared: Shared, who: PlayerSlot, move: unknown, atMs: number, cfg: Cfg): Shared; // 선택: 받은 수 하나를 공유 판에 반영
}
```

- `playerCount`는 **경기 시작 인원**이다 (`match.playerCount`, 경기 중 사람이 빠져도 그대로). 서버가 `round` 메시지의 `players`로 보내 브라우저도 같은 판을 만든다. 인원과 상관없는 게임은 무시하면 된다 (SPEC M5-85)

- 수는 문제열형과 같은 `answer { round, q, a }` 메시지로 보낸다. `q`는 그 사람이 보낸 수의 순번이고 순서대로 한 번씩만 받는다 (SPEC Q46). 프로토콜 모양은 문제열형과 같다
- 받을지(시간 전, 제출 뒤, 잘못된 카드)는 게임 `move`가 정한다. 던지면 반영하지 않는다
- `Play`는 DO Storage에 그대로 저장된다. Date·Map·undefined 필드·NaN 없이 JSON 값만 담는다 (`checkBoardContract`가 확인)
- `result.atMs`가 `tieBreak: earliest`의 기준 시각이다 (만국기: 제출 시각, 미제출은 고르기 끝)
- **`settle`(선택, SPEC M5-61, ADR-40)**: 남의 play에 따라 결과가 갈리는 게임(눈치 숫자: 남과 겹쳤는지)은 제한시간이 끝날 때 참가자 전원의 play를 한꺼번에 받아 사람마다 결과를 낸다. 있으면 `result` 대신 이것으로 순위를 정한다. 수를 두지 않은 참가자는 `start`의 play로 넘기고, 결과에서 빠진 사람이나 훅이 던진 경우는 value 0이다. 서버(`boardRound.end`)와 혼자 플레이 로컬 루프(`localBoardLoop`)는 같은 `boardEntries`(`packages/shared/scoring.ts`)로 채점해 어긋나지 않는다
- `result.eliminated`(또는 settle 결과의)면 value와 상관없이 공동 꼴찌, 0점이다 (`rankByValue`, §5.4. 눈치 숫자: 겹침·미선택)
- **`done`(선택, SPEC M5-69)**: 그 사람이 더 둘 수가 없으면 참 (블록 굴리기: 구멍에 들어감). 매니페스트 `allDoneEndSec`와 함께 쓰고 `checkBoardContract`가 둘이 짝인지, 불리언·결정적인지, 시작 play가 끝나 있지 않은지 본다. 서버 `boardRound`는 수를 반영할 때마다 참가자 전원이 `done`인지 보고 그렇다면 `match.finishRoundAfter`로 마감을 당긴다 (§6.2). 혼자 플레이 로컬 루프(`localBoardLoop`)도 같은 규칙이다
- `result.atMs`는 시각이 아닌 **둘째 순위 기준**으로도 쓸 수 있다: `rankByValue`는 value가 같을 때 작은 쪽을 앞에 둘 뿐이다 (블록 굴리기: value = 도착 시간, atMs = 낙하 횟수, SPEC M5-68)
- **`shared`·`share`(선택, 짝, SPEC M5-85, ADR-48)**: 한 사람의 수가 모두의 판을 바꾸는 게임(땅따먹기: 칸 색)은 공유 판을 둔다. 서버는 받은 수마다 `play`(`move`)와 함께 공유 판(`share`)에도 **받은 순서대로** 반영하고, 그 판을 모두에게 보낸다 (§7.2). 원 그리기는 공개(`revealSec`) 때 남의 선을 그리려고 공유 판에 사람별 선을 모은다. 라운드 중에도 모두에게 가지만 씬이 그리지 않을 뿐이라, 남의 수를 숨겨야 하는 게임은 이 길을 쓰지 않는다 (SPEC Q135). `who`는 `{ id, index }`이고 index는 방 참가자 순서의 자리 번호다. 받을 수 없는 수는 공유 판을 그대로 돌려주고, 던지면 반영하지 않는다. 마감 때 마지막 공유 판을 `settle`에 넘긴다. 공유 판도 Storage에 그대로 저장되므로 JSON 값만 담는다 (`checkBoardContract`가 짝·JSON 값·입력을 바꾸지 않음·결정성·이상한 수에 던지지 않음을 본다)
- `result.noRecord`면 순위표 그 줄에 `noRecord`를 싣는다 (M5-59 다른 색 한 칸에서 만들었고, 그 게임이 점수 채점으로 바뀐 뒤(M5-65) 쓰는 판형 게임은 없다). 화면은 여럿이면 순위만, 혼자면 게임 문구 `noRecordLabel`이다 (§6.4). 순위는 여전히 `value`로 정하므로, 못 끝낸 사람을 뒤로 보내는 값은 게임이 정한다

### 5.3 규칙 — 한 무대형 (realtime)

```ts
export interface RealtimeRules<Cfg, State, Input> {
  config(difficulty: string): Cfg;
  init(players: PlayerSlot[], rng: Rng, cfg: Cfg): State;
  // 결정적, rng는 쓰지 않는다 (ADR-24). 받은 상태를 바꾸지 않고 새 상태를 돌려준다 (계약 테스트 step-pure).
  // views: 사람마다 그 사람 화면에 상대가 보이던 과거 상태 — 상대를 맞히는 판정은 이 위치로 한다 (되감기, ADR-28). 없으면 지금 상태
  step(state: State, inputs: InputFrame<Input>, dtMs: number, rng: Rng, views?: Record<PlayerId, State>): State;
  isOver(state: State, elapsedMs: number): boolean;
  ranking(state: State): RankEntry[];
  encode(state: State): object;                          // 스냅샷 직렬화
  decode(data: unknown): State;
}
```

### 5.3b 규칙 — 각자 진행형 (lane)

같은 무대를 실시간으로 달리지만 **몸끼리 막거나 밀지 않는** 게임 (인내의 계단). 서버는 사람마다 그 사람 입력 순서대로 한 입력 = 한 걸음씩 진행한다 — 같은 입력 순서 → 같은 몸이라, 네트워크가 늦어도 브라우저 예측(내 몸)이 서버와 어긋나지 않는다 (ADR-31, §7.1).

```ts
export interface LaneRules<Cfg, World, Body, Input> {
  config(difficulty: string): Cfg;
  world(rng: Rng, cfg: Cfg, players?: readonly PlayerId[]): World;  // 같은 시드·참가자 → 같은 무대. 브라우저도 라운드 시드로 만든다 (스냅샷에 싣지 않는다)
  start(world: World, slot: PlayerSlot, cfg: Cfg): Body;
  step(world: World, body: Body, input: Input | undefined, dtMs: number): Body;  // 결정적, 난수 없음, 받은 몸을 바꾸지 않는다
  finished(world: World, body: Body): boolean;            // 한 번 참이 되면 그 사람은 더 진행하지 않는다
  ranking(entries: readonly LaneEntry<Body>[], cfg: Cfg): RankEntry[];  // LaneEntry = { playerId, body, finishedStep? }
  encode(body: Body): object;                             // 몸 하나
  decode(data: unknown): Body;
  // 공유 사건 (선택, 둘 다 두거나 둘 다 두지 않는다 — SPEC M5-50, ADR-36)
  emit?(world: World, before: Body, after: Body, arriveStep: number): object | undefined;  // 이 걸음이 모두의 무대를 바꾸는가 (미로탈출: 벽을 부숨)
  apply?(world: World, event: unknown): World;            // 사건을 반영한 새 world. 받은 world를 바꾸지 않고, 모양이 이상한 사건은 무시
  // 닿음 판정 (선택, apply가 있어야 한다 — SPEC M5-104, ADR-53)
  touch?(world: World, actor: LaneActor<Body>, target: LaneActor<Body>, arriveStep: number): object | undefined;  // actor 몸이 target 몸에 닿아 사건이 생기는가 (폭탄 넘김)
}
```

- 시간은 서버 시계가 아니라 **그 사람의 걸음 수**다 (`finishedStep` = 끝낸 걸음). "먼저 끝낸 순"은 `rankByFinish(entries, dtMs)`가 매긴다: 걸음이 적을수록 앞, 같으면 공동, **못 끝낸 사람은 모두 rank = 인원 수(0점)이고 `noRecord`** — Q45 동점 규칙의 예외 (SPEC Q70·Q71)
- `step`은 `cfg`를 받지 않는다. 난이도가 있는 게임은 `world`에 값을 담는다 (인내의 계단은 난이도가 없어 상수를 쓴다)
- 한 걸음 = `1000 / tickRate` ms (`dtMs`). 시간이 걸린 값(점프 유예, 무적)은 걸음 수가 아니라 **ms로** 두어 `tickRate`를 바꿔도 같은 동작이 되게 한다. 걸음·스냅샷·한도 값은 `laneTiming(manifest)` 하나에서 나온다 (`stepMs`·`snapMs`·`stepsPerMessage`·`maxSteps`·`aheadSteps`·`behindSteps`)
- 스냅샷 `s`는 `LaneSnapshot` = `{ bodies: { [playerId]: encode(몸) }, done?: { [playerId]: 끝낸 걸음 }, events?: LaneEvent[] }`. 씬이 받는 snapshot·confirmed·past도 같은 모양이다
- 씬은 매 프레임 `net.frame()`이 돌려주는 `LaneFrame` = `{ me?: { prev, curr, alpha }, others?: { [playerId]: { prev, curr, alpha, done } } }`으로 그린다. 상대도 내 몸과 같은 모양(앞뒤 몸과 비율)이고, 걸음 번호 축에서 사람마다 따로 보간한 값이다 (§7.1, ADR-46)
- **공유 사건**: 한 사람의 걸음이 모두의 무대를 바꾸는 게임(미로탈출의 벽 부수기)은 `emit`·`apply`를 둔다. `step`은 무대를 바꾸지 않고 몸에 표시(예: `broke`)만 남기고, `emit`이 그것을 사건으로 내면 서버가 방의 world에 `apply`한다. `LaneEvent` = `{ e: 사건, at: { [playerId]: 그 순간 그 사람의 걸음 수 } }` — p에게는 걸음 `at[p] + 1`부터 유효하다. 스냅샷은 지금까지의 사건을 **전부** 싣는다 (사람당 몇 개뿐이라 작고, 놓친 스냅샷·재접속을 따로 맞출 필요가 없다). 씬은 시드 world에 `applyLaneEvents(rules, world, snapshot.events)`로 차례로 반영해 그린다 (§7.1)
- **참가자**: `world`의 `players`는 플레이 시작 때 자리에 있던 사람의 id를 정렬한 목록이다 (`laneParticipants`). 서버는 방 상태로, 브라우저는 첫 스냅샷의 `bodies` 키로, 미리보기는 자리 목록으로, 혼자 플레이는 `[나]`로 같은 목록을 만든다. 참가자가 필요한 게임(폭탄 돌리기의 처음 폭탄)만 쓴다
- **도착 걸음 (`arriveStep`)**: 사건이 **남의 몸**을 바꿀 때 그 효과가 시작되는 걸음. 서버는 `laneArriveStep` = 지금 흐른 걸음 + 앞섬 한도 + 1을 넘긴다 — 그 순간 누구도 그 걸음을 보냈을 수 없어(앞섬 한도), 사건이 브라우저에 닿기까지의 흔들림이 앞섬 한도(0.5초)보다 작으면 받는 사람이 앞서 예측한 몸이 고쳐지지 않는다. 남의 몸을 바꾸는 사건은 그 전 걸음에서 효과가 없게 만든다 (폭탄 돌리기: 넘겨받는 폭탄은 `since`부터 들고, 남이 터진 폭발로 끝나는 것은 `boom.arrive`부터). 미로탈출의 벽처럼 무대만 바꾸는 사건은 쓰지 않는다
- **닿음 판정** (SPEC M5-104, ADR-53): 몸이 닿아 생기는 사건(폭탄 넘김)은 `touch`로 둔다. 판정은 **actor(넘긴 사람) 화면 기준**이다: actor의 브라우저가 내 걸음 n의 몸과 지금 그리는 상대 기록(걸음 m의 서버 몸)으로 `touch`를 돌려, 사건이 나오면 바로 예측 사건으로 보여 주고 입력과 함께 주장(`c`)을 보낸다. 서버는 같은 두 몸(자기 몸 기록)으로 `touch`를 다시 돌려 확정한다 (`touchLaneEvent`: 자기 자신, |n − m| > 검증 시간 상한 `LANE_TOUCH_MAX_MS`(0.5초, SPEC Q138), 정수가 아닌 걸음, 던짐은 사건 없음). target 몸은 클라이언트가 고른 기록이라 `touch`는 모양을 믿지 않는다. 그 사이 무대가 바뀌었으면(여러 사람이 사건을 낼 수 있는 게임에서 남의 사건이 먼저 도착함) 서버 결과가 다르고, actor 화면의 넘김이 되돌아간다. 폭탄 돌리기는 폭탄이 1개라 넘길 수 있는 사람이 한 명뿐이어서 이 다툼이 없다 (SPEC Q139)
- 계약 검사는 `checkLaneContract` (난이도별 world 결정성·금지 API, 최대 인원 start, 같은 입력열 → 같은 몸, 몸 왕복, 이상한 입력, ranking에 참가자 한 번씩. 공유 사건이 있으면 둘 다 있는지, 이상한 사건, apply가 world를 바꾸지 않는지, 사건을 반영하며 진행해도 결정적인지. `touch`가 있으면 apply도 있는지, 같은 두 몸 → 같은 사건인지, 받은 world·몸을 바꾸지 않는지, 이상한 몸에 던지지 않는지)

### 5.4 씬

```ts
export interface GameScene {
  create(ctx: GameSceneContext): Phaser.Types.Scenes.SceneType;
  preloadAssets?: AssetManifest;   // 이미지 아틀라스, 사운드
}
// GameSceneContext: { me, players, difficulty, seed, startedAt?, durationSec?, input, net, events, sound?: { play, bed? }, t(key, vars?), hud?, reveal? }
```

`GameScene` 타입은 Phaser 타입을 참조하므로 `packages/shared/game.ts`에서는 `import type`만 쓴다 (런타임 의존 없음).

보조 타입은 `packages/shared/game.ts`에 있다. 모르고 쓰면 틀리기 쉬운 약속만 적는다.

- `RankEntry.rank`는 1부터, 동점이면 같은 rank. `value`는 `manifest.scoring.metric` 값. 선택 필드 `record`는 순위와 함께 보여 줄 기록(ms)으로, 순위·점수 계산에는 쓰지 않는다 (10초세기: `value` 오차, `record` 멈춘 기록). 선택 필드 `noRecord: true`는 보여 줄 기록이 없다는 뜻이다 (인내의 계단에서 못 오른 사람, `rankByFinish`) — 결과 화면은 여럿이면 순위만, 혼자면 게임 문구 `noRecordLabel`(없으면 "기록 없음")을 보여 준다 (SPEC M5-31). 선택 필드 `eliminated: true`는 탈락이다: `rankByValue`가 value와 상관없이 rank = 인원 수(공동 꼴찌, 0점)로 두고 나머지끼리 순위를 매긴다 (SPEC Q94. 문제열형 `eliminated` 훅, 판형 `BoardResult.eliminated`: 눈치 숫자의 겹침·미선택)
- `AnswerResult.value`는 게임의 `value` 훅이 답에서 뽑은 숫자다. 서버·로컬 루프가 채점할 때 함께 저장한다 (Storage 스키마에도 있다)
- `InputFrame<I>`: 그 틱에 입력이 없는 사람은 키가 없다
- `PlayerSlot.index`(0~11)는 색상·시작 위치에 쓴다
- `GameSceneContext.net`(`send`, `onSnapshot`)은 혼자 플레이의 로컬 루프와 멀티의 서버 연결이 같은 모양이라 씬 코드는 그대로 쓴다
- `onSnapshot(cb(snapshot, confirmed, past))`: 멀티 한 무대형의 `snapshot`은 예측이라 틀릴 수 있고, `confirmed`는 서버가 확인한 마지막 상태, `past`는 상대를 그릴 조금 과거의 서버 상태다. 탈락처럼 **되돌릴 수 없는 연출은 확인된 상태로**, **상대는 `past`로** 그린다 (M4-19·M4-21, §7). 로컬 루프는 `confirmed`·`past`를 주지 않는다 — `snapshot`이 곧 판정이다
- `GameSceneContext.startedAt`은 플레이 시작(서버 `endsAt` − 제한시간)을 브라우저의 `performance.now()` 기준으로 바꾼 값이다. 씬이 늦게 떠도 모두 같은 순간부터 잴 수 있다 (10초세기)
- `GameSceneContext.durationSec`은 이번 판 제한시간(초)이다. 방 경기는 넘기지 않아 `manifest.durationSec`을 쓰고, 오늘의 도전은 10분(`DAILY_DURATION_SEC`)을 넘긴다 (SPEC M10-9). 제한시간으로 입력을 막는 씬은 `ctx.durationSec ?? manifest.durationSec`을 쓴다. `manifest.durationSec`을 바로 쓰면 오늘의 도전에서 일반 경기 시간이 지나 조작이 막힌다
- `GameSceneContext.reveal?.onRanking(cb)`는 공개 시간(`manifest.revealSec`)이 있는 게임에만 있다 (SPEC M5-62). 라운드가 끝나 순위가 오면 cb를 부르고, 이미 와 있으면 구독하자마자 한 번 부른다(재접속하면 씬이 늦게 뜬다). 공개 동안 씬은 그대로 살아 있으므로 연출을 이어 그리면 된다. 길이는 서버가 정하고 화면은 결과 마감 − `ROUND_RESULT_MS`에 결과 화면으로 넘어간다
- `GameSceneContext.events.emit(type, payload)`은 씬 → 화면 알림이다. 방 화면은 화면에 쓰지 않고 type별 마지막 값만 E2E 디버그 훅 `window.__hocade.sceneEvent(type)`에 남긴다 (눈치 숫자의 공개 진행 `reveal`, SPEC M5-63). 데모 페이지는 게임마다 필요한 것을 자기 훅에 싣는다
- `GameSceneContext.sound?.play(name)`은 효과음이다 (SPEC M10-5). 씬은 답을 낸 즉시 `correct`·`wrong`(10초세기는 멈춘 순간 `stop`, M10-20)만 내고, 카운트다운 틱·시작·라운드 끝·최종 1위는 방 화면(`MatchScreen`)이 페이즈에 맞춰 낸다. `sound.bed?.(name, seconds)`는 배경 소리를 깔고 멈추는 함수를 돌려준다 (10초세기 두근두근, M10-21) — 씬은 멈출 때와 씬이 내려갈 때(`SHUTDOWN`·`DESTROY`) 그 함수를 부른다. 음소거·음량·소리 합성은 웹(`lib/sound.ts`, 설정은 `lib/volume.ts`)이 맡아 음소거면 아무 일도 하지 않고, 깔린 뒤에 음소거하면 배경 소리도 바로 그친다. 크기는 설정 창의 효과음 음량을 따른다. 없을 수 있으므로 씬은 `ctx.sound?.`로 부른다
- **배경음악**(SPEC M10-24, Q93)은 씬 계약 밖이다. 화면이 `useBackgroundMusic(on)`(`lib/music.ts`)으로 "지금 나와야 하는가"만 알린다 — 홈·로비는 늘, 경기 화면은 최종 결과에서만. 실제로 트는 것은 화면이 원함 · 배경음악 음소거 아님 · 탭이 보임이 모두 맞고 사용자가 한 번 누른 뒤다(브라우저가 그 전에는 소리를 막는다). 화면이 바뀔 때 끄고 켜는 알림을 한 박자 모아 판단해 최종 결과 → 로비에서 끊기지 않는다. 곡은 "통통 대기실" 하나(음표 문자열, 파일 없음)이고 실제로 트는지는 `<html data-music>`(E2E용)에 남는다
- **설정 창**(`components/SettingsMenu.tsx`, SPEC M10-25)은 홈·로비·경기 화면 위쪽 ⚙️에서 연다: 언어, 효과음·배경음악의 음소거 + 음량 막대. 음소거와 음량은 따로 저장한다(`hocade.sound`·`hocade.soundVolume`, `hocade.music`·`hocade.musicVolume`). 음소거면 막대가 0, 풀면 음소거 전 음량, 막대를 0으로 내리면 음소거(풀면 기본 음량: 효과음 100%, 배경음악 50%). 경기 화면에서는 언어 항목을 뺀다
- 점수형 숫자 입력 게임(구구단·큐브세기)은 답마다 `events.emit("feedback", { q, correct })`를 낸다. 데모 페이지가 이것을 `window.__hocade.feedback`으로 E2E에 보여 준다 (SPEC M10-6)
- 게임 `i18n.ts`의 선택 키 **`note.<난이도>`**는 그 난이도로 하는 라운드의 시작 전 설명에만 빨간 글씨로 더해진다 (`gameIntro(id, lang, difficulty)`, SPEC M10-26). 오늘의 도전 안내(`DailyPlay`)도 그날 난이도의 이 키를 붙인다. 처음 쓴 10초세기 탈락 안내는 M5-92에서 지웠고, 지금은 한붓그리기 매우 어려움의 끝 칸 안내(`note.very-hard`, M5-99)만 쓴다. 그 게임에 있는 난이도만 키로 쓸 수 있다 (`packages/games/i18n.test.ts`)
- `GameSceneContext.t(key, vars?)`는 그 게임 `i18n.ts`의 문구다. 씬이 그리는 글은 모두 여기서 온다 (화면 문구는 `apps/web/i18n/messages`, §11.4). `{이름}` 자리는 `vars`로 채운다
- `GameSceneContext.seed`는 이번 라운드 시드(서버 `round` 메시지)다. 문제 풀이형 씬은 서버가 문제를 보내 주지 않으므로 이 값으로 `createRng(seed)`를 만들어 서버와 같은 문제를 같은 순서로 생성한다 (§7)
- `GameModule`은 `manifest.kind`로 `rules`가 문제열형(`parallel`)·판형(`board`)·한 무대형(`realtime`)·각자 진행형(`lane`) 중 무엇인지 정해진다

### 5.5 게임 목록

```ts
// packages/games/index.ts
export const games = { gugudan, "patience-stairs": patienceStairs /* ... */ };  // manifest + rules (서버·웹)
export const scenes = {
  gugudan: () => import("./gugudan/scene"),
  "patience-stairs": () => import("./patience-stairs/scene"),
};                                                              // 웹 전용, 게임별 코드 분할
```

### 5.6 게임 추가 절차 (방 로직 수정 없음)

1. docs/GAMES.md에 규칙 절을 쓰고 `pnpm new:game <id>` (판형은 `--kind board`, 한 무대형은 `--kind realtime`, 각자 진행형은 `--kind lane`, 미리 보기는 `--dry-run`). `scripts/new-game.mjs`가 템플릿 폴더(`_template-*`)를 복사해 이름을 바꾸고, `packages/games/index.ts`의 `games`·`texts`·`scenes` 등록, 디버그 훅(`apps/web/lib/debug.d.ts`), 데모 페이지(`app/dev/<id>`), E2E 뼈대(`e2e/dev-<id>.spec.ts`), 소개 페이지 자리(ko·en `gameAbout.<id>` 자리 문구, `public/games/sizes.json` 크기), 로비 아이콘 자리(`public/games/icons/<id>.svg`)까지 만든다. 만든 직후 상태로 계약 테스트·빌드·E2E가 통과한다. 하나라도 이미 있으면 아무것도 쓰지 않는다
2. `manifest`, `rules`, `scene`, `i18n`을 규칙에 맞게 바꾼다. 숫자 입력이 필요하면 `_ui/numpad.ts`를 쓴다. `generate`에서 판정을 만족할 때까지 다시 뽑는다면 그 판정에 `Math.sin`·`cos`처럼 엔진마다 끝자리가 다를 수 있는 함수를 쓰지 않는다 (ADR-20)
3. 계약 테스트 통과: 게임 테스트에서 `@hocade/shared/testing`의 `checkRealtimeContract`·`checkParallelContract` 결과가 빈 배열 (매니페스트 값, 결정성·`Math.random`·`Date.now` 금지, `players.min`·`max` 인원, 직렬화 왕복, 순위 형식). 테스트 전용이라 `@hocade/shared` 본체에서는 내보내지 않는다
4. 로비 게임 목록·무작위 선택 테스트는 등록된 게임 목록을 따라가므로 고치지 않는다
5. `manifest.modes`로 할 수 있는 곳을 정한다 (§5.1). 공개 전 단계는 따로 두지 않는다: 테스트를 다 마친 뒤 배포한다. 내릴 때는 `modes: []`. 코드(배포)로 바꾸고, 배포 없이 KV로 바꾸는 원격 설정은 두지 않는다 (ADR-44·ADR-52)

---

## 6. 서버 (Worker + Durable Objects)

### 6.1 역할 나누기

| 파일 | 하는 일 |
|---|---|
| `index.ts` | HTTP 라우팅, 게스트 토큰 발급, 접속 티켓 발급, WebSocket을 GameRoom으로 전달 |
| `token.ts` | HMAC 서명·검증. 게스트 토큰(30일, 방문 시 갱신)과 접속 티켓이 키 하나(`AUTH_SECRET`)를 쓰고, 서명 내용에 용도를 넣어 서로 바꿔 쓸 수 없다 |
| `RoomHub.ts` | 짧은 방 코드 발급·조회·만료. 전역 인스턴스 하나(`global`)가 코드 ↔ 무작위 GameRoom ID를 SQLite에 둔다. 생성 후 10분 안에 아무도 들어오지 않으면 해제되고, GameRoom이 첫 입장(hello 확인, welcome 전) 때 `activate`, 방 정리 때 `release`를 부른다 (SPEC Q27). 둘 다 **코드와 GameRoom ID가 함께 맞을 때만** 바꾸고, `activate`가 false면 그 hello를 `badTicket`으로 거부한다 — 정리된 방이 아직 유효한 티켓으로 되살아나거나, 같은 코드를 다시 받은 다른 방의 코드를 지우지 않게 (M7-18) |
| `room/GameRoom.ts` | DO 클래스. WebSocket 연결, 메시지 검증 후 분배, DO Storage 저장·복구만 담당 (얇게 유지) |
| `room/context.ts` | 모든 방 모듈이 받는 `RoomContext` 타입 |
| `room/schedule.ts` | 예약 목록. 예약을 데이터(`kind`, `key`, `data`)로 SQLite에 두고 DO alarm 하나를 가장 이른 예약에 맞춘다 |
| `room/handshake.ts` | hello 전 연결의 거부 규칙. GameRoom과 Worker(없는 방 코드)가 같이 써서 응답으로 코드 존재가 드러나지 않게 한다 |
| `room/lobby.ts` | 입장·퇴장·강퇴·설정(정원 포함), 방장 위임, 재접속 유예, 정원·경기 중 대기, 이모지 반응. 반응은 로비·라운드 결과·최종 결과(`REACTION_PHASES`)에서만 받아 저장 없이 모두에게 알리고, 카운트다운·플레이 중에는 에러 없이 버린다 (SPEC M7-14). 횟수 제한(연결당 초당 3회, 넘으면 무시)은 연결 단위라 GameRoom이 `ReactionLimiter`로 먼저 거른다. `FEATURES.reactions`를 끄면 GameRoom이 `react`를 받는 자리에서 바로 버린다 (M2-18, ADR-25) |
| `room/match.ts` | 상태 머신, 경기 시작·다시하기(`start`·`rematch`, 방장만), 라운드 시작·종료, 게임 선택 호출, 점수 집계, 라운드 형태별 runner 선택 |
| `room/parallelRound.ts` | 문제열형 라운드: 답안 채점(문제당 한 번, 순서대로), 2초 묶음 저장, 시간 종료 시 순위. 시드는 match가 `round`로 보낸다 |
| `room/boardRound.ts` | 판형 라운드: 시드로 판을 만들고, 참가자별 `play`에 수를 반영(`rules.move`), 2초 묶음 저장, 시간 종료(`allDoneEndSec`가 있으면 모두 `done` 뒤 그만큼 당김, §6.2) 시 `rules.result`로 순위 (§5.2b) |
| `room/answerSave.ts` | 문제 풀이형 답안 2초 묶음 저장 (SPEC Q48) |
| `room/realtimeRound.ts` | 한 무대형 라운드: 틱 루프(`playing` 동안만), 입력 저장, 틱마다 스냅샷 전송. 라운드 상태는 메모리에만 둔다 (§7) |
| `room/laneRound.ts` | 각자 진행형 라운드: 입력을 받는 즉시 그 사람 몸에 한 걸음씩 `step`, 틱 타이머(`playing` 동안만)는 스냅샷·뒤처진 사람 채우기·모두 끝났는지만. 라운드 상태는 메모리에만 둔다 (§7.1) |
| `packages/shared/scoring.ts`, `selection.ts` | 방 모듈이 호출하는 순수 계산 (점수, 순위, 게임 선택, 시작 가능 여부) |

- `GameRoom`·`RoomHub`은 M0에서 최종 이름 그대로 빈 클래스로 등록했다 (SQLite 백엔드 DO, `wrangler.jsonc` `migrations` 태그 `v1`). 클래스 이름을 바꾸거나 지우려면 새 마이그레이션 태그가 필요하다
- `Env` 타입은 직접 쓰지 않고 `wrangler types`로 생성한다 (`worker-configuration.d.ts`, `pnpm typecheck` 때 갱신)

```ts
// room/context.ts — 모든 모듈이 받는 공통 객체
export interface RoomContext {
  readonly state: RoomState;                    // 참가자, 페이즈, 라운드, 점수
  send(to: PlayerId, msg: ServerMsg): void;     // hello를 마친 연결에만
  broadcast(msg: ServerMsg, except?: PlayerId): void;
  live(): ReadonlySet<PlayerId>;                // 지금 살아 있는 연결의 참가자 (연결 점검, SPEC Q59)
  reject(to: PlayerId, code: ErrorCode): void;  // error 후 연결 종료 (정원 초과, 강퇴)
  closeRoom(): Promise<void>;                   // 마지막 참가자가 빠지면 코드 해제 + Storage 삭제
  schedule(at: number, event: RoomEvent): Promise<void>; // event = { kind, key?, data? }. kind·key가 같으면 바꿔 씀
  cancel(kind: string, key?: string): Promise<void>;
  save(): Promise<void>;
  metric(m: Metric): void;                      // 이용 통계 한 줄 (apps/server/metrics.ts, SPEC M7-2). 던지지 않고 기다리지 않는다
  readonly matchLog: MatchLog;                  // D1 판 기록 (apps/server/matchLog.ts, SPEC M7-21, §10). 순서대로 보내고 기다리지 않는다
}
// 각 모듈은 예약 처리 함수를 kind별로 내놓는다: export const events: Record<string, EventHandler>
type EventHandler = (ctx: RoomContext, data: unknown) => void | Promise<void>;
```

**예약은 함수가 아니라 데이터로 저장한다** (ADR-12). 함수는 Hibernation·배포로 메모리가 지워지면 사라지지만, SQLite에 둔 예약은 남는다. 시각이 되면 `GameRoom.alarm`이 `kind`에 맞는 처리 함수를 부른다. 처리 함수가 지킬 것:

- **지금 상태와 맞는지 먼저 확인한다.** 알람은 조금 늦게, 또는 두 번 올 수 있다 (at-least-once). 예: 유예 만료는 "아직 끊긴 상태이고 끊긴 시각이 같은가", 라운드 종료는 "이 라운드 번호가 아직 진행 중인가"를 본다. 재접속하면 그 사람의 유예 예약을 `cancel`한다
- **`data`를 zod로 검사한다.** 이전 배포의 코드가 저장한 예약일 수 있다. 모양을 바꾸면 이전 모양도 읽거나 새 `kind`를 쓴다. 지금 코드에 없는 `kind`는 로그를 남기고 버린다
- **판정은 `endsAt` 기준이다.** 깨어나는 데 걸리는 수~수십 ms 지연이 결과를 바꾸지 않는다
- 예약 하나가 실패하면 로그를 남기고 지운 뒤 다음 예약으로 넘어간다. 같은 시각의 예약은 등록 순서로 실행한다

```ts
// room/match.ts — 라운드 형태별 실행기
export interface RoundRunner {
  start(ctx: RoomContext, game: GameModule, seed: number): void | Promise<void>;
  onMessage(ctx: RoomContext, game: GameModule, player: Player, msg: MatchMsg): void | Promise<void>; // answer / input
  onDisconnect(ctx: RoomContext, player: Player): void | Promise<void>;
  end(ctx: RoomContext, game: GameModule): RankEntry[];
}
// game은 match가 지금 라운드 게임을 찾아 넘긴다. runner의 라운드 상태는 방 상태에 둔다 (예: 문제열형 답안 state.parallel)
const runners: Record<GameKind, RoundRunner> = {
  parallel: parallelRound, board: boardRound, realtime: realtimeRound, lane: laneRound,
};
// 게임 형태 분기는 이 한 곳뿐. 팀전·턴제가 생기면 runner 파일 추가

function nextRound(ctx: RoomContext, after: number, played: string[]) {
  // 경기를 시작할 때의 인원(match.playerCount)으로 고른다. 경기 중 인원 변동은 보지 않는다 (SPEC Q19)
  const id = pickRoundGame(rounds, index, playerCount, played, games, rng, excluded); // shared/selection.ts
  // ... playing에 들어갈 때 runners[game.manifest.kind].start(ctx, game, seed)
}
function endRound(ctx: RoomContext) {
  const ranking = runners[game.manifest.kind].end(ctx, game);
  const scores = roundScores(ranking);          // shared/scoring.ts
  // ...
}
```

```ts
// room/GameRoom.ts — 얇은 분배기
export class GameRoom extends DurableObject {
  async webSocketMessage(ws, raw) {
    const player = playerOf(ws);                // 연결에 붙여 둔 신원 (Hibernation 뒤에도 남음)
    if (!player) return this.authenticate(ws, raw); // 첫 메시지는 hello + 유효한 티켓, 아니면 error 후 종료
    const msg = parseClientMsg(raw);            // zod 검증
    if (msg.t === "ping") return pong;
    if (msg.t === "start" || msg.t === "rematch") return match.control(this.room, player, msg); // 방장만
    if (msg.t === "answer" || msg.t === "input") return match.handle(this.room, player, msg); // playing 중인 runner로
    return lobby.handle(this.room, player, msg);                                // settings, kick
  }
  async alarm() { /* 지난 예약을 kind별 처리 함수로 실행 */ }
}
```

hello 처리 (M2-7):

- 첫 메시지가 hello가 아니면 `error{badTicket}`, JSON·스키마가 틀리면 `error{badMessage}`를 보내고 닫는다 (close 1008). hello를 기다리는 시간 제한은 없다
- 티켓은 서명·만료·방 ID(이 DO의 ID)를 확인한다. 틀리면 `error{badTicket}` 후 닫는다
- 티켓 확인(crypto) 동안은 `blockConcurrencyWhile`로 다른 이벤트를 막아, hello 바로 뒤에 보낸 메시지도 확인된 연결로 처리된다
- 확인된 뒤 형식이 틀린 메시지는 `error{badMessage}`만 보내고 연결은 유지한다
- 같은 참가자의 이전 연결이 남아 있으면 `error{replaced}`를 보내고 닫은 뒤 새 연결이 자리를 차지한다 (SPEC Q38). 닫기 전에 연결의 신원을 떼어, 그 close가 끊김 처리로 이어지지 않게 한다

저장·복구 (M2-8): 방 상태(`RoomState`: 코드, 페이즈·`endsAt`, 방장, 자리, 설정, 진행 중인 경기, 문제 풀이형 답안)는 바뀔 때마다 Storage 한 키에 저장한다 (문제 풀이형 답안만 2초 묶음, §7). DO가 다시 시작하면 zod로 검사해 읽고, 자리의 `connected`를 지금 남은 연결에 맞춘다 (Hibernation에서 깨어나면 연결이 남아 있고, 배포로 다시 시작하면 모두 끊겨 있다).

테스트:

- `scoring`, `selection`, 게임 `rules` → Vitest 단위 테스트 (빠름)
- `lobby`, `match`, `parallelRound`, `boardRound`, `realtimeRound`, `laneRound` → 가짜 `RoomContext`(전송 내역을 배열에 기록)로 단위 테스트
- `GameRoom` 전체 → `@cloudflare/vitest-plugin`으로 로컬 DO를 띄워 시나리오 테스트 (입장 → 시작 → 라운드 → 결과)

### 6.2 방 상태 머신

```mermaid
stateDiagram-v2
  [*] --> Lobby
  Lobby --> Countdown: 방장 시작 (라운드별 게임이 현재 인원으로 진행 가능)
  Countdown --> Playing: endsAt 도달
  Playing --> RoundResult: 제한시간 or isOver or 모두 끝남(+allDoneEndSec)
  RoundResult --> Countdown: 남은 라운드 있음
  RoundResult --> Final: 마지막 라운드
  Final --> Lobby: 다시하기
  Lobby --> [*]: 모두 퇴장 + 유예 만료
```

| 페이즈 | 길이 (`endsAt`) | 들어갈 때 보내는 것 |
|---|---|---|
| countdown | **게임 설명 10초**, 실시간형 게임(한 무대형·각자 진행형)은 뒤에 **준비 3초**가 붙어 13초 (SPEC Q43·M5-37·M5-42, `room/match.ts countdownMs`) | `round`(게임·시드·난이도, `endsAt` = 플레이 종료 시각) → 페이즈 patch. 경기 중 재접속한 사람에게는 `match.resendRound`가 welcome 뒤에 같은 `round`를 다시 보낸다 (`RoomView`에는 게임·시드가 없다). 화면: 설명 화면의 큰 숫자는 **마지막 `COUNT_FROM_MS`(5초)부터** 센다 (앞은 읽는 시간이라 숫자가 없다). 문제 풀이형(문제열형·판형)은 10초 내내 설명 화면. **실시간 게임은 그 뒤 `STAGE_READY_MS`(3초) 동안 게임 화면을 띄워** 브라우저가 시드로 만든 시작 상태(서버 runner `start`와 같은 `init`·`start`)를 그리고 그 위에 3·2·1을 겹친다 — 무대와 모두의 시작 위치를 보며 다같이 준비한다. 씬은 처음 받은 ctx를 끝까지 쓰므로 바꿔 끼우는 net(`lib/netcode/stageNet.ts`)을 주고, 진짜 연결(`realtimeNet`·`laneNet`)은 playing에서 만들어 잇는다 — 그 전 입력은 버린다 (서버가 쓰지 않아 예측만 어긋난다). 문제 풀이형은 첫 문제가 미리 보이므로 하지 않는다 (SPEC M5-35) |
| playing | 게임 `durationSec`. 종료 시각은 카운트다운 마감 + 제한시간으로 `round`에서 이미 알린 값이라 알람이 늦어도 바뀌지 않는다. 이 값은 `match.playEndsAt`에도 저장한다. **모두 끝나면 일찍 끝난다**: lane은 기본 바로, 매니페스트 `allDoneEndSec`가 있으면 그 초 뒤(판형은 `done` 훅으로 판단). `match.finishRoundAfter`가 새 마감 = min(지금 + N초, 지금 마감)으로 `endsAt`만 당겨 저장·재예약하고 페이즈 patch로 알린다 (SPEC M5-69) | 페이즈 patch, runner `start`. 마감을 당기면 페이즈 patch(`endsAt`)를 한 번 더 |
| roundResult | 6초 (SPEC Q18). 매니페스트 `revealSec`이 있으면 그 앞에 **공개**가 붙어 `revealSec` + 6초 (`roundResultMs`, SPEC M5-62) | runner `end`의 순위로 `result` → 페이즈 patch. 이번 라운드 순위는 `match.ranking`에 저장해 두고, 이 페이즈에 재접속한 사람에게는 `resendRound`가 `round`(endsAt = 처음 알린 플레이 종료 시각 `match.playEndsAt`, 그 필드가 없던 저장분은 결과에 들어간 시각)와 `result`를 다시 보낸다. 화면: 공개 중(마감 − `ROUND_RESULT_MS` 전)에는 플레이하던 게임 화면을 그대로 두고(씬을 다시 만들지 않음, 입력 없음, 남은 시간 바·터치 버튼 숨김) 씬이 `ctx.reveal.onRanking`으로 순위를 받아 연출한다. 남은 6초는 결과 화면 |
| final | 30초, 그 안에 방장이 `rematch`를 보내면 바로 로비 (SPEC Q43) | 최종 `result` → 페이즈 patch |
| lobby | 없음 (`endsAt` null) | 페이즈 patch. 설정은 그대로 |

- 전환은 **서버 절대 시각**(`endsAt`)으로 예약 (`ctx.schedule` → DO alarm, 6.1). 경기의 예약은 `phaseEnd` 하나뿐이고 `data`의 페이즈·라운드가 지금과 같을 때만 넘어간다. 클라이언트는 표시만
- 페이즈가 바뀔 때마다 방 상태(`phase`, `endsAt`, `match`: 라운드 번호·게임·시드)를 저장하므로 DO가 다시 시작해도 남은 예약으로 이어진다
- 메시지는 데이터(`round`·`result`)를 먼저, 페이즈 patch를 나중에 보낸다 (화면이 바뀔 때 그릴 값이 이미 있게)
- **원래 플레이 종료 시각과 페이즈 마감을 나눈다** (SPEC M5-69): `round.endsAt`·`match.playEndsAt`은 라운드 내내 그대로이고 수의 기준 시각(`match.playStartAt`)과 씬의 시작 시각이 이것으로 정해진다. 마감을 당기면 `state.endsAt`(페이즈 마감)만 바뀌고, 화면의 남은 시간 막대는 둘 중 이른 쪽을 따른다 (`GameStage`). 씬은 다시 만들지 않는다
- `start`는 로비에서, `rematch`는 최종 결과에서만 받는다. 방장이 아니면 `error{notHost}`
- 라운드 시작(카운트다운 진입) 시 게임 선택 함수가 실행됨 (아래 6.3)

### 6.3 인원·난이도 규칙

**방 최대 인원은 12명.** 방장이 정원을 2~12명으로 정할 수 있다(기본 12, 현재 인원보다 작게는 불가). 게임 후보는 정원이 아니라 **경기를 시작할 때의 실제 인원**으로 거르고, 게임별 `players.min`·`max` 밖이면 아래 규칙으로 처리한다. **조(heat) 나누기는 하지 않는다** (SPEC Q20).

| 상황 | 처리 |
|---|---|
| 방 인원 < 게임 `min` | 해당 게임을 이번 라운드 후보에서 제외 |
| 방 인원 > 게임 `max` | 해당 게임을 이번 라운드 후보에서 제외. 큰 방에서도 하게 하려면 게임이 12명까지 지원한다 (예: 인원에 따라 무대 크기를 조절한다) |
| 난이도 | 방장이 방 전체 난이도 하나를 선택 (기본 normal). 개인별 핸디캡 없음. 방에서 고를 수 있는 난이도는 **`ROOM_DIFFICULTIES`(보통·어려움)**뿐이다 (`packages/shared/selection.ts`, 서버 `settingsAllowed`·로비 선택지·소개 페이지가 같이 쓴다). 매우 어려움(`very-hard`)은 블록 굴리기·도형 맞추기·한붓그리기 manifest에 있지만 오늘의 도전에서만 쓴다 (SPEC Q130). 게임이 지원하지 않는 난이도는 **그 게임의 기본 난이도로 대체**(`difficultyFor`). 방 난이도가 하나뿐인 게임은 설정을 무시하고, 로비의 그 라운드 줄에 "난이도 고정"으로 표시 |
| 라운드 수 | 1~5, 기본 3. 새 방은 3라운드 모두 무작위, 난이도 normal (SPEC Q37) |
| 게임 선택 방식 | 라운드마다 특정 게임 또는 무작위. 게임은 라운드 시작(카운트다운 진입) 때 **경기 시작 인원**(`match.playerCount`)으로 정한다. 무작위 후보(`randomCandidates`)는 등록 게임에서 방장이 뺀 게임(`settings.excluded`, SPEC M5-74)과 **그 라운드 뒤에 지정된 게임**을 빼고 인원으로 거른 것이다. 그중 이번 경기에서 가장 덜 나온 게임에서 뽑는다 (지정 라운드로 나온 게임도 센다). 그래서 후보가 모두 한 번씩 나와야 다시 섞인다 (`pickRoundGame`, SPEC Q14). 뺀 게임도 지정 라운드에는 그대로 나온다 |
| 시작 조건 | 지정 게임 중 현재 인원으로 못 하는 게 있거나, 무작위 라운드에 후보(`randomCandidates`)가 없으면 시작 불가. 뺀 게임·뒤 라운드 지정 게임 때문에 막힌 무작위 라운드는 웹이 따로 안내한다(`blockedByExclusion`) (`blockedRounds`가 막힌 라운드 번호를 돌려준다. 서버는 `start`에 `error{badSettings}`, 웹은 버튼 비활성화). 1명이면 `players.min = 1`인 게임과 `players.solo`인 게임만 (`fitsPlayers`, SPEC Q17. 눈치 숫자는 1명·3~12명이라 2명이면 지정·무작위 모두 후보가 아니다) |
| 경기 중 인원 감소 | **보지 않는다** (SPEC Q19, 2026-12-02 사용자 결정). 시작 때 인원으로 모든 라운드를 확인했으므로 라운드를 바꾸거나 건너뛰지 않는다. 눈치 숫자도 3명으로 시작했다가 2명이 되면 그대로 한다. 배포로 게임이 빠진 라운드만 무작위로 대체하고, 후보가 없으면 건너뛴다. 인원은 자리 수(재접속 유예 중 포함)다 |

### 6.4 점수 규칙

- 라운드 순위 산정: 매니페스트 `scoring`에 따라 게임 규칙의 `score()`/`ranking()` 결과 정렬
- 라운드 점수: **N명 기준 1등 N-1점 … 꼴등 0점** (점수 = N − rank, N은 그 라운드 순위표 인원). 동점은 같은 rank라 높은 쪽 점수를 함께 받는다: 4명 공동 1등 2명 → 3·3·1·0, 공동 꼴등 2명 → 3·2·1·1 (SPEC Q45)
- 최종 순위: 총점 → 1위 횟수 → 마지막 라운드 순위 순으로 비교하고, 모두 같으면 공동 순위. 마지막 라운드에 순위가 없는 사람은 그 비교에서 가장 뒤 (SPEC Q45)
- 라운드 `result`의 `scores`는 그 라운드 점수, 최종 `result`는 최종 순위(`value` = 총점)와 총점. 서버는 끝난 라운드의 순위표를 방 상태(`match.results`)에 쌓아 최종 순위를 계산한다
- 라운드 순위의 동점은 **게임마다 다르다**. 매니페스트 `scoring.tieBreak`이 정하고 두 규칙이 함께 쓰인다: `shared`면 공동 순위(구구단·10초세기·인내의 계단), `earliest`면 먼저 도달한 사람이 위(카드 짝맞추기·만국기) — SPEC Q47. 문제열형에서 "먼저"의 기준은 **마지막 답을 낸 시각**(`AnswerResult.atMs`)이고, 답이 없으면 가장 뒤다. 한 무대형은 `rules.ranking()`이 순위를 직접 내므로 이 경로를 타지 않는다
- 점수 계산은 `packages/shared/scoring.ts` 한 곳에만 존재 (게임은 순위만 제공)
- **1인 경기**: 순위 점수는 늘 0점이라, 화면은 라운드 순위의 `value`(게임이 낸 점수·기록)를 그대로 보여준다
- 라운드 순위에 `record`가 있으면 결과 화면은 기록을 앞에, 순위를 정한 `value`를 곁들여 보여 준다 (예: "9.77초 · 오차 0.23초", `apps/web/lib/resultText.ts`). `value` 이름은 게임 문구의 `valueLabel`이다. 점수 게임(`metric: points`)은 게임 문구 `pointsLabel`(땅따먹기 "{value}칸")이 있으면 "점" 대신 그 단위로 보여 주고, 매니페스트 `scoring.decimals`가 있으면 정수 `value`를 그 자리만큼 나눠 소수로 보여 준다(원 그리기 "87.3%", 순위는 정수 `value`로 정한다). 시간 게임(`metric: time`)은 1/100초가 기본이고 `scoring.decimals`가 있으면 그 자리까지 보여 준다(그린라이트 "0.287초") (최종 순위의 경기 점수는 그대로 "점"). `noRecord`면 값 글 대신 순위만(혼자면 `noRecordLabel`) 보여 준다 (`describeEntry`). `eliminated`면 기록 옆에 "탈락"(기록이 없으면 "탈락"만, 혼자여도 같다). 최종 순위에는 `record`·`noRecord`·`eliminated`를 싣지 않는다
- 최종 결과(여럿)는 앞 3명을 시상대(보이는 자리 2·1·3, 받침 색·높이·왕관은 순위 숫자를 따름), 4등부터를 목록으로 그리고, 사람마다 공용 캐릭터를 SVG로 그린다(`lib/podium.ts`·`lib/figure.ts`, 1등은 만세 + 왕관, 나간 사람은 회색). 경기 화면은 높이가 고정이라 순위 부분만 스크롤한다 (SPEC M10-31). 라운드 결과 순위표와 로비 참가자 목록도 색 점 대신 같은 캐릭터(서기)를 쓴다 (M10-33)
- 라운드 결과 화면은 그 라운드 순위만, 누적 점수는 최종 결과에서만 보여준다. 화면은 페이즈가 roundResult로 바뀐 순간 쌓인 그 라운드 기록(`history` 마지막)을 그린다 — 다음 라운드의 `round`·최종 `result`가 페이즈 전환보다 먼저 오므로, 지금 `round`·`result`를 읽으면 그 사이에 다음 게임 단위로 잠깐 다시 그려진다(눈치 숫자 "2" → 구구단 "2점"). 결과 중 재접속해 `history`가 비어 있을 때만 지금 값을 쓴다

### 6.5 연결·이탈

| 상황 | 처리 |
|---|---|
| 일시 끊김 | 30초 유예 (`graceExpired` 예약, key = playerId). 같은 `playerId`로 재접속하면 자리 복구·예약 취소, 유예가 지나면 자리가 빠지고 다시 오면 새 참가자. DO가 다시 시작하면 끊김 이벤트를 못 받은 자리도 유예를 시작한다. 배포 뒤 아무도 다시 오지 않아 DO가 깨어나지 않는 방은 **연결 점검**(`connectionCheck`, 자리가 있는 동안 페이즈와 상관없이 10분마다, 입장할 때마다 다시 건다)이 깨워 같은 처리를 한다 (SPEC Q59) |
| 직접 나가기 | **로비에서만.** 나가기 버튼이 `leave`를 보내면 유예 없이 자리를 바로 빼고(`removeSeat`, 방장 위임·마지막이면 방 정리는 아래와 같다) 클라이언트는 홈으로 간다. 뒤이은 연결 종료는 자리가 없어 무시된다. 경기 중 `leave`는 `lobby.handle`이 무시한다. 다시 오면 새 참가자 (SPEC Q80) |
| 방장 이탈 | 나가기는 즉시, 끊김은 유예 만료 시 연결된 참가자 중 가장 먼저 들어온 사람에게 방장 위임, 연결된 사람이 없으면 남은 사람 중 가장 먼저 들어온 사람 (SPEC Q39) |
| 마지막 참가자 이탈 | 나가기는 즉시, 끊김은 유예가 끝나면 RoomHub 코드 해제 + DO Storage 전부 삭제 (SPEC Q27). 배포로 끊긴 뒤 아무도 오지 않은 방은 연결 점검 + 유예로 늦어도 10분 30초 뒤 정리된다 (SPEC Q59). hello 전 연결은 방 상태를 저장하지 않으므로 아무도 들어오지 않은 방은 남는 데이터가 없다 (hello 마감 예약 한 줄은 실행 뒤 지워진다, §9.3) |
| 게임 중 이탈 | 따로 처리하지 않는다. 입력이 없는 참가자와 같아 그 라운드는 그대로 집계된다. 유예(30초)가 지나 자리가 빠지면 그 뒤 라운드의 참가자에 들어가지 않는다 (라운드 시작 때 자리로 참가자를 정하기 때문) |
| 새 참가자 입장 | **로비에서만 허용.** 경기 중(첫 카운트다운 ~ 최종 결과)에 링크로 온 사람은 자리를 받지 못하고 `waiting{matchInProgress}`만 받는다 (연결은 유지). 방이 로비로 돌아올 때 `lobby.admitWaiting`이 들어온 순서대로 들여보내고, 정원이 찼으면 그때 `roomFull`로 거부한다. 대기자는 자리가 없으므로 **broadcast를 받지 않는다** (경기 내용을 흘리지 않는다). 관전 모드는 필요해지면 추후 개발 |
| 강퇴 | 방장 권한, **로비에서만** (경기 중 `kick`·`settings`는 `lobby.handle`이 무시한다). 유예 중인 사람도 가능. 같은 방 재입장 차단 (방 상태의 `kicked` 목록, guestId 기준. 브라우저 저장소를 지우면 우회 가능하며, 비회원 단계에서는 감수) |
| 정원 초과 | 정원(기본 12명)이 차면 입장 거부 ("방이 가득 찼어요"). 끊긴 자리도 정원에 센다 |
| 중복 접속 | 같은 참가자가 다른 창에서 들어오면 새 연결이 자리를 차지하고, 이전 연결은 `error{replaced}` 후 종료. 클라이언트는 replaced를 받으면 자동 재접속하지 않는다 (SPEC Q38) |

---

## 7. 실시간 처리 (한 무대형)

| 항목 | 결정 |
|---|---|
| 권위 | 서버 권위. 클라이언트는 입력만 보냄 |
| 서버 틱 | 기본 20Hz (`manifest.tickRate`로 게임별 조정). `playing` 페이즈에서만 동작 |
| 입력 메시지 | **틱마다 입력 하나**를 만들어 번호(seq)를 붙여 **틱마다 바로** `{seq, i: [입력], view}`으로 보낸다 (초당 20회, `INPUT_BATCH` 1, ADR-27). `view`는 그 틱 화면에 상대를 그리던 서버 틱(`past`의 틱, 되감기 판정용, ADR-28). 메시지 하나에 최대 `INPUT_MAX_PER_MESSAGE`(12)개까지 실을 수 있다 (lane 묶음에 맞춘 값, ADR-35. 한 무대형 서버 줄은 `MAX_QUEUE`(6)를 넘으면 오래된 것부터 버린다). **가만히 있으면 만들지 않는다** (메시지 0, 서버는 입력 없음 = 제자리). 틱 사이에 눌렸다 떼어진 버튼은 그 틱 입력에 담는다 (짧은 탭이 씹히지 않게) |
| 스냅샷 | 틱마다 전체 상태 브로드캐스트 (상태가 작아 델타 불필요). 사람마다 서버가 쓴 마지막 입력 seq(`ack`)와 지금 되감는 틱 수(`lag`, 0이면 뺀다)를 싣는다. 상대 입력은 싣지 않는다 (ADR-26) |
| 그리기 (M4-21, ADR-26) | 브라우저는 씬에 세 가지를 준다 (`net.onSnapshot(cb(snapshot, confirmed, past))`, `lib/netcode/realtimeNet.ts`). **나와 입력 없는 사물은 예측**(`snapshot`), **상대는 과거 서버 상태**(`past`), 되돌릴 수 없는 연출(낙사)은 서버가 확인한 상태(`confirmed`·`past`)로 그린다. 상대 입력은 미리 알 수 없으므로 상대는 실제로 있던 자리만 그린다 — 외삽하지 않아 상대가 방향을 바꾸거나 멈춰도 튀지 않는다 |
| 예측 (나·입력 없는 사물) | 가장 최근 스냅샷에서 출발해 **서버와 같은 `rules.step`·같은 되감기(`views`)로 지금 시점까지** 진행한다. 나는 ack 이후의 내 입력을 한 틱씩 그대로, 입력이 없는 사물은 서버와 똑같이 맞고, 상대는 입력 없음(제자리)으로 둔다. 그래서 키를 누르면 내 캐릭터가 바로 움직이고, 입력 없는 사물을 공격하면 바로 반응한다. "지금 시점" = 브라우저 틱 + offset이고, offset은 내 입력이 실제로 몇 틱 뒤에 쓰였는지(ack가 바뀐 스냅샷의 틱 − 그 입력을 만든 브라우저 틱)를 재서 최근 10개 중 가장 큰 값을 쓴다 — 서버 시계를 추정하지 않는다. 최대 12틱 앞까지만 간다 (스냅샷이 끊기면 멈춘다, SPEC Q60). 내 입력이 모자란 틱은 입력 없음이고, 움직이는 중이면 내 입력 앞에, 멈춘 뒤면 뒤에 둔다 (`lib/netcode/predict.ts`) |
| 과거 상태 (상대) | 받은 스냅샷을 틱별로 들고, 가장 최근 틱보다 `INTERP_TICKS`(2틱) 과거를 목표로 **브라우저 틱마다 한 틱씩** 따라간다 (SPEC Q66). 목표보다 2틱 이상 뒤처지면 두 틱씩 따라잡고, 2틱 이상 앞서면(스냅샷이 늦게 오는 중) 한 틱 쉬며, 가장 최근 틱은 넘지 않는다. 이 허용 폭 때문에 실제로 그리는 시점은 가장 최근 틱보다 0~2틱 과거 사이를 오가고, 0틱(여유 없음)에 붙으면 스냅샷이 조금만 늦어도 상대가 멈칫한다 (SPEC M4-24에서 실측 후 다시 정한다). 10틱 넘게 뒤처지면(탭이 잠깐 백그라운드) 바로 목표로 간다. 씬은 두 상태 사이를 틱 간격으로 보간한다 (`lerpFactor`) |
| 되감기 판정 (M4-22, ADR-28) | 서버는 지난 `MAX_REWIND_TICKS`(8틱, SPEC Q67) 상태를 들고 있다가, 입력을 쓰는 틱에서 사람마다 lag = 틱 − 입력의 `view`(0~8로 자름)를 구해 그만큼 과거 상태를 `step`의 `views`로 넘긴다. 입력이 없는 틱은 마지막 lag를 쓴다. 게임은 상대를 맞히는 판정(예: 공격 명중)을 그 과거 위치로 하고 결과(넉백 등)는 지금 몸에 준다 — 내 화면에서 맞은 것은 서버에서도 맞는다. 브라우저 예측도 같은 규칙(내 lag는 내 입력의 view, 상대 lag는 스냅샷 `lag`)으로 되감아, 상대의 공격에 내가 맞는지도 서버와 같다. view를 절대 틱으로 보내므로 줄 때문에 입력이 예측보다 이르거나 늦게 쓰여도 되감는 시점은 화면과 같다. 남는 어긋남: 줄이 진행 중인 공격 도중에 비면 그 뒤 입력의 lag가 한 틱 바뀌어, 경계에 선 상대만 결과가 달라진다 (다음 스냅샷에서 서버 결과로 고쳐진다). 대가: 지연이 큰 상대에게는 피한 뒤에 맞을 수 있다 (최대 0.4초) |
| 시간 동기화 | (재)접속 때 ping 3회, 그 뒤에는 라운드 시작 등 필요할 때 `syncClock()`으로 다시 잰다. 왕복이 가장 짧은 표본의 오프셋을 쓴다 (`apps/web/lib/ws.ts`). 주기적 ping은 보내지 않는다: 메시지마다 쉬던 DO가 깨어나 로비에서도 실행 시간 요금이 붙기 때문 (SPEC Q40) |
| 큰 방 | 조로 나누지 않는다. 게임이 인원에 맞춰 무대·화면 배율을 조절한다 |
| 라운드 상태 | **메모리에만 둔다** (SPEC Q53). 틱마다 저장하면 rows written이 커지고, 배포 때는 WebSocket이 어차피 모두 끊긴다. DO가 다시 시작해 상태를 잃으면 `end()`가 빈 순위를 돌려주고 그 라운드는 점수 없이 넘어간다 |
| 조기 종료 | `isOver`면 제한시간을 기다리지 않고 `match.finishRoundNow`가 마감 예약(`phaseEnd`)을 지금으로 당긴다. 페이즈 전환 길은 `match.ts` 한 곳뿐이다 |
| 입력 줄 (서버) | 사람마다 받은 입력을 줄에 쌓아 **틱마다 하나씩, 받은 순서대로** 쓴다. 이미 받은 번호는 버리고, 줄이 `MAX_QUEUE`(6)를 넘으면 오래된 것부터 버린다 (빨리 보내도 빨라지지 않는다). 줄이 마르면 그 틱은 입력 없음(제자리)이고 `JITTER_TARGET`(1)개가 오면 바로 다시 쓴다 — 흔들려 한꺼번에 온 입력은 줄에 남아 다음 흔들림을 흡수한다. 스냅샷에는 사람마다 쓴 마지막 seq(`ack`)를 싣는다. 내 캐릭터의 서버 시간축은 내 지연만큼 뒤에 있고, 상대 화면에는 거기서 다시 (상대 지연 + 2틱)만큼 늦게 보인다 (ADR-23·ADR-26·ADR-27, SPEC Q65) |

### 7.1 각자 진행형 (lane, ADR-31)

한 무대형 runner는 서버 틱마다 입력을 하나씩 쓰고 줄이 비면 입력 없음으로 진행한다. 점프처럼 한 틱 차이로 결과가 갈리는 게임은 입력이 한 틱만 밀려도 착지가 달라져 내 화면이 고쳐진다. 몸끼리 부딪히지 않으면 남의 입력을 기다릴 필요가 없으므로, 사람마다 자기 입력 순서대로만 진행한다.

| 항목 | 결정 |
|---|---|
| 걸음과 메시지 | 걸음은 `tickRate`(인내의 계단 60Hz), 입력 메시지와 스냅샷은 `snapshotRate`(20Hz)로 나눈다 (ADR-35). 첫 스냅샷(tick 0, 플레이 시작)을 받은 뒤부터 **가만히 있어도 걸음마다 입력 하나**를 만들어 번호(seq)를 붙이고, `stepsPerMessage`(= tickRate / snapshotRate, 3)개씩 묶어 한 무대형과 같은 `{t: "input", seq, i}`로 보낸다 (초당 20회 — SPEC Q71). seq n = 그 사람의 n번째 걸음. `view`는 쓰지 않는다. 끝났거나 제한시간이면 덜 찬 묶음도 바로 보낸다 |
| 걸음 시계 (브라우저) | 걸음은 **걸음 시계**(걸음 0의 시각 + n × stepMs)를 따라 진행한다. 씬이 화면 프레임마다 부르는 `net.frame()`이 시계상 지난 걸음만큼 진행하고, 타이머(snapMs)는 프레임이 멈출 때(탭이 가려짐)를 위한 예비다. 프레임이 늦게 와(느린 기기, 부하) 밀린 걸음은 한꺼번에 진행해 `INPUT_MAX_PER_MESSAGE`(12)개씩 나눠 보낸다 (한 번에 `behindSteps`까지). 시계는 스냅샷마다 `지금 − tick × snapMs`로 재어 **앞으로만 당긴다** — 첫 스냅샷 처리가 늦으면(화면을 불러오는 중) 그만큼 늦게 시작한 셈이 되어, 당기지 않으면 1초 넘게 뒤처진 채로 서버가 입력 없음으로 채우고 늦게 온 진짜 입력을 버려 점프가 씹힌다 (M5-34 손보기) |
| 서버 적용 | 받는 즉시 그 사람 몸에 걸음마다 `step`. 이미 쓴 번호는 버리고, 번호가 비면(끊긴 동안 보낸 것) 빈 걸음은 입력 없음. 끝낸(`finished`) 뒤 입력은 받지 않는다 |
| 앞섬 한도 | 실제 흐른 걸음(`(지금 − 플레이 시작) / stepMs`) + `LANE_MAX_AHEAD_MS`(0.5초, 60Hz에서 30걸음)를 넘는 걸음, 제한시간의 걸음 수(`durationSec × tickRate`)를 넘는 걸음은 버린다 (속도 조작 방지) |
| 뒤처짐 한도 | 흐른 걸음보다 `LANE_MAX_BEHIND_MS`(1초, 60걸음) 넘게 뒤처진 사람은 틱마다 서버가 입력 없음으로 채운다 (끊긴 사람). 브라우저는 스냅샷 `ack`가 자기 번호보다 앞서면 거기서 이어 가고, 시계도 `ack + behindSteps`걸음까지 당긴다 (채웠다는 것은 흐른 걸음이 적어도 그만큼이라는 뜻). 멈춰서 벌 수 있는 시간도 이것이 상한이다 |
| 스냅샷 | 틱 타이머(`playing`에서만)가 `snapshotRate`(20Hz)로 `{tick, s: LaneSnapshot, ack: 사람마다 걸음 수}`를 보낸다. tick은 **플레이 시작부터 흐른 시간 / snapMs**다 (보낸 횟수도, 걸음 번호도 아니다). 타이머가 늦게 불리면 번호를 건너뛴다 — 브라우저가 번호로 시각을 재기 때문이다. 횟수로 세면 타이머가 50ms 대신 약 52ms마다 불리는 만큼 번호가 시간보다 밀려, 상대를 그릴 시점이 받은 스냅샷을 앞질러 상대가 보간 없이 건너뛰었다 (M5-52 실기기 진단: 59초에 1.2초 밀림, 상대 멈춤 프레임 96%). 모두 끝나면 마지막 스냅샷을 한 번 더 보내고 `finishRoundNow`로 마감을 당긴다 |
| 내 몸 (브라우저) | 서버 몸 + ack 이후 내 입력을 다시 적용. 서버도 같은 입력을 같은 순서로 쓰므로 **고쳐지는 일이 없다** (서버가 뒤처진 나를 채웠을 때, 남의 공유 사건이 끼어들었을 때만 바뀐다). 지연 시뮬레이션(지연 0~400ms 흔들림, 프레임 간격 8~120ms 포함)에서 고쳐짐 0번 (`laneNet.test.ts`) |
| 공유 사건 (ADR-36) | 서버는 걸음마다 `emit`을 보고, 사건이 나오면 **방의 world 하나**에 바로 `apply`하고 그 순간 사람마다 걸음 수를 `at`에 적는다 — 사건 뒤의 걸음은 누구든 새 world를, 그 전 걸음은 옛 world를 썼으므로 `at`과 맞는다. 같은 칸을 둘이 부수면 서버가 먼저 받은 쪽만 사건이 되고, 늦은 쪽의 `step`은 이미 없는 벽을 보므로 횟수를 쓰지 않는다. 브라우저 예측의 무대 = 시드 world + 서버 사건 전부(모두 `at[나] ≤ ack`라 ack 이후 입력보다 먼저) + ack 이후 내 걸음이 낸 예측 사건. 그래서 내가 부순 벽은 바로 사라지고, 내 사건만 있으면 고쳐짐 0번이다. 남이 부순 벽이 이미 예측한 내 걸음 사이에 끼어들면 그 스냅샷에서 한 번 고쳐진다 (그 벽에 붙어 있던 순간뿐). 씬에 넘기는 snapshot `events`는 서버 사건 + 내 예측 사건이고, 상대의 사건은 알림을 받는 즉시 그린다 — 상대 캐릭터는 그 사람의 재생 지연 D만큼 과거로 그리므로 벽이 부수는 동작보다 최대 D(대개 0.25~0.45초) 먼저 사라질 수 있다 (그대로 둔다: 2026-11-30 사용자 결정, D가 커진 뒤에도 유지 2026-12-03 SPEC Q107. 벽을 재생 걸음에 맞추면 그 사이 내 몸이 그려진 벽을 통과한다) |
| 닿음 판정 (ADR-53, SPEC M5-104) | 브라우저: 게임에 `touch`가 있으면 걸음마다 내 몸과 상대마다 재생 걸음 앞뒤 기록(서버 몸, 가까운 쪽부터)으로 `touch`를 돌린다. 닿으면 내 예측 사건으로 바로 반영하고(넘긴 폭탄이 바로 떠난다), 주장 `{k: 묶음 안 순서, to: 상대, m: 상대 기록의 걸음}`을 그 묶음의 `input.c`로 보낸다. 주장은 ack될 때까지 그 걸음의 입력과 함께 들고 있다가, 다시 적용할 때도 같은 상대 몸으로 판정한다. 서버: 닿음 판정이 있는 게임은 사람마다 최근 몸 기록(`historySteps` = 뒤처짐 + 앞섬 + 검증 상한 + 한 묶음 + 1걸음)을 두고, 주장한 걸음을 적용한 직후 그 몸과 상대의 걸음 m 기록으로 `touchLaneEvent`를 돌려 사건이 나오면 공유 사건과 같이 `at`을 적어 반영한다. 기록이 없거나(아직 받지 않은 걸음, 오래된 걸음) 참가자가 아니면 거절한다. 사건이 받는 사람에게 주는 효과는 도착 걸음(`laneArriveStep`)부터라 받는 사람의 몸은 고쳐지지 않는다. 지연 시뮬레이션(`bombPassSim.test.ts`, 2026-12-12): 2·3명 편도 0~400ms 흔들림에서 내 몸 고쳐짐 0번·넘김 뒤집힘 0번, 받는 사람이 사건을 받을 때 도착 걸음까지 최소 11걸음 여유. PC(편도 15~55ms)·LTE(40~160ms) 3명은 화면에서 닿고도 못 넘긴 프레임 0. 상대 그리기 지연 D가 0.5초를 넘는 사람(나쁜 망)이 섞이면 검증 상한에 걸려 한 판에 1~3초 못 넘긴다. 12명(폭탄 1개)도 고쳐짐·뒤집힘 0번이다. 폭탄을 4명당 1개로 둔 시안에서는 두 사람이 같은 사람에게 거의 같이 넘기면 늦은 쪽이 거절돼 60초에 1~3번 되돌아갔다 (그래서 폭탄 1개, SPEC Q139) |
| 그리기 (브라우저) | `net.frame()`이 `LaneFrame`을 돌려준다. 내 몸은 직전·지금 걸음과 걸음 시계의 소수 부분(**한 걸음 늦게 그린다**, 60Hz에서 약 17ms), 상대도 **같은 걸음 시계의 걸음 번호 축**에서 그린다: 스냅샷마다 사람별로 `(ack, 몸)`을 쌓고, 재생 걸음(걸음 시계 − D) 앞뒤 기록의 몸과 비율을 `others`로 준다. 스냅샷의 상대 몸은 그 시각의 몸이 아니라 **서버가 그때까지 받은 걸음**의 몸이라, 보낸 시각(`tick`)을 축으로 보간하면 상대 업로드 흔들림이 20Hz 묶음 경계에서 0걸음·6걸음으로 그림에 섞인다 (ADR-46, staging 실측). D는 사람마다 매 프레임 잰 필요 지연(걸음 시계 − 받은 최신 걸음 + 한 묶음)의 최근 3초 98백분위 + 10ms를 목표로, 재생 속도로만 천천히 맞춘다: 늘릴 때는 0.9배까지 느리게, 줄일 때는 1.05배까지 빠르게 (도착이 갑자기 늦어질 때 버퍼가 바닥나지 않게 늘리기를 더 빠르게 둔다. 값은 `LANE_DRAW`, SPEC Q105. 사람마다 따로는 Q106). 받은 최신 걸음을 넘으면 그 몸에서 멈추고 외삽하지 않는다. 결승 표시(`done`)는 재생 걸음이 결승 걸음을 지난 뒤 켠다. 씬은 frame이 없을 때(카운트다운 미리보기)만 `onSnapshot`의 snapshot·past를 그린다 |
| 혼자 플레이 | `lib/localLaneLoop.ts`가 서버 역할 (걸음 시계를 따라 내 몸을 진행하고 `frame()`도 같은 모양, 내 사건을 무대에 반영해 `events`에 싣고, 끝나거나 제한시간이면 순위) |
| 라운드 상태 | 한 무대형과 같이 메모리에만 둔다 (SPEC Q53) |

비용: 가만히 있어도 사람마다 초당 20개 메시지가 온다 (한 무대형은 움직일 때만). 걸음을 60Hz로 올리면서 3걸음씩 묶어 메시지 수는 그대로다 (SPEC Q71·M5-52). 보내는 스냅샷은 과금되지 않는다 (INFRA §5).

문제열형은 라운드 시작(카운트다운 진입) 때 `round` 메시지로 `seed`만 보내고, 클라이언트가 `generate()`로 문제를 만든 뒤 답을 제출한다. 서버는 같은 함수로 채점한다 (`room/parallelRound.ts`).

- 문제는 `createRng(seed)` 하나로 0번부터 차례로 `generate(rng, cfg, i)`한다 (계약 테스트와 같은 방식). 서버는 방마다 만든 문제를 메모리에 두고, Hibernation·재시작으로 지워지면 저장된 seed로 다시 만든다
- **문제당 한 번, 순서대로** (SPEC Q46): `answer.q`가 그 사람이 지금까지 낸 답 수와 같을 때만 받는다. 오답이어도 다음 문제로 가므로 찍기(연타)로 점수를 얻을 수 없다. 다른 라운드 번호, 플레이 시작 때 자리에 없던 사람, `endsAt`이 지난 답은 무시한다
- 정답 여부는 클라이언트도 같은 `check`로 알 수 있어 따로 보내지 않는다. 서버 기록이 권위다. 답의 모양은 믿지 않고, `check`가 던지면 오답이다
- `AnswerResult.atMs`는 서버가 받은 시각 − 플레이 시작(`endsAt` − 제한시간)
- 게임에 `value` 훅이 있으면 답에서 뽑은 숫자를 `AnswerResult.value`로 함께 저장한다. 훅이 던지거나 유한한 수가 아니면 저장하지 않는다. 10초세기는 이 값(브라우저가 잰 기록)을 쓰되, `atMs`와 2초(임시값) 넘게 다르면 `atMs`를 쓴다 — "서버 시각 기준"의 예외이고 검증은 게임 `score`가 한다 (ADR-18)
- 답안은 메모리에 바로 반영하고 Storage에는 **2초마다 묶어 저장**한다 (SPEC Q48, ADR-13). 저장을 기다리는 타이머가 있는 동안 DO는 Hibernation에 들지 않으므로, 잃을 수 있는 것은 배포·장애로 끊긴 순간의 최대 2초분이다
- 제한시간이 끝나면 참가자마다 `score(답안)`을 매겨 `manifest.scoring.order`로 순위를 정한다. 같은 점수는 게임의 `tieBreak`대로 가른다 — `earliest`면 마지막 답을 낸 시각(`atMs`)이 이른 쪽이 위다 (SPEC Q47). 게임에 `record` 훅이 있으면 순위표에 기록을 함께 싣는다

판형(`room/boardRound.ts`)도 같은 시드·같은 `answer` 메시지를 쓴다.

- 판은 `rules.board(createRng(seed), cfg, 경기 시작 인원)` 하나다. 서버는 메모리에 두고, 지워지면 저장된 seed로 다시 만든다
- 참가자별 `play`와 받은 수의 개수를 방 상태(`state.board`)에 두고 2초 묶음으로 저장한다. `q`가 그 개수와 같을 때만 받고, 받을지는 `rules.move`가 정한다
- 제한시간이 끝나면 `rules.result`로 값·기준 시각·기록을 받아 순위를 정한다. `earliest`는 `result.atMs`로 가른다

### 7.2 판형 공유 판 (SPEC M5-85, ADR-48)

`shared`·`share` 훅이 있는 판형 게임(땅따먹기)만 쓴다. 없는 판형 게임은 위 흐름 그대로이고 `board` 메시지를 받지 않는다.

| 항목 | 결정 |
|---|---|
| 서버 반영 | 수를 받은 순서대로 `share`에 넣는다. 같은 칸을 거의 동시에 누르면 **서버가 나중에 받은 수**가 남는다 (SPEC Q119) |
| 보내기 | `{ t: "board", round, s: 공유 판, ack: { 사람: 반영된 수 개수 } }`를 **50ms 묶음**(`BOARD_SEND_MS`, SPEC Q123)으로 모두에게 보낸다. 판이 그대로여도(받을 수 없는 수) ack가 바뀌었으므로 보낸다. 처음 판은 보내지 않는다 (브라우저가 시드로 같은 판을 만든다). `playing`일 때만 보내고, 마감 때 남은 묶음을 바로 보낸다 |
| 늦은 수 | 제한시간 뒤 `manifest.lateMs`(땅따먹기 300ms, SPEC Q122)까지 받는다. `match.enterPhase`가 playing 마감 알람을 `endsAt + lateMs`에 걸고, 화면 마감 `endsAt`은 그대로다 |
| 브라우저 (`lib/netcode/boardNet.ts`) | 내 수를 보내는 순간 **확인된 판(서버) + ack 뒤의 내 수**를 같은 `shareMove`로 겹쳐 그린다 (`snapshot`, 서버 판은 `confirmed`). 서버도 같은 순서·같은 함수로 반영하므로 남이 같은 칸을 건드리지 않으면 내 화면은 한 번도 고쳐지지 않는다. 남이 같은 칸을 뒤에 누른 경우만 서버 판으로 고쳐진다 |
| 재접속·DO 재시작 | `match.resendRound`가 `round` 뒤에 runner의 `resend`로 지금 공유 판을 그 사람에게 보낸다. 공유 판은 `state.board.shared`에 play와 같이 2초 묶음으로 저장된다 |
| 혼자 플레이 (`localBoardLoop`) | 같은 `shareMove`로 공유 판을 쌓아 snapshot으로 넘기고, 그 판으로 채점한다 |

---

## 8. 프로토콜

```ts
// packages/shared/protocol.ts
export const PROTOCOL_VERSION = 12;  // 메시지 모양·의미가 바뀌면 올린다. 바뀐 이력은 protocol.ts 주석

type ClientMsg =
  | { t: "hello"; v: number; ticket: string; client: { platform: "web" | "ios" | "android"; build: string } }
  | { t: "settings"; settings: RoomSettings } | { t: "start" }   // 설정은 로비에서 방장이 바꿀 때마다 전송
  | { t: "answer"; round: number; q: number; a: unknown }
  | { t: "input"; seq: number; i: unknown[]; view?: number; c?: { k: number; to: PlayerId; m: number }[] }  // 틱(lane은 걸음)마다 하나씩, 최대 12개. seq = i[0]의 번호 (ADR-23·ADR-27), view = 화면에 상대를 그리던 서버 틱 (ADR-28), c = lane 닿음 주장 (§7.1, ADR-53)
  | { t: "ping"; c: number } | { t: "kick"; target: string } | { t: "rematch" }
  | { t: "leave" }                                   // 로비에서 직접 나가기, 자리를 유예 없이 뺀다 (§6.5, SPEC Q80)
  | { t: "react"; e: EmojiId };                      // EMOJI_IDS 8종만 (목록 밖은 badMessage), 자유 텍스트 없음. REACTION_PHASES에서만 전달

type RoomSettings = {
  capacity: number;                       // 2~12
  rounds: (string | "random")[];          // 길이 1~5, 게임 id 또는 "random"
  difficulty: string;
  excluded: string[];                     // 무작위에서 뺄 게임 id, 없으면 [] (SPEC M5-74)
};

type RoomView = {                         // welcome에 전체, state patch에 바뀐 필드만
  code: string; phase: RoomPhase; hostId: PlayerId; players: RoomPlayer[]; settings: RoomSettings;
  endsAt: number | null;                  // 지금 페이즈가 끝나는 서버 시각, lobby는 null (SPEC Q44)
};

type ServerMsg =
  | { t: "welcome"; you: PlayerId; state: RoomView; serverTime: number }
  | { t: "state"; patch: Partial<RoomView> }
  | { t: "round"; round: number; gameId: string; gameVersion: number; seed: number; difficulty: string; endsAt: number; players?: number } // 카운트다운 시작 때, endsAt = 플레이 종료 (SPEC Q44), players = 경기 시작 인원 (판 크기, SPEC M5-85)
  | { t: "board"; round: number; s: unknown; ack: Record<PlayerId, number> }  // 판형 공유 판, 50ms 묶음 (§7.2, ADR-48)
  | { t: "snap"; tick: number; s: unknown; ack?: Record<PlayerId, number>; lag?: Record<PlayerId, number> } |  // ack: 참가자별 반영된 마지막 입력 seq (ADR-23), lag: 참가자별 되감는 틱 수 (ADR-28) { t: "result"; ranking: RankEntry[]; scores: Record<PlayerId, number> }
  | { t: "pong"; c: number; s: number } | { t: "error"; code: ErrorCode } | { t: "upgradeRequired"; minBuild: string }
  | { t: "reaction"; from: PlayerId; e: EmojiId }
  | { t: "waiting"; reason: "matchInProgress" };  // 경기 중 대기 안내. 정원 초과는 error{code:"roomFull"} 후 연결 종료 (SPEC Q32)
```

- 모든 수신 메시지는 zod 스키마로 검증 후 처리
- **크기·빈도 제한** (SPEC Q76, `room/messageLimit.ts`): 메시지 하나 8,192자, 연결 하나가 2초에 120개. 넘으면 hello 전후 상관없이 `error{code:"badMessage"}` 후 연결을 닫는다 (자리가 있으면 바로 재접속 유예 시작). 파싱·처리 전에 확인한다. 정상 클라이언트는 초당 20개 + ping, lane 따라잡기도 한 번에 최대 5메시지(60걸음 ÷ 12)라 닿지 않는다. 새 에러 코드를 만들지 않아 `PROTOCOL_VERSION`은 그대로다 — 클라이언트는 `badMessage`를 종료 에러로 보지 않아 평소처럼 재접속하고, 재접속은 `/ws`·티켓 요청 제한(Q75·Q34)에 걸린다
- **버전 확인**: `hello.v`가 서버 최소 버전보다 낮으면 `upgradeRequired`. 앱스토어 버전은 웹보다 늦게 갱신되므로 필요
- 게임 규칙이 바뀌면 `manifest.version` 증가. 클라이언트 번들에 없는 게임 버전이면 해당 게임을 후보에서 제외

---

## 9. 신원·인증 (회원/비회원)

### 9.1 모델

```ts
type PlayerIdentity =
  | { kind: "guest"; guestId: string; nickname: string }
  | { kind: "member"; userId: string; nickname: string; avatar?: string };
```

GameRoom은 이 타입만 안다. 회원 여부에 따라 달라지는 것은 **기록 저장 여부와 부가 기능**뿐이고, 게임 규칙은 동일하다.

### 9.2 방식

| 대상 | 방식 | 저장 |
|---|---|---|
| 비회원 | 첫 방문 시 Worker가 **서명된 게스트 토큰**(무작위 `guestId`, HMAC) 발급. DB 쓰기 없음 | 브라우저 쿠키/localStorage |
| 회원 | **Better Auth** + Drizzle + D1. 소셜 로그인 (Google, Apple, 국내용 Kakao) | D1 |
| 게스트 → 회원 전환 | 가입 시 기존 `guestId`를 회원에 연결해 최근 전적 이관 | D1 |

- 게스트를 DB에 만들지 않는 이유: 방문자 대부분이 비회원이라 쓰기 비용·개인정보 보관을 최소화
- 대안: Better Auth의 anonymous 플러그인(익명 사용자를 DB에 생성하고 `onLinkAccount`로 연결). 게스트 기능이 늘면 전환 검토

### 9.3 WebSocket 접속 티켓

```
1. 클라이언트 → Worker  POST /api/rooms/:code/ticket  (게스트 토큰 또는 회원 세션)
2. Worker → 짧은 수명(60초) 서명 티켓 { playerId, kind, nickname, roomId, exp } + 응답에 roomId
3. 클라이언트 → WS /ws/:code?room=<roomId>  hello{ticket}
4. GameRoom DO → 티켓 서명·만료·방 ID 검증 → (첫 입장이면 RoomHub activate) → 입장
```

**RoomHub를 한 번만 거친다** (SPEC M7-16): RoomHub는 전역 인스턴스 하나라, 재접속마다 티켓 발급과 `/ws`에서 두 번 부르면 배포 직후 모두가 함께 다시 붙을 때 한곳에 몰린다. 그래서 티켓 응답에 `roomId`를 실어 `/ws/:code?room=`이면 Worker가 RoomHub 없이 바로 GameRoom에 넘긴다. 경로의 코드가 그 방 코드인지는 첫 입장 때 RoomHub `activate(code, roomId)`가 확인하고(M7-18), 티켓이 방 ID에 묶여 있어 다른 방에는 들어갈 수 없다. `room`이 없는 요청(구버전 탭)은 코드로 RoomHub에서 찾는다. 형식이 틀리거나 이 네임스페이스가 만들지 않은 `room`은 없는 방과 같이 처리한다. 브라우저는 재접속마다 티켓을 받기 전에 0~3초 무작위로 기다린다 (SPEC Q78, `RECONNECT_JITTER_MS`) — PartySocket은 첫 재시도를 지연 없이, 무작위성 없이 하기 때문이다.

DO는 D1을 조회하지 않고 티켓만 검증한다 (게임 서버 경로에서 DB 의존 제거).

없는 방 코드로 `/ws/:code`에 오면 Worker가 404 대신 업그레이드를 받고, 첫 메시지에 있는 방과 같은 규칙으로 거부한다 (`room/handshake.ts`). 404를 주면 조회 제한(SPEC Q34) 없이 코드가 있는지 알아낼 수 있기 때문이다.

**hello 마감** (SPEC Q77): 접속 뒤 10초(`HELLO_TIMEOUT_MS`) 안에 첫 메시지가 없으면 `badTicket`으로 닫는다. GameRoom은 연결 attachment에 접속 시각(`at`)을 두고 `helloCheck` 예약 하나로 점검한다 — 예약이 이미 있으면 새 연결이 바꿔 쓰지 않아(먼저 온 연결의 마감이 밀리지 않게), 점검 때 남은 연결 중 가장 이른 마감에 다시 건다. 첫 메시지를 받으면(결과와 상관없이) 마감 대상에서 빠지고, 더 기다리는 연결이 없으면 예약을 지운다. 없는 방 코드의 Worker 연결은 `setTimeout`으로 같이 닫는다.

### 9.4 출시 단계

1단계 웹 출시는 **비회원만** 지원한다 (게스트 토큰. D1은 게스트 판 기록만, §10). 회원 기능은 웹 출시 이후 추가한다 (SPEC M8). 플레이어 타입이 처음부터 `guest | member` 두 종류라, 회원 추가 시 바뀌는 것은 로그인·티켓 발급·D1 저장뿐이다.

### 9.5 회원 혜택 (확정)

| 혜택 | 내용 | 저장 |
|---|---|---|
| 전적·최고 기록 | 지난 경기 결과, 게임별 최고 기록, 함께 한 사람과의 상대 전적 | `match*`, `game_best` |
| 꾸미기 | 고정 닉네임·아바타·스티커. 방 안 캐릭터에 반영 (보상형 광고 보상과 연결 가능) | `user_cosmetic` |
| 고정 방 링크 | 회원 소유의 영구 방 주소 + 즐겨 쓰는 방 설정 | `team_room` |
| 랭킹 | 게임별 전체·국가 상위 기록. 대상 게임은 미정(SPEC Q9, 기본안: 문제열형만 일일 시드로 비교) | `leaderboard_entry` |

랭킹 기록은 서버가 채점한 결과만 인정하고, 서버 시각 기준으로 사람이 낼 수 없는 기록은 제외한다.

### 9.6 정책 준수

- iOS에서 서드파티 소셜 로그인을 제공하면 **Sign in with Apple**도 제공
- **앱 안에서 계정 삭제** 기능 필수 (App Store 정책)
- **만 14세 이상만 가입** (가입 시 연령 확인). 법정대리인 동의 절차는 두지 않는다. 비회원 플레이는 연령 제한 없음

---

## 10. 데이터 모델 (D1)

**판 기록**(SPEC M7-21, 2026-12-03)부터 D1을 쓴다. 스키마는 Drizzle(`apps/server/db/schema.ts`), 마이그레이션 SQL은 `drizzle-kit generate`가 만든 `apps/server/drizzle/*.sql`이고 `wrangler d1 migrations apply`로 적용한다 (INFRA §4).

```mermaid
erDiagram
  matches ||--o{ match_players : includes
  matches ||--o{ match_rounds : has
  matches ||--o{ match_excluded : excludes

  matches { text id PK "판 ID (M7-20)"
            text room_id "DO 고유 ID"
            text room_code
            int started_at
            int ended_at "최종 결과·abandoned 시각, 진행 중이면 null"
            text status "playing·finished·abandoned"
            text host_ref
            int player_count
            int round_count
            text difficulty }
  match_players { text match_id FK
                  text player_ref "게스트 ID (M8부터 회원 ID도)"
                  text player_kind "guest"
                  text nickname
                  text device "pc·mobile·tablet·unknown"
                  text in_app
                  text country "request.cf.country, 모르면 XX"
                  int is_host
                  int left_at
                  text end_reason "finished·grace (kick·leave는 판 도중 없음)"
                  int final_rank
                  int score }
  match_rounds { text match_id FK
                 int round_no
                 text game_id
                 int game_version
                 text source "pick·random"
                 text difficulty
                 int player_count }
  match_excluded { text match_id FK
                   text game_id }
```

- **시작된 경기만** 남긴다. 경기 시작(`control`)에 `matches`·참가자마다 `match_players`·`match_excluded`(무작위 라운드가 있을 때만), 카운트다운에 `match_rounds`, 라운드 결과에 그 라운드 인원, 판 도중 자리가 빠지면(`removeSeat`, countdown·playing·roundResult) 그 사람의 `left_at`·`end_reason`, 최종 결과(`enterFinal`)에 판 종료와 남은 사람의 순위·총점, 경기 중 모두 나가면 `abandoned`(`ended_at`은 마지막 사람이 빠진 시각)
- 경기 중에는 강퇴·나가기를 받지 않으므로(§6.5, `lobby.handle`) 판 도중 이탈은 모두 재접속 유예 만료다. 그래서 `end_reason`은 `finished`·`grace`만 나오고, `left_at`은 실제로 끊긴 시각보다 **유예(30초)만큼 늦다**. 마지막 라운드 결과 화면에서 끊긴 사람은 유예가 끝나기 전에 최종 결과에 들어가 `finished`와 순위로 남는다 (2026-12-03 사용자 결정: 끊긴 시각은 따로 기록하지 않는다). 컬럼의 `kick`·`leave`는 이유 값을 이용 통계(`LeaveReason`)와 같이 쓰려고 둔 것이다
- 쓰기는 재시도하지 않는다. 배포로 DO가 재시작하는 순간 보내던 쓰기, D1 오류로 잃은 `finish`·`abandon`은 그 판을 `playing`으로 남긴다. 고쳐 쓰지 않고 **조회할 때 "시작 1시간이 지난 `playing` = 끝나지 않은 판"으로 해석**한다 (최대 5라운드라 한 판은 15분 안쪽, 2026-12-03 사용자 결정, INFRA §7)
- 방 모듈은 `RoomContext.matchLog`(`apps/server/matchLog.ts`)로만 부르고 D1을 import하지 않는다. GameRoom이 쓰기를 **한 줄로 세워 순서대로** 보내고(호출 하나 = `db.batch` 하나), 기다리지 않으며, 실패하면 로그만 남기고 경기는 진행한다 (SPEC Q102 ③)
- 기기는 웹소켓 접속 요청의 User-Agent로, 나라는 같은 요청의 `request.cf.country`(Cloudflare가 IP에서 뽑은 두 글자, 모르면 `XX`, SPEC M7-22)로 판단해(`device.ts`) 방 상태 `clients`에 두고 (같은 요청의 엣지 `request.cf.colo`도 이용 통계용으로 함께 둔다. D1에는 남기지 않는다, SPEC M7-25) `RoomPlayer`에는 넣지 않는다 (다른 참가자에게 보내지 않는다). IP는 저장하지 않는다
- 판 ID가 빈 값(M7-20 배포 전에 시작한 경기)이면 쓰지 않는다
- 보관 90일. 하루 한 번 크론(`index.ts` `scheduled`)이 `started_at` 기준으로 지난 판과 하위 행을 지운다 (개인정보처리방침 2절)
- 방 진행 중 상태는 D1이 아니라 **DO 메모리 + DO Storage**
- 회원(M8)에서 더할 표: Better Auth의 `user`·`account`·`session`, 게임별 최고 기록, 꾸미기, 고정 방, 랭킹. `player_kind`에 `member`를 더하고, 게스트 → 회원 전환 때 `player_ref`를 이관한다 (M8-6)

### 10.1 오늘의 도전 (SPEC M10-9, Q86)

매일 게임 하나(블록 굴리기 → 도형 맞추기 → 한붓그리기 순환, `DAILY_GAMES` = 매니페스트 `modes`에 `"daily"`가 있는 게임을 `games` 등록 순서대로, SPEC M10-49)를 매우 어려움·10분·모두 같은 시드로 혼자 풀고 빠른 순으로 겨룬다. 매우 어려움(`very-hard`)은 방에서는 고를 수 없는 오늘의 도전 전용 난이도다 (SPEC Q130·M10-47, 처음에는 어려움). 방·DO를 쓰지 않고 Worker HTTP API(`apps/server/daily.ts`)와 D1만 쓴다. 규칙 값은 `packages/games/daily.ts` 하나에 있다 (서버·웹이 같이 쓴다).

| 표 | 내용 |
|---|---|
| `daily_challenges` | 날짜(PK, 한국 날짜) → 게임·시드. 그날 첫 요청 때 서버가 넣는다: 게임은 가장 최근 날짜 행 게임의 다음(`nextDailyGame`, 목록에서 뺀 게임이거나 행이 없으면 날짜로), 시드는 날짜 해시(`dailySeed`). 미리 넣어 둔 행이 있으면 그 값. 개인정보가 없어 지우지 않는다 |
| `daily_records` | (날짜, 게스트 ID) PK. 그날 **첫 시작** 때 닉네임·시작 시각으로 만들고, 완주하면 `time_ms`·`finished_at`을 한 번만 채운다. 순위 조회는 인덱스 `(date, time_ms, finished_at)`. 90일 뒤 크론이 지운다 |

```
GET  /api/daily          → 오늘 도전 + 1~3위 (Cache API 60초, 키에 날짜)
POST /api/daily/start    → 첫 시작: daily_records INSERT, runToken(HMAC: 게스트·날짜·게임·시드·시작 시각) = 기록 판
                           이미 있음: 연습 판 (토큰 없음, 내 기록만). 연습은 브라우저에서만 돈다
POST /api/daily/finish   → runToken 검증 → 시작 + 10분 + 여유 5초 안인지 → 수 목록을 replayDaily로 다시 둬서 완주 확인
                           → time_ms = 받은 시각 − 시작 시각 (아직 비어 있을 때만) → 내 순위. 3위 안이면 그 데이터센터 캐시 삭제
```

- 브라우저는 혼자 플레이 루프(`lib/localBoardLoop`, `durationSec`·`endOnDone`)로 서버가 준 게임·시드 판을 풀고, 완주하면 받은 수 목록(`moves()`)을 보낸다. 브라우저가 잰 시간은 화면 표시·연습에만 쓴다
- 기록은 서버 시각이라 시작·완주 요청의 네트워크 왕복이 섞인다 (모두 같은 조건). 시드·규칙이 공개돼 있어 봇이 빨리 풀 수 있지만 **최소 시간으로 빼지 않는다** (사용자 결정, ADR-51)
- 게스트 토큰을 지우면 다른 사람으로 다시 기록할 수 있다. 회원(M8) 전까지 받아들인다
- 대상 게임은 판형·1명·매우 어려움 난이도·시간 채점이어야 한다 (`daily.test.ts`). 난이도는 D1에 저장하지 않고 `DAILY_DIFFICULTY` 상수를 쓰므로, 바꿔서 배포하면 그날 이미 시작한 기록 판의 완주 검증이 어긋난다. 바꿀 때는 그날 기록이 없을 때(자정 직후) 배포하거나 표에 난이도를 더한다. 게임을 더하면 매니페스트 `modes`에 `"daily"`를 넣고(오늘의 도전 전용이면 `["daily"]`, §5.1) `dailyAnswer`(테스트용 정답)에 같이 넣는다. 빠지면 타입 오류가 난다. 순서는 `games` 등록 순서이고 D1의 지난 게임에서 이어지므로, 새 게임은 등록 끝에 둔다
- 그날의 도전으로 정해진 게임을 **그날** 목록에서 빼면(`"daily"`를 지우거나 `modes: []`) `challengeOf`가 날짜로 다른 게임을 고르고, 이미 시작한 판의 `runToken`도 `isDailyGame`에서 거부된다. 하루에 두 게임 기록이 한 순위표에 섞이므로, 다른 날 차례일 때 배포한다

---

## 11. 프론트엔드 (apps/web)

### 11.1 폴더 구조

```
apps/web/
├ app/                             루트 레이아웃이 둘이다 (§11.4)
│  ├ [lang]/layout.tsx            <html lang>, NextIntlClientProvider, generateStaticParams(ko·en)
│  ├ [lang]/page.tsx              홈 (M10-10): 한 줄 소개 → 방 만들기·코드 입력 → 옆으로 흐르는 게임 그림(M10-40) → 소개 글 → 하는 법 3단계 → 이럴 때 좋아요(용도 페이지 링크, M10-18) → 게임 카드(소개 페이지 링크). 글은 서버(빌드)에서 그린다
│  ├ [lang]/games/page.tsx        게임 목록 (SEO, M6-4). 목록 아래에 이럴 때 좋아요(용도 페이지 링크)
│  ├ [lang]/games/[id]/page.tsx   게임 소개 (SEO, 정적 생성, M6-4). 정보 표 아래에 홈과 같은 방 만들기(CreateRoom, M10-11) → 조작·규칙 → 잘하는 법·이럴 때 좋아요(상황별 추천 링크) → 비슷한 게임(같은 `kind` 3개) (M10-52)
│  ├ [lang]/for/[slug]/page.tsx   용도별 소개 (M10-18·Q89, M10-45·M10-46): who-pays·party·classroom·video-call·coworkers. 머리말 → 방 만들기 → 좋은 점 → 추천 게임(소개 페이지 링크) → 진행 방법 → 알아 둘 점.
│  │                              문구는 메시지 `useCases.<slug>`, 주소·추천 게임 순서는 lib/useCases.ts. 링크는 components/UseCaseLinks.tsx(홈·게임 목록)
│  ├ [lang]/about/page.tsx        서비스 소개 (M10-53·Q147): 만든 이유 → 이렇게 써요 → 게임 수와 방식별 게임 링크(공개 게임에서 센다) → 개인정보와 광고 → 운영과 문의. 문구는 메시지 `aboutPage`
│  ├ [lang]/privacy, [lang]/terms 개인정보처리방침·이용약관 (M6-5). 본문은 components/PolicyArticle.tsx
│  ├ (shell)/layout.tsx           주소에 lang이 없는 화면들의 <html>. 언어는 브라우저에서 고른다
│  ├ (shell)/page.tsx             "/" → /ko · /en 으로 보냄 (RootRedirect)
│  ├ (shell)/room/page.tsx        방 (로비·게임·결과, 클라이언트 전용, noindex)
│  ├ (shell)/dev/*/page.dev.tsx   개발용 데모 (noindex). HOCADE_DEV_PAGES=false 빌드(production)에서 빠짐
│  ├ sitemap.ts, robots.ts        out/sitemap.xml·robots.txt (정적 생성, M6-6). 목록은 lib/seo.ts의 indexedPaths
│  └ not-found.tsx                없는 주소 (out/404.html). 루트 레이아웃 밖이라 바탕을 직접 건다
├ i18n/
│  ├ routing.ts                   locales ko·en, localePrefix always (미들웨어 없음)
│  ├ request.ts                   서버 컴포넌트용 문구 설정
│  └ messages/{ko,en}.json        화면 문구 (게임 문구는 각 게임 i18n.ts)
├ components/
│  ├ Home.tsx                     홈의 브라우저 조각: CreateRoom(Turnstile 토큰 → POST /api/rooms → /CODE로 이동, 게임 소개 페이지도 쓴다), JoinByCode(코드 입력)
│  ├ GameStrip.tsx                홈 첫 화면에서 옆으로 흐르는 게임 그림 (M10-40, 장식이라 누를 수 없음). 그림은 소개 그림을 줄인 `public/games/**/small/*.webp`(`gameThumbSrc`, `pnpm --filter @hocade/web screenshots`가 만든다)
│  ├ Turnstile.tsx                Turnstile 위젯 (interaction-only, 쓴 토큰은 reset, 스크립트는 preconnect·preload로 일찍 받음).
│  │                              방 만들기 버튼은 처음부터 누를 수 있고, 토큰 전에 누르면 "확인 중…" 뒤 이어서 만든다 (Home.tsx)
│  ├ room/                        RoomShell(방 확인 → 닉네임 → 연결), NicknameForm, RoomSession(연결·끊김 안내, 페이즈로 로비↔경기 분기),
│  │                              Lobby(+시작 버튼. 공유 영역: 공유 창을 열 수 있으면 "친구 초대"(`navigator.share`, 문구 다음 줄에 방 주소를 한 글로, M10-29), 링크 복사, QR은 모바일 폭에서 접어 둔다, M10-13), GamePicker(라운드별 게임 목록: 선 그림 아이콘 `public/games/icons/<id>.svg` + 이름 + `gameAbout.<id>.summary`, 방장은 줄을 눌러 <dialog> 시트에서 고른다), MatchScreen(페이즈 분배·카운트다운, 실시간 게임은 카운트다운부터 GameStage 위에 겹침. 카운트다운 시작에 `prefetchStage`로 씬 청크·Phaser를 미리 받는다 — 문제 풀이형은 GameStage가 playing에서야 마운트되므로, M10-3). 카운트다운 숫자·시작·라운드 끝·최종 1위 소리도 여기서 낸다(M10-5), GameStage(남은 시간 바 + 캔버스 + answer 전송),
│  │                              Results(Scoreboard·RoundResult·FinalResult), ShareButtons(이미지 저장·결과 복사), Reactions(로비·라운드 결과·최종 결과에서만. 받은 반응은 보낸 사람 자리 줄의 닉네임 오른쪽에 2.5초(시상대는 캐릭터 오른쪽 위), 줄이 없는 공개 구간·1인 결과만 화면 위쪽. 보내기 버튼 8개)
│  ├ Footer.tsx                   공개 페이지(홈·게임 소개·정책)의 푸터: 홈·게임 목록 링크(지금 보는 페이지 것은 뺀다)·서비스 소개·정책 링크·문의 이메일·언어 전환
│  ├ ClientIntlProvider.tsx       언어 없는 화면의 문구 (§11.4). 설정 창이 그 자리에서 언어를 바꾸는 `LocaleSetterContext`
│  ├ SettingsMenu.tsx             설정 창 ⚙️ (M10-25): 언어, 효과음·배경음악 음소거 + 음량. 홈·로비·경기 화면 위쪽 (§5 소리)
│  ├ LocaleGateScript.tsx         언어 없는 화면에서 첫 그림 전에 도는 인라인 스크립트. 고를 언어가 ko가 아니면 그 언어로 그릴 때까지 화면을 가린다 (§11.4, M10-15)
│  ├ PolicyArticle.tsx            정책 페이지 본문: 메시지 `<page>Page`의 절 목록을 그리고 본문 속 주소·`{email}`을 링크로 (이메일·시행일은 lib/policy.ts)
│  ├ GameCanvas.tsx               Phaser 인스턴스 생성·파괴 (Phaser 자체 오디오는 끈다 — 효과음은 lib/sound.ts)
│  ├ TouchControls.tsx            가상 조이스틱·버튼 (매니페스트 input.actions대로 배치, 주 입력이 터치인 기기에서만 보임 — M10-28)
│  ├ AdSlot.tsx                   배너 (SPEC M6-8, Q63): 방 셸에 고정 1개 — 로비·결과가 같이 쓰고 페이즈가 바뀌어도 다시 마운트하지 않는다. PC 플레이 중 좌우 세로, 모바일 플레이 중 없음
│  └ ui/                          Button(부푼 3D 공용 버튼, SPEC Q50) 등 공용
└ lib/
   ├ sound.ts                     효과음 (M10-5, Q84): 소리 7개를 Web Audio 사인·삼각파로 합성(파일 없음), 배경 소리 `playBed`(10초세기 두근두근, M10-21), 설정 음량 적용, 사용자 동작 때 깨우기(모바일). 청취 페이지 `/dev/sound`
   ├ music.ts                     배경음악 (M10-24, Q93): 곡 "통통 대기실"(음표 문자열)과 되풀이 시퀀서, 트는 곳 판단 `useBackgroundMusic`. Web Audio 합성(파일 없음, AudioContext는 sound.ts와 공유). 청취 페이지 `/dev/music`
   ├ volume.ts                    효과음·배경음악의 음소거·음량 저장과 변경 알림 (M10-25). 설정 창이 바꾸고 sound.ts·music.ts가 읽는다
   ├ ws.ts                        PartySocket 래퍼: 붙을 때마다 새 티켓 → hello, 자동 재접속(1초부터 1.5배, 최대 10초, 재접속마다 0~3초 무작위 대기), 티켓의 roomId로 /ws?room= 연결, 시간 동기화, kicked·replaced·roomFull·방 없음이면 멈춤
   ├ netcode/                     한 무대형 전용: 나·입력 없는 사물 예측(가장 최근 스냅샷 + rules.step), 상대 과거 상태(받은 스냅샷을 2틱 늦게), 입력 전송({seq, i}).
   │                              snap은 React state(room-store)를 거치지 않고 RoomSession → GameStage → 여기로 바로 온다
   ├ input/                       키보드·터치 → 표준 액션
   ├ events.ts                    React ↔ Phaser 이벤트 버스
   ├ localLoop.ts                 혼자 플레이(한 무대형): 브라우저 안에서 서버 역할 (net 모양이 서버 연결과 같음)
   ├ localParallelLoop.ts         혼자 플레이(문제열형): 같은 시드로 문제를 만들고 서버와 같은 규칙으로 채점 (dev 데모용)
   ├ localBoardLoop.ts            혼자 플레이(판형): 같은 판·같은 move·result (dev 데모용)
   ├ resultText.ts                결과 값 글: metric별 단위, 기록(record)이 있으면 "9.77초 · 오차 0.23초". 탈락은 게임 문구 eliminatedLabel·noPlayLabel이 있으면 "탈락" 대신 ("7 · 겹침", "고르지 않음")
   ├ shareCard.ts                 결과 공유 (M3-7): 순위 → Canvas 2D 카드 PNG와 붙여넣기용 글. 계산은 순수 함수
   ├ useRemaining.ts              서버 endsAt까지 남은 ms (시간 동기화 오프셋 반영). 카운트다운·타이머 바가 쓴다
   ├ room-store.ts                방 상태 (Zustand). welcome은 전체, state는 patch로 덮어쓴다. round·result와 라운드별 기록(history)도 여기 둔다. 방장이 보낸 설정은 같은 patch나 거부가 올 때까지 따로 들고 있다 (연달아 바꿀 때 앞 변경이 되돌아가지 않게)
   ├ lobby.ts                     로비 설정 선택지 계산 (정원·라운드·게임·난이도)
   ├ gameInfo.ts                  게임 소개 페이지에 싣는 게임(방 경기 게임만)과 매니페스트 요약 (M6-4)
   ├ seo.ts                       색인 페이지 메타데이터(pageMetadata: canonical·hreflang·OG·Twitter), sitemap 항목, 아이콘, 검색 등록 소유확인 태그, 방 초대·`/` 미리보기 문구 (M6-6·M10-1·M10-2·M6-18)
   ├ policy.ts                    정책 페이지 이메일·시행일, 본문 링크 조각 (M6-5)
   ├ reactions.ts                 이모지 반응 그림 경로(public/reactions), 표시 시간·최대 개수
   └ i18n/
```

- 방 입장 흐름: 방 확인(`GET /api/rooms/:code`) → 닉네임(저장된 값 또는 무작위가 채워짐, 매번 보여 줌, SPEC Q42) → `lib/ws` 연결 → welcome을 받으면 로비. 홈에서 방으로는 전체 이동(`location.assign`)한다 (정적 페이지에 없는 주소라 Worker가 셸을 준다)
- 짧은 방 주소 `/K7QM`은 Worker가 `room.html` 셸로 응답한다. 정적 자산 설정이 `not_found_handling: "none"`이라 정적 파일에 없는 주소만 Worker로 오고, 방 코드가 아니면 Worker가 `404.html`을 돌려준다

### 11.2 React ↔ Phaser 경계

| 담당 | React | Phaser |
|---|---|---|
| 화면 | 로비, 설정, 결과, 메뉴, 광고 | 플레이 중 게임 화면만 |
| 상태 | 방 상태(Zustand): 페이즈, 참가자, 점수 | 프레임마다 바뀌는 좌표·애니메이션 |
| 연결 | `GameCanvas`가 Phaser 인스턴스 생성·파괴 | `GameSceneContext.events`로 점수 변화 등 통지 |

**캔버스 크기** (`GameStage.tsx`): 세로 720×1280(9:16)이 기본이고 Scale.FIT이 기기에 맞춘다. 한 무대형은 가로 창에서 1280×720 (SPEC Q57). 매니페스트 `stageAspect: "3:4"`인 게임(땅따먹기·파이프 연결·도형 맞추기·한붓그리기)은 720×960으로 그리고, 틀은 남는 공간의 너비·높이 중 작은 쪽에 맞춰 3:4를 지킨다(컨테이너 단위 `cqw`·`cqh`). 주소창이 있는 폰처럼 세로가 짧은 화면에서 9:16은 높이에 맞춰 양옆이 비지만 3:4는 너비를 다 써 판이 커진다 (ADR-49). 데모 페이지는 `portraitSize(manifest)`로 같은 크기를 쓴다

규칙: **프레임마다 바뀌는 값은 React state에 넣지 않는다.** 자주 오는 서버 메시지(실시간형 `snap`, 판형 공유 판 `board`)는 Zustand store를 거치지 않고 `RoomSession`이 `StageSink`(`lib/netcode/stageSink.ts`)로 받아 `GameStage`가 꽂은 함수로 바로 넘긴다. `board`는 마지막 것을 들고 있다가 꽂는 순간 넘긴다 (경기 중 재접속하면 `GameStage`가 마운트되기 전에 온다)

모바일 프레임이 낮다는 보고를 받으면 코드보다 먼저 볼 것이 둘 있다 (M5-20).

- **iOS 저전력 모드**: WebKit이 `requestAnimationFrame`을 30fps 아래(최저 21fps)로 제한한다. Phaser·React가 없는 빈 HTML에서도 같은 값이 나오므로 렌더 비용과 구분된다. 게임 로직은 시간 기반이라 속도·판정은 그대로고, **그리기가 시계 기준이면** 덜 부드러울 뿐 멈췄다 튀지 않는다
- **게임 진행 타이머와 화면 프레임이 따로 돌면** 프레임이 높아도 끊겨 보인다: 50ms 타이머가 모바일에서 30~95ms로 흔들리면 "받은 시각부터 보간"하는 그림이 멈췄다 튄다 (M5-52 측정: 이동 프레임의 30~47%). lane은 걸음을 프레임에서 진행하고 시계 기준으로 보간한다 (§7.1, ADR-35)
- **웹의 상한은 60fps**: WebKit은 ProMotion 기기에도 웹 콘텐츠에 120Hz를 주지 않는다. Capacitor 앱(M9)도 WKWebView라 같다
- **실기기 진단** (M5-52·M5-53): 맥에서 `node scripts/diag-collector.mjs`를 켜고, 같은 Wi-Fi의 폰으로 로컬 서버(`wrangler dev --ip 0.0.0.0`)의 페이지를 `?diag=1`로 열면 진단 기록이 맥의 `.diag/diag.log`에 1초마다 쌓인다 (`lib/devDiagSink.ts`, 같은 호스트의 8790 포트 — 화면 캡처 불필요). 진단은 데모 페이지 `/dev/patience-stairs`·`/dev/touch`의 터치·포인터 이벤트 기록(`DevTouchLog`)뿐이다. 방 화면의 lane 프레임·스냅샷 진단(`DevLaneDiag`)은 운영 빌드에도 들어가 있어 지웠다 (M5-55). 로컬 http 주소에서만 재현되고 staging(https)에서는 안 나는 현상이 있었으니(M5-53의 A 씹힘) 결론은 staging에서 한 번 더 본다

### 11.3 입력

`lib/input`이 키보드·터치(가상 조이스틱·버튼)를 `{ move: {x, y}, action1, action1At, action2, number, keys, dirs, run }`로 통일한다. 게임은 매니페스트의 `input.actions`에 필요한 액션만 선언하고, 터치 UI는 그 선언에 맞춰 자동 배치된다.

- `pointer`는 캔버스 안을 누르는(클릭·탭) 게임이 선언한다. 표준 입력 값은 없고 씬이 Phaser 포인터 이벤트로 받는다 (만국기·카드 짝맞추기)
- `move`·`action1`·`action2`는 **상태**(지금 눌려 있는가)다. 읽기 사이에 눌렀다 뗀 버튼도 한 번은 눌린 것으로 읽힌다 — 키보드는 `tapped`, 터치 버튼은 `TouchState.tapped`가 붙잡아 두고 `read()`가 비운다. 프레임이 바쁠 때(조이스틱을 움직이는 중, 저전력 모드) 누름·뗌이 다음 프레임 전에 둘 다 처리되기 때문이다 
- **터치 A·B 버튼은 포인터 이벤트가 아니라 터치 이벤트(`touchstart`·`touchend`·`touchcancel`)로 받는다** (`TouchControls`). iOS(WebKit)는 한 손가락으로 조이스틱을 움직이는 중에 닿은 두 번째 손가락의 `pointerdown`을 보내지 않을 때가 있다 — 실기기 진단에서 `touchstart`와 `pointerup`만 오고 `pointerdown`이 빠져 점프가 씹혔다 (M5-53, `/dev/patience-stairs?diag=1`의 이벤트 기록). 버튼은 손가락 번호를 기억해 그 버튼을 누른 손가락이 모두 떨어질 때 뗀다. 포인터 이벤트는 마우스·펜만 받는다. 눌림 표시도 `:active`가 아니라 `data-pressed`로 직접 켠다 (iOS는 두 번째 손가락에 `:active`를 걸지 않는다). 조이스틱은 아직 포인터 이벤트다
- `action1At`은 **에지**: 지난 읽기 이후 `action1`을 처음 누른 순간의 DOM 이벤트 시각(`performance.now()` 기준, 키 반복 제외)이다. 키보드·터치 A 버튼 둘 다 내고, 둘 다 있으면 이른 쪽이다. 화면 갱신 주기와 상관없는 시각이 필요한 게임(10초세기)이 쓴다
- `number` 액션은 둘을 함께 낸다: `number`(지금 눌려 있는 숫자 키 중 마지막 것, 상태)와 `keys`(**에지**: 지난 읽기 이후 누른 숫자·제출·지우기를 **누른 순서 그대로** 담은 목록). 눌린 키를 Set이 아니라 순서를 지키는 큐로 모으므로 `77`처럼 같은 숫자를 연달아 눌러도 유실되지 않는다
- `keys`가 종류별 플래그가 아니라 **목록**인 이유: 한 번 읽는 사이에 `7 제출 8 제출`이 들어올 수 있다. 플래그로 두면 `78`에 제출 한 번으로 뭉개진다 (프레임이 길어지는 느린 기기에서 실제로 일어난다)
- `direction` 액션은 `dirs`(**에지**: 지난 읽기 이후 누른 방향을 누른 순서 그대로)만 낸다. `move`와 달리 누르고 있어도 한 번만 들어오므로, 문제 풀이형 공통 규칙("키는 누르는 순간 한 번만")을 쓰는 게임이 이쪽을 선언한다 (편 가르기·가위바위보·정사각형 채우기)
- 터치 조작부(`TouchControls`)는 **주 입력이 터치인 기기(`(pointer: coarse)`)에서만 보인다** (SPEC M10-28). 게임 안내의 키보드·터치 문구(`hud.touch`)와 같은 기준이고, CSS로 가려 정적 HTML 첫 화면부터 맞는다. 숨겨도 요소는 남는다. 데스크톱(마우스·트랙패드)은 키보드로 한다
- 터치 조작부와 경기 화면 여백은 **iPhone 홈 인디케이터·가로 노치를 피한다**: 두 루트 레이아웃이 `viewport-fit=cover`를 두고, `TouchControls`·`MatchScreen`·로비 아래 버튼은 `max(기본 여백, env(safe-area-inset-*))`로 잡는다 (SPEC M5-23). `viewport-fit=cover`가 없으면 `env()` 값이 0이다
- 터치 A·B 버튼의 화면 글자는 늘 "A"·"B"이고(게임 안내가 "A 버튼"으로 부른다), 스크린리더가 읽는 이름(`aria-label`)은 게임 `i18n.ts`의 **`touch.action1`·`touch.action2`**다 (예: 인내의 계단 "점프"). 터치 버튼을 그리는 게임은 이 키가 있어야 한다 (`packages/games/i18n.test.ts`). 키가 없으면 "A 버튼"
- `number`·`direction` 액션에는 터치 UI를 자동 배치하지 않는다. **숫자패드·방향 버튼은 게임 씬이 직접 그린다** (예: 구구단, 편 가르기)
- 매니페스트 `input.touchButtons: false`면 `action1`·`action2`를 선언해도 터치 A·B 버튼을 그리지 않는다 (`touchLayout(actions, buttons)`). 키보드로는 Space를 쓰고 터치는 씬이 캔버스 안에 자기 버튼을 그리는 게임용이다 (눈치 숫자의 가리기: Space·J 또는 씬의 가리기 버튼, SPEC M5-63)
- 매니페스트 `input.touchButton: "center"`면 버튼을 화면 아래 **가운데**에 지름 144px(`h-36`)로 그린다 (조이스틱이 없는 연타 게임: 달리기, SPEC M5-109. 2026-12-14 사용자 결정). 다른 게임은 지름 80px 버튼을 오른쪽 아래에 그대로 둔다. 씬은 조작부가 덮는 높이(달리기 `TOUCH_SAFE_PX` 176 = 여백 24 + 144 + 여유 8)만큼 무대를 올린다
- 씬이 그린 버튼은 Phaser 포인터로 터치를 받는다. Phaser 기본 터치 포인터는 1개라 한 손가락이 닿아 있는 동안 다른 터치를 버리므로, `GameCanvas`가 `input.activePointers: 3`으로 늘린다 (양손 번갈아 누르기, M5-19)
- Phaser 4는 캔버스에 `touch-action`을 걸지 않는다 (`TouchAction` 모듈이 있지만 호출되는 곳이 없다). 그대로 두면 캔버스 위에서 브라우저 스크롤·줌 제스처가 살아 있으므로, `GameCanvas`가 캔버스를 감싼 요소에 `touch-none`을 건다. `touch-action`은 터치 지점의 조상까지 함께 보기 때문에 캔버스에 적용된다 — 캔버스가 언제 만들어지는지 신경 쓰지 않아도 된다 (M5-20)
- `run`(달리기)은 **버튼이 아니다.** 터치 버튼이 생기지 않고, 켜는 방법이 플랫폼마다 다르되 결과(`run: true/false`)만 서버로 보낸다. 서버는 틱마다 최신 입력만 보므로 브라우저에서 판단한다
  - **키보드**는 이동 2연타 (`lib/input/run.ts`)
  - **터치**는 조이스틱을 걷기 범위(`RADIUS`)보다 멀리 밀기 (`lib/input/touch.ts`의 `RUN_AT`·`RUN_OFF`). 켜짐·꺼짐 경계를 벌려 손가락이 떨릴 때 깜빡이지 않게 한다. 조이스틱은 원래 아날로그라(미는 만큼 속도가 비례) 밀기 세기라는 축이 이미 있었고, 터치 2연타는 엄지를 데드존까지 되돌려야 해서 모바일에서 쓰기 어려웠다 (M4-17)
  - 둘 중 하나라도 켜지면 달린다 (`lib/input/game.ts`)
- 달리면 무엇이 달라지는지(속도, 공격 변화)는 각 게임 `rules.ts`가 정한다. 공통으로 두는 것은 입력까지다
- 달리던 중 이동이 아주 잠깐(`RUN_GRACE_MS`) 끊겼다 이어지면 방향과 상관없이 계속 달린다 (키를 바꿔 누르는 사이). 2연타 판정에만 해당한다
- **화면에 그리는 입력 UI(터치 버튼·조이스틱·씬이 그린 버튼)는 무대 배경에 묻히지 않아야 한다.** 반투명 흰색을 쓰지 않고 색은 `@hocade/shared`의 `SCENE_UI`(씬)·`--color-key`(터치 오버레이)에서 고른다. 밝은 무대에서는 어두운 불투명 면이, 어두운 무대에서는 밝은 테두리가 대비를 만든다. 색 대비는 `packages/shared/palette.test.ts`가 검사한다 (10초세기 밝은 무대에서 멈춤 버튼이 묻혔던 문제, M5-22)
- 키보드에서 반대 방향 키를 함께 누르면 **나중에 누른 쪽**으로 간다 (0으로 멈추지 않음). 좌우·상하 모두
- 버튼 쿨타임 표시: 씬이 `GameSceneContext.hud.setCooldown(action, 남은 비율)`로 알리면 터치 버튼이 남은 만큼 어둡게 덮인다(프레임마다 DOM 스타일로, React state 아님). `hud.touch`가 false(키보드)면 화면에 버튼이 없으므로 씬이 직접 그린다

### 11.4 다국어 (M6-1)

문구는 `i18n/messages/{ko,en}.json`에 있고 화면은 next-intl의 `useTranslations`로 읽는다. 게임 이름·설명·씬 문구는 각 게임 `i18n.ts`가 갖고 `lib/lobby.ts`의 `gameName`·`gameT`·`gameIntro`가 언어를 받아 고른다.

정적 내보내기(`output: "export"`)라 **미들웨어가 돌지 않는다.** 그래서 next-intl 제약을 그대로 받는다: lang 접두사 필수(`localePrefix: "always"`), Next 쪽 서버 언어 협상 없음(`/`만 Worker가 고른다, 아래), `pathnames` 사용 불가, 정적 렌더링 필수.

언어를 고르는 규칙은 `@hocade/shared`의 `locale.ts` 하나다: **고른 언어 → 브라우저 언어(선호 순서에서 처음 나오는 지원 언어, 없으면 en)**. Worker(`/` 이동)와 브라우저(`lib/i18n/locale.ts`, 첫 그림 전 스크립트)가 같이 쓰고, 언어를 늘리면 `LOCALES`만 고친다. 고른 언어의 원본은 localStorage `hocade.lang`이고, Worker가 볼 수 있게 쿠키 `hocade_lang`(1년, `SameSite=Lax`)에도 적는다 (SPEC M10-16·Q88).

| 화면 | 언어를 정하는 방법 |
|---|---|
| `/ko/*`, `/en/*` | 주소의 `[lang]`. 빌드 때 언어마다 HTML 한 벌씩 만든다 (`generateStaticParams`) |
| `/` | Worker가 **쿠키 `hocade_lang` → `Accept-Language`** 순으로 골라 `/ko`·`/en`에 302 (`apps/server/index.ts` `redirectRoot`, 쿼리 유지, `no-store`·`Vary: Cookie, Accept-Language, User-Agent`). 둘 다 없으면 x-default인 `/en`에 302. 단 링크 미리보기 봇(User-Agent `PREVIEW_BOT`: 카카오톡·페이스북·X·슬랙·디스코드·텔레그램 등)에는 정적 `/`를 주고, 그 빈 페이지가 브라우저에서 보낸다 (`RootRedirect`). 정적 `/`에는 두 언어를 함께 적은 미리보기(OG)가 있다. 검색·광고 크롤러는 보통 `Accept-Language` 없이 오므로 정적 `/`(글이 "hocade 한국어 English"뿐)를 주면 내용 없는 사이트로 본다 (SPEC M10-50) |
| 방 `/K7QM`, 데모 `/dev/*`, 404 | `ClientIntlProvider`가 **고른 언어(localStorage `hocade.lang`) → 브라우저 언어** 순으로 고른다 (위 공용 규칙) (`lib/i18n/locale.ts`). 빌드된 HTML은 기본 언어(ko)로 그려져 있고 붙자마자 바뀐다. 고를 언어가 ko가 아니면 그 사이 한국어가 보이지 않게 가린다 (아래) |

루트 레이아웃이 **둘**인 것도 이 때문이다. `app/[lang]/layout.tsx`가 `<html lang={lang}>`을 렌더해 `/en` 정적 HTML에 `lang="en"`이 박히고, 주소에 lang이 없는 화면은 `app/(shell)/layout.tsx`가 맡는다 (`<html lang="ko">`로 그려 두고 붙은 뒤 `document.documentElement.lang`을 바꾼다).

- **언어 없는 화면의 가리기 (M10-15).** `LocaleGateScript`(셸 레이아웃 `<head>`, 404는 본문 맨 앞)가 첫 그림 전에 `currentLocale()`과 같은 순서로 언어를 고르고, ko가 아니면 `<html>`에 `locale-pending`을 단다. `globals.css`가 그동안 `body`를 `visibility: hidden`으로 두고, `ClientIntlProvider`가 그 언어로 그린 뒤 클래스를 뗀다. 스크립트가 멈춰도 CSS 애니메이션으로 3초 뒤에는 보인다. 스크립트는 번들 전에 돌아야 해서 문자열(`LOCALE_GATE_SCRIPT`)이고, `currentLocale()`과 같은 답을 내는지는 `lib/i18n/locale.test.ts`가 본다. 한국어 사용자는 가리지 않는다
- 홈 푸터의 `LanguageSwitch`와 설정 창(⚙️)이 고른 언어를 저장하므로(`rememberLocale`: localStorage와 쿠키), 방 화면과 `/`도 같은 언어로 열린다. 쿠키를 쓰기 전에 고른 사람은 `GuestInit`이 방문 때 쿠키를 맞춘다(`syncLocaleCookie`). 설정 창은 `/ko`·`/en` 페이지에서는 다른 언어 주소로 옮기고, 방 화면에서는 `LocaleSetterContext`로 새로고침 없이 바꾼다(방 연결 유지, SPEC M10-25 — 처음에는 방 안에 언어 전환을 두지 않았다). 경기 화면 설정 창에는 언어가 없다: 게임 캔버스 글은 씬을 만들 때 그려 바로 바뀌지 않는다
- 무작위 닉네임 언어도 고른 UI 언어를 따른다 (SPEC Q36). `shared`에 ja 목록이 남아 있지만 UI 언어가 ko·en뿐이라 지금은 뽑히지 않는다
- 순수 함수(`resultText.ts`, `shareCard.ts`)는 문구를 갖지 않는다. 화면이 번역한 값을 넘긴다 (`useValueText()`, `leftLabel`, `subtitle`)
- **씬이 그리는 글도 하드코딩하지 않는다.** 게임 `i18n.ts`에 키를 두고 `ctx.t(key, vars?)`로 읽는다 (§5). 언어마다 키가 같은지는 `packages/games/i18n.test.ts`가 지킨다
- 게임 소개 페이지(M6-4)의 **규칙 본문은 게임 폴더가 아니라 `i18n/messages`의 `gameAbout`에 둔다.** 씬이 쓰지 않는 긴 글이라, 게임 `i18n.ts`에 넣으면 로비·경기 화면이 임포트하는 `texts`를 타고 방 화면 번들까지 따라 들어간다. 이름·조작법(`howTo`)은 게임 `i18n.ts`를 그대로 쓴다 (중복 없음). 공개 게임은 `tips`(잘하는 법 3~4줄)·`goodFor`(이럴 때 좋아요 2~3줄)도 있어야 한다 (`lib/i18n/messages.test.ts`, M10-52). 한 줄 소개(`summary`)는 라운드 시작 전 설명도 같이 쓴다 (M6-16) — 방 화면은 `ClientIntlProvider`가 메시지 전체를 이미 싣고 있어 번들이 늘지 않는다
- hreflang·OG 주소는 절대 주소여야 해서 `[lang]/layout.tsx`에 `metadataBase`(`https://hocade.com`, SPEC Q1)를 둔다
- E2E는 `playwright.config.ts`의 `locale: "ko-KR"`로 한국어 화면을 본다. 영어 화면은 `e2e/i18n.spec.ts`가 따로 본다

---

## 12. 공통 관심사

| 항목 | 방식 |
|---|---|
| 원격 설정·기능 플래그 | KV: 방 생성 킬 스위치(SPEC M7-3), 광고 켜고 끄기·빈도(M6-9), 최소 클라이언트 빌드. 게임을 할 수 있는 곳은 KV가 아니라 `manifest.modes` + 배포다 (ADR-44·ADR-52) |
| 다국어 | 웹: next-intl (ko, en — SPEC Q5) / 게임 문구: 각 게임 `i18n.ts` |
| 관측성 | Workers Logs, Sentry(웹·Worker), 게임별 지표(완주율, 평균 점수, 이탈 라운드) |
| 남용 방지 | 방 생성 Turnstile, IP·게스트 단위 요청 제한, 닉네임 필터, 메시지 크기 제한 |
| 테스트 | 게임 계약 테스트(결정성·직렬화), 점수·선택 함수 단위 테스트, 방 모듈 단위 테스트(가짜 RoomContext), GameRoom 시나리오 테스트(vitest-plugin), Playwright 4인 접속 E2E, 봇 부하 테스트 |
| 접근성 | 색만으로 구분하지 않기 (색을 가리는 게임은 예외), 기본 키 두 벌(키 재설정 없음, ADR-43), 효과음·배경음악 끄기(설정 창). 게임별 점검은 docs/GAMES.md "접근성 점검" |

---

## 13. 아키텍처 결정 기록 (ADR 요약)

| ID | 결정 | 대안 | 이유 |
|---|---|---|---|
| ADR-01 | pnpm 모노레포, 앱 2개 + 패키지 2개 | 패키지 세분화 + Turborepo, 폴리레포 | 공유 코드는 필요하지만 패키지 관리 부담은 최소화 |
| ADR-02 | 게임 = 폴더 하나 + 계약 | 방 로직 안 switch 분기 | 게임 추가 시 방 로직 수정 없음 |
| ADR-03 | 방 로직은 `room/` 모듈로 분리(로비·경기·라운드 형태별), DO 클래스는 분배만. 계산은 순수 함수 | 헥사고날, 순수 함수 코어 + Effect, GameRoom 한 파일 | 게임 형태 분기(A형·A형 판형·B형·사람마다 진행)를 한 곳으로 모으고, 새 게임 형태는 runner 파일 추가로 처리. 인터페이스·어댑터 계층 없이 파일 분리만이라 개발량 증가 적음 |
| ADR-04 | 게임 규칙 결정적 순수 함수 | 클래스·가변 상태 | 서버·브라우저 공유, 리플레이, 테스트 |
| ADR-05 | Durable Objects | Colyseus, Socket.IO | 방 모델 일치, 무운영, 글로벌 근접 배치 |
| ADR-06 | Next.js 정적 내보내기 | SSR (OpenNext/vinext) | SSR 불필요, Capacitor 호환 |
| ADR-07 | Phaser 4 | PixiJS 8 | 게임 프레임워크 기능 내장 |
| ADR-08 | 게스트 = 무상태 서명 토큰 | Better Auth anonymous | DB 쓰기·개인정보 최소화 |
| ADR-09 | 회원 = Better Auth + D1 (M8) | Clerk, Auth0, 직접 구현 | 자체 호스팅, D1 연동, 비용 0 |
| ADR-10 | 웹은 일반 Next.js 폴더 구조 | Feature-Sliced Design | 화면 수가 적어 레이어 규칙이 과함 |
| ADR-11 | 조(heat) 나누기 없음. 큰 방은 게임이 12명까지 직접 지원하거나 후보에서 제외 | 인원 초과 시 조 분할 진행 | 조별 동시 진행·순위 환산이 복잡하고, 파티 게임은 한 판에 모두 모이는 게 자연스러움 |
| ADR-12 | 방 예약은 데이터(`kind`, `key`, `data`)로 SQLite에 저장하고 DO alarm 하나를 가장 이른 예약에 맞춘다 | `schedule(at, fn)`로 함수를 메모리에 보관 (setTimeout) | Hibernation·배포로 메모리가 지워져도 재접속 유예 만료·라운드 전환이 사라지지 않는다. 대신 처리 함수는 지금 상태를 확인해 늦거나 중복된 알람을 무시한다 |
| ADR-13 | A형 답안은 메모리에 바로 반영하고 Storage에는 2초마다 묶어 저장 (라운드 끝에는 결과와 함께 저장) | 답안마다 저장, 메모리에만 두고 라운드 끝에 저장 | 저장 1회 = rows written 1행이라 답안마다 저장하면 사용자 수에 비례해 비용이 커진다 (DAU 10만 가정 월 약 $220~490 추가, 2초 묶음은 방당 라운드마다 최대 30회라 월 약 $20). 메모리에만 두면 답이 없는 사이 Hibernation·배포로 답안을 모두 잃는다. 묶음 저장은 배포·장애 순간의 최대 2초분만 잃는다. **가정한 답안 속도·인원은 추정치라 실제 사용량 확인이 필요하다** (SPEC M7-13) |
| ADR-14 | 달리기는 표준 입력 `run`(브라우저에서 판단: 키보드 2연타, 터치는 조이스틱 밀기 세기 — M4-17). 효과는 게임별 규칙 | 게임 씬마다 판단해 `action2`로 전송, 서버에서 2연타 판단 | 여러 게임이 같은 조작감을 쓰고 `action2`(두 번째 버튼)와 의미가 겹치지 않음. 서버 틱(50ms)으로는 2연타를 놓침 |
| ADR-15 | B형 라운드 상태는 DO 메모리에만 두고, 재시작하면 그 라운드를 점수 없이 넘긴다 | 틱마다·2초마다 Storage 저장, 라운드 시작 상태만 저장하고 되돌리기 | 20Hz 저장은 rows written 비용이 크고, 2초 묶음 저장도 B형에는 복구 경로(인코딩 상태 검증·틱 재개)를 새로 만들어야 한다. 배포 순간에는 WebSocket이 모두 끊겨 어차피 라운드가 깨진다. 잃는 것은 "그 라운드 점수" 하나뿐이고, `match.ts`가 이미 같은 처리(순위 빈 라운드)를 한다 |
| ADR-16 | A형의 라운드 단위 배치(편 가르기의 편↔자리: 방향과 그 방향 안의 자리)는 **씬이 라운드 시드로 정한다** | `ParallelRules`에 라운드 초기화 훅(`init`)을 더해 배치를 문제에 실어 보낸다 | 배치는 화면에만 걸린 값이라 서버 채점에 필요 없다. 계약에 훅을 더하면 모든 A형 게임·서버 runner·계약 테스트가 같이 커진다. 씬은 문제 생성용과 **다른 Rng**를 써서 서버와 문제열이 어긋나지 않게 한다 |
| ADR-17 | 캐릭터 도형·포즈는 `@hocade/shared/art` 공용, 아틀라스 파일은 게임마다 생성 | 게임마다 도형 코드를 복사, 아틀라스 한 장을 모든 게임이 공유 | 게임 폴더끼리는 import하지 않는다는 규칙을 지키면서 같은 캐릭터를 여러 게임(여의봉·편 가르기·카드 짝맞추기)이 쓸 수 있다. 아틀라스를 공유하면 게임마다 쓰지 않는 프레임까지 받게 된다 |
| ADR-18 | 답에 실린 숫자(10초세기의 브라우저 기록)는 `ParallelRules`의 선택 훅 `value`로 `AnswerResult.value`에 싣고, 보여 줄 기록은 선택 훅 `record`로 `RankEntry.record`에 싣는다 | 답 원본(`a`)을 답안에 그대로 저장, 결과 화면에 오차만 표시 | 원본을 저장하면 모든 A형 게임의 DO 답안에 검증 안 된 값이 실린다. 선택 훅이라 기존 게임·runner 분기는 그대로이고, 검증(받은 시각과 2초 비교)은 게임 `score`가 한다. 선택 필드라 `PROTOCOL_VERSION`을 올리지 않아도 이전 클라이언트는 `record`를 버리고 오차만 보여 준다 |
| ADR-19 | 숫자 입력 UI(입력칸 + 숫자패드)는 `packages/games/_ui/numpad.ts` 공용 씬 모듈로 두고 구구단·큐브세기 `scene.ts`가 쓴다 | 게임마다 복사, `packages/shared`에 두기 | 같은 화면·조작을 두 게임이 쓰므로 한쪽만 고쳐 어긋나는 일을 막는다. `packages/shared`는 Phaser를 import할 수 없다(서버 번들). 게임 폴더끼리 import하지 않는 규칙은 지키고, 게임이 아닌 `_ui/`만 예외로 둔다 |
| ADR-20 | 큐브세기의 생성 조건(보임 판정)은 **보는 방향을 숫자 상수 표로 박고 사칙연산·비교만** 쓴다 (SPEC Q55) | `Math.sin`·`cos`로 방향을 계산, 판정 없이 생성 | 판정 결과가 다시 뽑는 횟수(= rng 소비)를 정하므로 서버와 모든 브라우저에서 비트 단위로 같아야 한다. 사칙연산은 IEEE 754가 결과를 정하지만 `Math.sin`·`cos`는 엔진마다 끝자리가 다를 수 있어, 경계에 걸린 배치에서 문제열이 갈라지면 채점이 틀린다. 판정 없이 만들면 보이지 않는 칸이 생겨 정답이 둘 이상이 된다 |
| ADR-21 | 판 하나에 수를 두는 게임(만국기·카드 짝맞추기)은 새 게임 형태 `kind: "board"`(`BoardRules`, `room/boardRound.ts`)로 둔다. 수는 기존 `answer` 메시지 | `ParallelRules`에 훅을 더 붙여(같은 판을 내는 generate, 동점 시각 훅, check를 "제출"로 쓰기) 맞추기 | 문제열·문제당 답 하나라는 A형의 뜻과 맞지 않아 훅마다 의미를 비틀어야 한다. 새 형태는 ADR-03대로 runner 파일 하나와 `match.ts` runners 한 줄이고, 메시지 모양이 같아 `PROTOCOL_VERSION`을 올리지 않는다 |
| ADR-22 | **(ADR-23으로 대체됨)** 늦게 도착한 B형 입력은 브라우저가 붙인 "적용할 첫 틱"부터 적용한 것처럼 서버가 이동만 되감아 맞추고(`RealtimeRules.compensate`, 최대 3틱), 스냅샷의 `ack`로 브라우저도 같은 보정을 한다 | 틱마다 입력을 보내고 ack로 재적용(업계 표준), 화면 보정만 부드럽게 | 메시지 수가 그대로(바뀔 때만)라 DO 비용이 늘지 않는다. 틱마다 보내면 수신 메시지가 약 5배. 화면 보정만으로는 "이전 방향으로 밀리는" 느낌이 남는다. 한계: 되감는 동안의 충돌·낙사는 다시 계산하지 않고, 3틱보다 늦은 입력은 넘친 만큼 이전 입력으로 간 채 남는다. 부족하면 틱마다 입력 + ack로 바꾼다 (2026-11-27 사용자 결정) |
| ADR-23 | **(묶음·기다림 값은 ADR-27로 바뀜)** B형 입력은 **틱마다 하나씩 만들어 2개 묶음(초당 10회)**으로 보내고, 서버는 사람마다 줄에 쌓아 틱마다 하나씩 쓰며 스냅샷 `ack`로 쓴 번호를 알린다. 브라우저는 ack 이후 입력을 한 틱씩 재적용한다. 가만히 있으면 보내지 않는다. 메시지 모양이 바뀌어 `PROTOCOL_VERSION` 2, 서버는 버전이 다른 클라이언트에 `upgradeRequired` | ADR-22(바뀔 때만 보내고 늦은 입력을 되감기), 초당 20회 | ADR-22는 staging(왕복 약 140ms)에서 "조금 나아졌지만 덜컥거림이 확연함" (2026-11-27 사용자 확인): 시계 추정·되감기 상한·충돌 무시 같은 근사가 쌓였다. 줄 방식은 서버와 브라우저가 같은 입력·순서·틱 수를 써서 근사가 없다. 대가는 메시지 수: 움직이는 동안 사람당 초당 10회(봇 12인 1판 6,074건, 이전 2,474건). 20회 대신 10회는 사용자 결정(비용 절반, 서버 반영이 최대 한 틱 늦음) |
| ADR-24 | **(ADR-26으로 대체됨)** B형 예측은 **판 전체**를 한다: 브라우저가 가장 최근 스냅샷에서 서버와 같은 `step`으로 나·상대·사물을 지금 시점까지 진행한다 (상대는 스냅샷 `in`의 마지막 입력을 계속 누른다고 본다). 입력 전송(ADR-23)은 그대로. `RealtimeRules.predict` 훅을 없애고 B형 `step`은 rng를 쓰지 않는다(계약 테스트 `step-rng`). `PROTOCOL_VERSION` 3 | 내 몸만 예측하고 상대는 100ms 늦춰 보간(이전 방식), 1-b 완전한 롤백(입력은 바뀔 때만 보내고 서버가 늦은 입력을 되감아 다시 계산), 타격 효과만 먼저 보여 주기 | 이전 방식은 내 찌르기에 맞은 상대가 (왕복 + 서버 줄 + 렌더 지연)만큼 늦게 밀려났다 (staging에서 약 0.5초 이상, 2026-11-27 사용자 확인). 판 전체 예측은 지연 시뮬레이션에서 허수아비 넉백이 편도 지연과 상관없이 누른 뒤 187ms(여의봉이 다 늘어나는 150ms 직후)에 보인다. 대가는 상대가 입력을 바꿀 때의 보정(씬이 100ms에 걸쳐 줄인다)과, 상대 예측이 틀리면 내 몸에도 생길 수 있는 보정. 1-b는 메시지 수를 약 1/2.5로 줄이지만 서버 시각 추정·되감기 상한이 다시 들어와 ADR-22와 같은 덜컥거림 위험이 있고 작업이 크다 — 비용이 문제가 되면 그때 옮긴다 (판 전체 예측 코드는 그대로 쓴다). 사용자 결정 |
| ADR-25 | 기능을 끌 때는 `packages/shared/features.ts`의 플래그 하나로 서버·웹을 함께 끄고, **프로토콜 스키마와 `PROTOCOL_VERSION`은 그대로 둔다** (이모지 반응, SPEC M2-18) | 메시지 타입을 스키마에서 빼고 `PROTOCOL_VERSION`을 올리기, 웹에서만 숨기기 | 스키마에서 빼면 그 메시지를 보내는 구버전 클라이언트가 `badMessage`를 받고, 버전을 올리면 앱(M9)·캐시된 웹이 `upgradeRequired`로 끊긴다 — 잠깐 끄는 기능 때문에 치를 값이 아니다. 웹에서만 숨기면 직접 메시지를 보내는 클라이언트에는 그대로 전파된다. 서버가 받는 자리에서 버리면 둘 다 피하고, 다시 켤 때 플래그 한 줄이다 |
| ADR-26 | B형 **상대는 과거 서버 상태를 그린다** (받은 스냅샷을 2틱 늦게 한 틱씩 따라간다). 나와 입력 없는 것(허수아비)만 예측한다. 스냅샷 `in`을 없애 `PROTOCOL_VERSION` 4. 씬은 `net.onSnapshot`의 세 번째 인자 `past`로 상대를 그린다 (SPEC M4-21) | ADR-24(상대가 마지막 입력을 계속 누른다고 보고 지금 시점까지 외삽), 외삽 폭만 줄이기(상대를 N틱만 외삽) | ADR-24는 상대가 입력을 바꿀 때마다 (왕복 + 줄)에 비례해 고쳐져, staging(왕복 약 130ms)에서 상대가 순간이동하고 예측에서만 떨어지는 일이 생겼다 (2026-11-28 사용자 확인). FPS·액션 게임의 표준(나는 예측, 남은 과거를 보간, 명중은 서버가 되감아 판정)을 따른다. 대가: 내 찌르기에 맞은 상대가 밀려나는 모습이 (왕복 + 줄 + 2틱) 뒤에 보인다 → M4-22에서 서버 되감기 판정과 즉시 명중 효과로 메운다. 외삽 폭만 줄이는 안은 튐이 작아질 뿐 없어지지 않는다. 사용자 결정 |
| ADR-27 | B형 입력은 **묶지 않고 틱마다 보내고**(`INPUT_BATCH` 1, 움직이는 동안 사람당 초당 20회), 서버 줄은 마른 뒤 **하나만 와도 바로 쓴다**(`JITTER_TARGET` 1). 메시지 모양은 같아 `PROTOCOL_VERSION`은 그대로 (SPEC M4-20, Q65) | ADR-23의 2개 묶음·기다림 2 유지 | 2026-11-28 staging 측정에서 묶음 대기(평균 25ms)와 줄 대기(평균 약 50ms)가 왕복 144ms 위에 더해져, 내 입력이 서버에 쓰이기까지 약 220ms였다. 이 지연만큼 상대 화면의 보정이 커진다. 대가는 받는 메시지 2배(INFRA §5) — 사용자 결정. 기다림 1은 흔들릴 때 서버 쪽 내 캐릭터가 한 틱 멈출 수 있지만, 그때 줄에 여유가 생겨 다음 흔들림은 흡수한다 |
| ADR-28 | B형 명중은 **찌른 사람 화면에 보이던 상대 위치로** 서버가 되감아 판정한다 (lag compensation). 입력에 그때 화면에 상대를 그리던 서버 틱(`view`)을 싣고, 서버는 지난 8틱 상태 중 (틱 − view)만큼 과거를 `step`의 `views`로 넘긴다. 스냅샷 `lag`로 브라우저 예측도 같게 되감는다. `PROTOCOL_VERSION` 5, 여의봉 `manifest.version` 11 (SPEC M4-22, Q67) | 지금 위치로 판정(되감지 않음), 입력에 "내 틱 − 보던 틱"(상대 차이)을 싣기, 스냅샷에 lag를 싣지 않기 | 상대를 과거로 그리니(ADR-26) 지금 위치로 판정하면 화면에서 맞았는데 빗나간다. 상대 차이를 실으면 줄 때문에 입력이 예측보다 이르게 쓰일 때 되감는 시점도 같이 밀려 어긋났다 (지연 시뮬레이션 흔들림 30ms: 편도 40ms에서 200번 중 3번, 70·120ms에서는 늦게 고쳐지는 명중 → 절대 틱으로 편도 1·40·70·120ms에서 0·0·2·1번, 흔들림이 없으면 모두 0번). 스냅샷 lag가 없으면 상대 찌르기에 내가 맞는지를 브라우저는 지금 위치로, 서버는 과거 위치로 판정해 "피했다가 늦게 맞음"이 잦다 (과금되는 메시지 수는 그대로). 대가: 지연이 큰 상대에게는 피한 뒤 맞을 수 있다 — 상한 8틱 (0.4초). 사용자 결정 |
| ADR-29 | **(여의봉 삭제로 쓰지 않음, SPEC M5-48)** B형 내 찌르기에 맞은 상대는 **넉백을 미리 그리지 않고 타격 정지(그 자리에서 흔들기)로 서버 넉백을 기다린다** (SPEC M4-23, Q68·Q69) | 예측한 넉백 거리를 과거 위치에 더해 먼저 밀어 보이기 | 먼저 밀어 보이면 서버가 빗나감으로 판정하거나 상대가 먼저 찔러 내 찌르기가 끊긴 경우 밀려났던 몸이 되돌아온다. 흔들기는 위치를 바꾸지 않아 어느 쪽으로 끝나도 되돌림이 없다 (총게임의 명중 표시, 액션 게임의 히트스톱과 같은 방식). 대가: 밀려나기 시작하는 시점은 그대로 (왕복 + 줄 + 보간 지연, staging 약 0.15~0.25초). 사용자 결정 |
| ADR-30 | **(ADR-52로 대체됨)** 게임 비활성화는 `manifest.status: "hidden"`을 **로비 선택지·무작위 후보·소개 페이지의 실제 게이트**로 만들어 하고, 서버까지 강제한다. 값의 출처는 배포 설정(`HIDDEN_GAMES`·`HOCADE_HIDDEN_GAMES`)이고 로컬·E2E에서만 숨김이 풀린다 (SPEC M5-28, 여의봉) | 레지스트리에서 등록 해제·폴더 삭제, 웹 UI에서만 숨기기, KV 원격 설정(M5-7)을 먼저 하기 | 등록 해제는 진행 중 라운드의 게임 조회·이름 표시·데모 페이지가 함께 깨지고 되돌리려면 커밋을 되돌려야 한다. UI에서만 숨기면 설정 메시지를 직접 보내 우회할 수 있다. `status`는 이미 있던 필드라 되돌리는 지점이 한 줄이고, 값의 출처를 KV로 옮기는 일(옛 M5-7)은 하지 않기로 했다 (ADR-44). 대가: 배포 환경과 로컬·E2E의 게임 목록이 다르다 — 숨김 쪽은 단위 테스트로 고정한다 |
| ADR-31 | 몸끼리 부딪히지 않는 실시간 게임(인내의 계단)은 새 게임 형태 `kind: "lane"`(`LaneRules`, `room/laneRound.ts`)으로 둔다. 서버는 사람마다 **그 사람 입력 순서대로** 한 입력 = 한 걸음씩 진행하고, 브라우저는 가만히 있어도 틱마다 입력을 보낸다. 메시지 모양은 B형과 같아 `PROTOCOL_VERSION`을 올리지 않는다 (SPEC M5-30, Q71) | B형 runner를 그대로 쓰기, B형 runner에 "사람마다 진행" 분기 넣기, 가만히 있는 동안을 "멈춤 n틱"으로 묶어 보내기 | B형은 서버 틱에 입력을 맞추므로 한 틱만 밀려도 점프 착지가 달라져 내 캐릭터가 고쳐진다. 부딪히지 않으면 남의 입력을 기다릴 이유가 없어 사람마다 진행하면 예측이 정확히 맞는다 (지연 시뮬레이션 고쳐짐 0번). B형 runner에 분기를 넣으면 형태 분기가 `match.ts` 밖으로 샌다 (ADR-03). 묶어 보내기는 메시지를 줄이지만 사용자 결정으로 하지 않는다. 대가: 가만히 있는 사람도 초당 20개 메시지 (DO 요청 과금) |
| ADR-32 | 애드센스 스크립트는 **빌드 플래그 `HOCADE_ADS`**로 정적 HTML `<head>`에 넣고, production 빌드만 켠다 (SPEC M6-14) | 모든 빌드에 넣기, JS가 `/api/config`(KV)를 읽은 뒤 스크립트를 끼우기, Worker HTMLRewriter로 넣기 | 모든 빌드에 넣으면 로컬·E2E·staging에서도 구글로 요청이 나가고, 개발 중 클릭이 무효 트래픽이 될 수 있다. JS로 끼우면 HTML 원문에 스니펫이 없어 소유권 확인이 실패할 수 있다. HTMLRewriter는 정적 HTML을 Worker로 돌려야 한다(`run_worker_first`). 대가: 켜고 끄려면 재빌드·재배포. 광고를 멈추는 건 M6-8·M6-9의 KV 값으로 한다 |
| ADR-33 | 여의봉(유일한 B형 게임)을 지우면서 **B형 기반(`realtimeRound`, 넷코드, 입력·스냅샷 프로토콜, `_template-realtime`, `new:game --kind realtime`)은 남긴다** (SPEC M5-48) | B형 기반까지 제거 | 인내의 계단(lane)이 B형 넷코드 일부(`realtimeNet`의 보간·스냅샷 타입, `predict`, `stageNet`, 이동 입력)를 함께 쓴다. 몸끼리 부딪히는 실시간 게임을 다시 만들 때 그대로 쓸 수 있다. 여의봉에 기대던 B형 테스트는 테스트 안의 가짜 B형 게임과 `realtimeRound.test.ts`(되감기 등 단위 테스트)가 맡는다. 측정 봇(`bot.mjs`·`latency.mjs`)은 여의봉 스냅샷 모양을 가정해 함께 지웠다 |
| ADR-34 | 재접속 몰림은 **브라우저 재접속 무작위 대기(0~3초) + 티켓 응답의 `roomId`로 `/ws`가 RoomHub를 건너뛰기**로 줄인다. 코드가 방에 묶였는지는 첫 입장 때 RoomHub `activate(code, roomId)`가 확인한다 (SPEC M7-16·M7-18, Q78) | RoomHub를 코드 앞글자로 샤딩, 무작위 대기만 | 샤딩은 효과가 가장 크지만 기존 방 코드 이관이 필요하고 지금 규모에는 과하다. 무작위 대기만으로는 재접속당 RoomHub 호출이 2번 그대로다. 대가: 재접속이 평균 1.5초 늦어진다 (재접속 유예 30초 안) |
| ADR-35 | lane은 **걸음(`tickRate`, 인내의 계단 60Hz)과 스냅샷·입력 메시지(`snapshotRate`, 20Hz)를 나누고**, 브라우저는 걸음을 **화면 프레임에서 걸음 시계를 따라** 진행하며 시계 기준으로 보간한다 (내 몸은 한 걸음 늦게). 입력은 3걸음씩 묶어 보내고 `INPUT_MAX_PER_MESSAGE` 4 → 12, `PROTOCOL_VERSION` 6. 앞섬·뒤처짐 한도와 규칙의 시간 값은 ms로 (SPEC M5-52, Q71) | 걸음 20Hz 그대로 두고 그리기만 시계 기준으로(입력 반영이 최대 50ms 늦다), 스냅샷도 60Hz(보내는 쪽 비용·모바일 수신 부담만 늘고 상대 그림은 보간이라 차이가 작다 — 틱 번호를 고친 뒤 20Hz로 충분했다) | 모바일에서 "프레임을 낮춘 것처럼" 끊긴 원인은 서버(DO)가 아니라 브라우저의 시계 두 개(50ms 타이머와 화면 프레임)와 받은 시각 기준 보간이었다 (측정: 이동 프레임의 30~47%가 멈춤·건너뜀, 수정안 재현에서 거의 0). 서버 권위 + 예측 구조는 그대로고 DO 수신 메시지 수(과금)도 그대로다 |
| ADR-36 | 한 사람의 걸음이 모두의 무대를 바꾸는 lane 게임(미로탈출 벽 부수기)은 `LaneRules`의 선택 훅 **`emit`·`apply`(공유 사건)**로 둔다. 서버는 사건을 받는 즉시 방의 world 하나에 반영하고 사람마다 적용 걸음(`at`, 걸음 번호 기준)을 적어, 스냅샷 `events`에 **누적 전부** 싣는다. 브라우저 예측은 서버 사건 + 내 예측 사건으로 무대를 만든다. `PROTOCOL_VERSION` 7 (SPEC M5-50) | B형(`realtime`)으로 바꾸기, 부순 사람에게만 적용, 사건을 스냅샷 tick 기준으로 맞추기, 새 사건만 싣기 | B형은 서버 틱에 입력을 맞춰 한 틱만 밀려도 내 몸이 고쳐진다 — lane의 "고쳐짐 0번"을 사건 하나 때문에 버리게 된다 (ADR-31). 부순 사람에게만 적용하면 "모두에게 적용"이라는 규칙(사용자 결정)과 다르다. tick은 시간이라(ADR-35) 사람마다 걸음 진행이 다른 lane에서는 어느 걸음부터 유효한지 정할 수 없다 — 걸음 번호(seq)여야 서버와 브라우저가 같은 걸음에 적용한다. 새 사건만 실으면 스냅샷을 놓치거나 재접속했을 때 맞출 장치가 따로 필요하다 (사건은 사람당 1개라 전부 실어도 작다). 대가: 남이 부순 벽이 이미 예측한 내 걸음 사이에 끼면 한 번 고쳐지고, 상대 화면에서 벽이 부수는 동작보다 최대 0.1초 먼저 사라질 수 있다 (사용자 결정) |
| ADR-37 | 전면 광고(`adBreak`)는 **시간 압박이 없는 지점(로비에 처음 들어설 때·최종 결과 → 로비)에만** 띄우고, 배너는 **방 셸에 고정 1개**를 두어 페이즈가 바뀌어도 다시 불러오지 않는다 (SPEC Q63) | 라운드 사이마다 전면 광고, 광고 동안 서버가 그 사람을 기다리기(라운드 진행 멈춤), 페이즈 화면마다 배너를 새로 마운트 | 서버는 `endsAt`으로 모두를 같은 시계에 맞춰 진행해 라운드 결과 6초 + 설명 10초 뒤 플레이가 시작된다. 전면 광고는 그 사람 화면만 5~30초 막아 다음 라운드 앞부분을 놓치게 하고(A형은 시간 손해, B형은 늦은 합류), 진 사람은 다음 경기를 하지 않는다. 서버가 기다리면 광고 하나가 방 전체를 멈춘다. 페이즈 전환은 서버 타이머가 일으키므로 그때마다 배너를 다시 부르면 사용자 동작 없는 광고 새로고침(정책 위반)이 된다. 대가: 경기당 전면 광고 기회가 1~2번으로 줄어든다
| ADR-38 | 정해진 조건이면 기록과 상관없이 꼴찌로 보내는 규칙(10초세기의 탈락, 처음에는 어려움만이었고 M5-73부터 보통도. M5-92에서 10초세기 탈락은 없앴고 장치는 남겼다)은 `ParallelRules`의 선택 훅 `eliminated`와 `RankEntry.eliminated`로 두고, `rankByValue`가 rank = 인원 수(0점)로 매긴다. 표시용 선택 필드라 `PROTOCOL_VERSION`은 그대로 (SPEC M10-26, Q94) | 오차를 아주 큰 값으로 바꾸기만 하기(동점자가 높은 쪽 점수를 받아 공동 꼴찌도 점수를 받는다), `PROTOCOL_VERSION` 올리기 | 탈락은 0점이어야 한다 (사용자 결정). 못 끝낸 사람(`rankByFinish`)과 같은 예외라 점수 계산은 `roundScores` 그대로다. 이전 클라이언트는 `eliminated`를 버려도 서버가 정한 순위·점수는 맞고 글자만 "오차"로 보여 주므로, 열린 화면을 모두 끊는 버전 올리기는 치를 값이 아니다 (ADR-18과 같은 판단, 사용자 결정) |
| ADR-39 | `/`의 언어 이동은 **Worker가 쿠키 → `Accept-Language`로 302**를 보낸다 (SPEC M10-16·Q88). 고른 언어는 localStorage에 더해 쿠키에도 적는다 | 브라우저 이동만 두기(정적 `/` + `RootRedirect`): 사람은 빈 페이지를 한 번 더 거치고, 언어가 늘면 언어 없는 화면을 Worker가 언어별로 줄 방법이 없다. 판단할 수 없는 요청(쿠키·`Accept-Language` 없음)은 `/en`에 302, 링크 미리보기 봇(User-Agent)에만 정적 `/`를 줘서 두 언어 미리보기를 지킨다 (M10-50. 처음에는 판단할 수 없으면 모두 정적 `/`였는데 애드센스가 "가치가 별로 없는 콘텐츠"로 거절했다. 정적 `/`에 홈 내용을 채우는 안은 홈을 두 루트 레이아웃이 같이 쓰게 나눠야 해서 접었다) |
| ADR-40 | 남의 선택에 따라 순위가 갈리는 판형 게임(눈치 숫자)은 `BoardRules`의 선택 훅 **`settle`**(모두의 play를 한꺼번에 받아 사람마다 결과)로 둔다. 훅이 없는 게임은 사람마다 `result` 그대로이고, 서버와 로컬 루프는 같은 `boardEntries`로 채점한다 (SPEC M5-61) | `result`에 다른 참가자의 play를 함께 넘기기(기존 판형 4종 시그니처가 모두 바뀜), 눈치 숫자를 B형으로(숫자 하나 고르는 게임에 틱 타이머·비용) |
| ADR-41 | 눈치 숫자(SPEC M5-63)의 가리기는 `action1`(Space·J)로 받고 매니페스트 `input.touchButtons: false`로 터치 A 버튼을 끈 채 씬이 가리기 버튼을 그린다. 결과 글은 metric `number`(숫자 그대로)와 게임 문구 `eliminatedLabel`·`noPlayLabel`(없으면 "탈락")로 낸다 (2026-12-01 사용자 결정) | 씬이 Phaser 키보드를 직접 읽기(모든 게임이 `ctx.input`으로 받는 구조에서 벗어남), 터치 A 버튼을 가리기로 쓰기(씬 버튼과 둘), 게임 i18n에 표시 함수 두기(게임 문구가 문자열만 담는 구조가 바뀜) |
| ADR-42 | "모두 끝나면 N초 뒤 종료"는 매니페스트 `allDoneEndSec` + 판형 선택 훅 `done` + `match.finishRoundAfter` 한 곳으로 두고, 당길 때는 `state.endsAt`만 바꾼다. 원래 종료 시각은 `match.playEndsAt`에 따로 둔다. 메시지 모양은 그대로라 `PROTOCOL_VERSION`도 그대로 (SPEC M5-69) | 게임마다 runner에 지연 타이머, `round.endsAt`을 다시 보내기, lane `finishEarly`처럼 바로 끝내기만 | 블록 굴리기 말고도 "먼저 도착" 게임이 쓸 수 있게 값 하나로 켠다. `round.endsAt`을 바꾸면 씬이 다시 만들어지고(GameStage가 그 값에 묶임) 수의 기준 시각이 흔들린다. 이전 클라이언트는 막대가 원래 마감을 보여 줄 뿐 진행은 서버가 하므로 깨지지 않는다 |
| ADR-43 | 키 재설정 화면을 두지 않고 **기본 키 두 벌**(화살표·WASD, 스페이스·J, K·왼쪽 Shift)로 대신한다 (SPEC M7-8, 2026-12-02 사용자 결정) | 설정 창에서 방향·A·B 키 재설정 | 게임마다 쓰는 키가 1~3개라 두 벌이면 한 손(왼손·오른손)으로 다 할 수 있고, 키를 `KeyboardEvent.code`(물리 위치)로 읽어 자판 배열이 달라도 자리가 같다. 재설정은 저장·충돌 처리와 게임 안내 문구("스페이스")가 실제 키와 어긋나는 문제를 함께 만든다. 요청이 생기면 `KeyBindings`를 넘기는 자리(`createKeyboardInput`)가 이미 있다 |
| ADR-44 | **(값은 ADR-52의 `modes`로 바뀜, 배포로만 바꾼다는 결정은 그대로)** 게임 숨김·공개 상태는 `manifest.status`를 고쳐 **배포로만** 바꾼다. 배포 없이 KV로 바꾸는 원격 설정(게임 `status`·지역별 노출, 옛 SPEC M5-7)은 두지 않는다 (2026-12-02 사용자 결정) | `FLAGS` KV에 숨김 목록을 두고 서버·웹 로비가 실행 중에 읽기 | 숨기는 일은 develop 푸시 → CI 배포로 몇 분이면 된다. 웹이 정적 내보내기라 KV로 옮기면 프로토콜(`welcome`에 목록, `PROTOCOL_VERSION`)·웹 로비·정적 소개 페이지 처리가 함께 바뀌고, 지역별 노출은 쓸 사례가 없다. 방 생성 차단은 킬 스위치(M7-3)가 따로 맡는다 |
| ADR-45 | 회원(M8)보다 먼저 **판 기록용으로 D1을 도입**하고(SPEC M7-21), 스키마·마이그레이션은 **Drizzle**로 쓴다. 이용 통계(Analytics Engine)는 익명 사건 집계로 그대로 둔다 | 플레이어별 기록을 Analytics Engine에 넣기(고칠 수 없어 사람·판 단위 조회가 불편하고 3개월 뒤 사라짐), SQL 파일 + 문자열 쿼리(의존성은 없지만 칼럼 오타를 타입 검사로 못 잡고 M8의 Better Auth가 어차피 Drizzle을 쓴다) | 사람·판 단위 기록과 조회가 필요(2026-12-02 사용자 요청), 나중에 회원 전적으로 그대로 이어진다 |
| ADR-46 | lane 상대 그리기를 **보낸 쪽 시각(걸음 번호) 축 + 사람별 자동 조절 지연**으로 바꾼다. `LaneFrame.past`(스냅샷 둘과 공통 비율)를 `others`(사람별 앞뒤 몸과 비율)로 바꾸고, 서버·메시지·규칙은 그대로 둔다 (SPEC M5-76) | 보간 여유만 늘리기(고정 지연: 유선에 맞추면 모바일에서 멈춤 52%, 모바일에 맞추면 모두 300ms 늦음), 상대용 시계를 따로 두기(ADR-35의 시계 하나 원칙을 깸), 서버가 입력을 틱마다 쓰기(서버 입력 버퍼 방식, 내 점프가 다시 고쳐짐: ADR-31), 외삽(방향을 바꿀 때마다 순간이동), 전송 주기 변경(비용만 늘거나 증상 모양만 바뀜), UDP(브라우저는 WebRTC·WebTransport뿐이고 DO는 WebSocket만 받는다. Realtime SFU DataChannel은 브라우저끼리만 오가 보여 주기용 경로를 따로 둬야 한다. TCP 묶임은 줄지만 0걸음·6걸음 반복은 그대로라 근본 해결이 아니다) | lane 스냅샷의 상대 몸은 그 시각이 아니라 서버가 받은 걸음까지의 몸인데 보낸 시각 축으로 보간해, 업로드 흔들림이 20Hz 묶음 경계에서 0걸음·6걸음으로 그대로 보였다 (2026-12-03 staging 실측: 모바일 스냅샷의 12~26%, 실측 재생에서 상대 멈춤 프레임 7~14%). 업계 방식(카트라이더의 송신 시각, Unity·Mirror의 보간 지연 자동 조절)과 같다. 실측 재생에서 멈춤 0.7~1.3%, 대가는 상대가 40~90ms 더 늦게 보이는 것 |
| ADR-47 | 게임 형태를 **큰 묶음 둘**(문제 풀이형 `solve`: 문제열형·판형 / 실시간형 `live`: 한 무대형·각자 진행형)로 정리한다. `GameKind` 네 값은 그대로 두고 `GameGroup`·`gameGroup()`을 더해, 묶음으로 갈리는 판단(카운트다운 준비 화면, `tickRate` 허용)을 한 곳에 모은다. 문서·주석의 "A형·A형 판형·B형·사람마다 진행"은 새 이름으로 바꾸고, SPEC 기록과 이 표의 지난 ADR은 그때 용어로 둔다 (SPEC M5-84) | 네 형태를 평평하게 두기(지금까지), `kind` 값 자체를 `solve-*`·`live-*`로 바꾸기, 화면의 "방식" 문구도 두 묶음으로 줄이기 | 실제 분기는 대부분 두 묶음으로 갈리는데 그 판단이 "realtime 또는 lane" 조건으로 여기저기 흩어져 있었고, "A형 판형"·"사람마다 진행"처럼 기준이 다른 이름이 섞여 판형이 A형 밑인지 같은 높이인지 헷갈렸다. kind 값을 바꾸면 매니페스트·계약 테스트·템플릿·`new:game` 인자가 모두 바뀌는데 얻는 것이 없다. 화면 문구는 플레이 방법을 알려 주는 정보라 네 개를 유지한다 (2026-12-04 사용자 결정) |

| ADR-48 | 한 사람의 수가 모두의 판을 바꾸는 판형 게임(땅따먹기)은 `BoardRules`의 선택 훅 **`shared`·`share`(공유 판)**로 둔다. 서버는 받은 순서대로 반영해 공유 판과 사람별 ack를 50ms 묶음 `board` 메시지로 보내고, 브라우저는 서버 판 위에 ack 뒤의 내 수를 같은 함수로 겹쳐 그린다. 판 크기에 쓰는 경기 시작 인원은 `round.players`로 보내고, 제한시간 뒤 받는 여유는 매니페스트 `lateMs`로 둔다. `PROTOCOL_VERSION` 10 (SPEC M5-85, Q119·Q122·Q123) | 각자 진행형(`lane`) + 공유 사건(ADR-36), 한 무대형(`realtime`), 수마다 바로 보내기, 처음 판도 보내기, 라운드 시작 인원으로 판 만들기 | 칸을 누르는 게임은 몸이 없어 걸음 시계·틱이 필요 없고, 판형은 이미 수를 순서대로 받고 묶어 저장한다. 내 수를 같은 함수로 겹치면 남과 겹치지 않는 한 내 화면은 고쳐지지 않는다 (누르자마자 색이 바뀐다, 사용자 요구). 수마다 보내면 12명이 연타할 때 나가는 메시지가 사람 수의 제곱으로 늘고, 50ms면 화면 반영 지연이 한 프레임 수준이다. 처음 판은 시드로 만들 수 있어 보낼 필요가 없다. 판 크기는 경기 중 사람이 빠져도 시작한 게임 그대로 하는 원칙(SPEC Q19)처럼 경기 동안 그대로 두고, 브라우저가 서버와 같은 인원을 쓰도록 메시지에 싣는다. 대가: 남과 같은 칸을 누르면 최대 왕복 지연 + 50ms 뒤에 내 색이 상대 색으로 고쳐진다 |
| ADR-49 | 게임 캔버스 비율을 매니페스트 **`stageAspect`**(`"9:16"` 기본, `"3:4"`)로 고를 수 있게 하고, 땅따먹기만 3:4(720×960)로 그린다 (뒤에 파이프 연결·도형 맞추기도 3:4, SPEC M5-90·M5-93). 3:4 틀은 남는 공간의 너비·높이 중 작은 쪽에 맞춘다. 홈의 작은 그림은 비율을 지켜 넣고 남는 곳을 무대색으로 채운다 (SPEC M5-86, 2026-12-05 사용자 결정, B안) | 판 간격·여백만 줄이기(A안, 칸 +7%), 모든 게임을 3:4로(다른 게임 배치·스크린샷·숫자패드 자리를 다 다시 잡아야 한다) | 폰 실측(2026-12-05)에서 9:16 틀이 높이에 맞춰 화면 너비의 81%만 쓰고 아래 1/4이 비어, 6×6 칸이 약 35pt(8×8 약 26pt)로 누르기 작았다. 3:4는 너비를 다 써 2명 폰 화면 E2E에서 칸 약 55px. 대가: 세로가 긴 화면(주소창이 없는 앱 등)에서는 틀 위아래가 남고, 3:4 게임은 화면 아래 터치 버튼을 둘 자리가 좁다 (땅따먹기는 터치 버튼 없음) |
| ADR-50 | 이모지 반응은 **로비·라운드 결과(공개 구간 포함)·최종 결과에서만** 주고받고(`REACTION_PHASES`, 서버가 판정), 받은 반응은 **보낸 사람 자리 줄(로비 참가자, 결과표)의 닉네임 오른쪽**에 띄운다(시상대는 캐릭터 오른쪽 위). 그림은 유니코드 대신 제작 그림 8종(시안 C 낙서 손그림), id `like`·`clown`은 `tease`·`smirk`로 바꾸고 `PROTOCOL_VERSION` 11 (SPEC M7-14, Q30, 2026-12-06 사용자 결정) | 경기 네 페이즈 모두 허용(M3-11), 웹에서만 바를 숨기기, 화면 위쪽 알약 표시 유지, id는 그대로 두고 그림만 바꾸기 | 플레이 중 반응은 게임 화면을 가리고 집중을 깨며 DO 메시지만 늘린다. 웹에서만 숨기면 직접 보내는 클라이언트에는 그대로 퍼진다. 누가 보냈는지 자리에서 바로 보여야 놀리는 맛이 난다. 공개 구간은 게임 화면이 떠 있어 줄이 없으므로 그때와 1인 결과만 위쪽에 띄운다. id를 그대로 두면 이름과 그림 뜻이 어긋난다. 대가: 구버전 클라이언트는 `upgradeRequired`로 새로고침해야 한다 |
| ADR-51 | 오늘의 도전은 **방·DO 없이 HTTP API + D1**로 하고, 기록 판은 시작 때 서명 토큰을 주고 완주 때 **수 목록을 서버가 다시 둬서** 완주를 확인하며 시간은 서버 시각 차이로 잰다. 그날의 게임·시드는 첫 요청 때 D1에 고정한다 (SPEC M10-9, Q86, 2026-12-11 사용자 결정) | DO로 수마다 실시간 검증(방 하나를 혼자 쓰는 셈이라 DO 요청·시간이 과금된다), 최소 시간 미달 기록 빼기, 게임·시드를 공식으로만 계산(게임을 더하면 순서가 통째로 다시 짜인다) | 판형 규칙이 결정적 순수 함수라 수 목록만 있으면 서버가 같은 결과를 낸다. 시간은 서버 시각이라 브라우저 값을 믿지 않는다. D1 고정은 읽기 1번이 늘지만 순서가 이어지고 특정 날을 미리 정할 수 있다. 대가: 수 사이 시간은 보지 않아 봇·미리 외운 풀이를 막지 못한다 |
| ADR-52 | 게임을 할 수 있는 곳을 매니페스트 **`modes`**(`"room"`·`"daily"`, 없으면 방만)로 두고, 오늘의 도전 순환(`DAILY_GAMES`)도 이 값에서 만든다. `status`(stable·beta·hidden)와 숨김 환경값(`HIDDEN_GAMES`·`HOCADE_HIDDEN_GAMES`)은 없앤다. 게임을 내릴 때는 `modes: []` (SPEC M10-49, 2026-12-12 사용자 결정) | `status`에 `"daily"` 값 더하기, `rooms: false` 같은 불리언, `DAILY_GAMES` 목록을 따로 두고 테스트로 맞추기, `hidden`을 남겨 오늘의 도전에도 적용 | `status`와 섞으면 공개 단계와 할 수 있는 곳이 한 값에 겹친다. 목록을 두 곳에 두면 같은 사실을 두 번 적는다. `hidden`의 "로컬·E2E에서만 보임"은 게임을 테스트까지 다 마친 뒤 배포하는 방식에서 쓸 일이 없고, 남겨 두면 공개 전 게임이 오늘의 도전에는 그대로 나오는 빈틈이 생긴다. `beta`·`stable`은 읽는 코드가 없었다. 대가: 로컬에서 방에 넣어 보려면 `modes`를 바꿔야 한다 (데모 페이지 `/dev/<id>`는 그대로) |
| ADR-53 | 몸이 닿는 판정이 있지만 몸끼리 막거나 밀지 않는 실시간 게임(폭탄 돌리기)은 **각자 진행형(`lane`)을 넓혀** 만든다. 이동은 lane 그대로(사람마다 자기 입력 순서, 내 몸은 서버가 고치지 않음)이고, 닿음(폭탄 넘김)은 **넘긴 사람 화면 기준**으로 브라우저가 먼저 보여 주고 서버가 그 사람이 보던 시점의 몸 기록·거리로 검증해 확정한다 (검증 시간 상한 임시 0.5초, SPEC Q138). 받는 사람에게 생기는 효과(속도)는 앞섬 한도 뒤의 미래 걸음부터 적용하고 그 사이는 연출(날아가는 폭탄)로 가린다. 새 세부 형태를 두지 않고 `LaneRules` 선택 훅으로 넓힌다(공유 사건 ADR-36과 같은 방식). 훅(`touch`, `world`의 참가자, `emit`·`touch`의 도착 걸음)·프로토콜(`input.c`, `PROTOCOL_VERSION` 12)·서버 몸 기록은 §5.3b·§7.1 (SPEC M5-103·M5-104, RESEARCH §10) | A 한 무대형(서버 권위 + 예측 + 되감기, ADR-28), C 다툼은 서버 판정 + 모두에게 50ms 입력 지연(Rematch 넷코드 2.0), 롤백, 락스텝, 새 세부 형태 | 목표(SPEC Q138)의 "내 몸 고쳐짐 0번"을 구조로 맞추는 방식은 내 몸을 내 입력만으로 진행하는 것뿐이다. A·C는 서버 틱 기준이라 입력 줄이 비면 고쳐지고(C는 개발사도 0이 아니라고 밝힘), 롤백은 인원이 많으면 상대가 튀고, 락스텝은 누른 뒤 왕복만큼 늦다. 이동·그리기는 staging에서 다듬은 lane(ADR-31·35·46)을 그대로 쓴다. "행동한 사람 우선 + 서버 검증"은 Roblox·Photon Shared 모드·Valve 되감기 한도와 같은 업계 방식이다. 전송은 DO WebSocket 그대로다 (WebTransport는 Workers가 지원하지 않고, Realtime DataChannel은 서버가 끝이 될 수 없다). 대가: 받는 사람 쪽에서 "피했는데 받음"이 시간 상한 안에서 생기고, 클라이언트 주장을 받으므로 서버 검증(거리·시점·이동 속도)이 판정을 지킨다. 2026-12-12 사용자 결정 |
| ADR-54 | 캐릭터 밑 닉네임은 공용 씬 UI `packages/games/_ui/nameTags.ts`(`place`·`endFrame`)로 두고 미로탈출·인내의 계단·폭탄 돌리기 `scene.ts`가 쓴다 (SPEC M5-107) | 게임마다 복사, `packages/shared`에 두기, React가 캔버스 위에 그리기 | 세 게임이 같은 모양·겹침 규칙(내 이름 맨 위, Q141)을 써야 하고 다음 게임도 두 줄로 붙인다. `packages/shared`는 Phaser를 import할 수 없고(ADR-19와 같은 이유), 캐릭터 위치는 프레임마다 바뀌어 React state에 넣지 않는다. 이름 줄이기(`shortNickname`)만 순수 함수라 `packages/shared/nickname.ts`에 둔다 |

---

## 14. 참고 자료

- [boardgame.io](https://raw.githubusercontent.com/boardgameio/boardgame.io/main/README.md) — 순수 함수 게임 정의 아이디어
- [DO WebSocket 가이드](https://developers.cloudflare.com/durable-objects/best-practices/websockets)
- [Workers Vitest 통합 (vitest-plugin)](https://developers.cloudflare.com/workers/testing/vitest-integration/)
- [Better Auth anonymous 플러그인](https://better-auth.com/docs/plugins/anonymous)
- [Architecture is an escalation path](https://codeartify.substack.com/p/architecture-as-an-escalation-path) — 필요할 때만 구조를 키운다는 관점

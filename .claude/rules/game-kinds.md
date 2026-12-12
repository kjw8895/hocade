# 게임 형태 규칙

> **적용 대상**: 새 게임의 형태를 고를 때, 형태에 따라 갈리는 코드(`match.ts` runner, 웹 net, 계약 테스트, 템플릿)나 문서를 고칠 때.

구조와 이유는 [ARCHITECTURE §5.0](../../docs/ARCHITECTURE.md), 결정은 SPEC Q118·M5-84, ADR-47이 기준이다. 여기서는 **이름과 판단 위치**만 둔다.

## 1. 형태와 이름

| 큰 묶음 (`GameGroup`) | 세부 형태 (`GameKind`, 매니페스트 `kind`) | 한 줄 |
|---|---|---|
| 문제 풀이형 `solve` | 문제열형 `parallel` | 같은 시드로 만든 문제열을 각자 차례로 푼다 |
| | 판형 `board` | 판 하나를 모두 같이 받고 각자 수를 둔다 |
| 실시간형 `live` | 한 무대형 `realtime` | 한 무대에서 몸끼리 막고 밀며 겨룬다 |
| | 각자 진행형 `lane` | 같은 무대를 달리지만 몸끼리 막거나 밀지 않는다. 서버가 사람마다 입력 순서대로 진행 |

- 코드·주석·문서·커밋 메시지에서 위 이름만 쓴다. **"A형", "A형 판형", "B형", "사람마다 진행"은 옛 이름**이라 새로 쓰지 않는다 (SPEC 기록·지난 ADR·RESEARCH에는 남아 있다. 대응은 SPEC "읽는 법")
- 둘 다 해당하면 큰 묶음 이름을 쓴다 (예: 답안 묶음 저장은 "문제 풀이형 답안"). 한쪽만 해당하면 세부 형태 이름을 쓴다 (예: `AnswerResult`는 문제열형)
- 처음 나올 때는 코드 값을 같이 적는다: "판형(`board`)"
- 화면 문구(소개 페이지 "방식", `apps/web/i18n/messages/*.json`의 `kind.*`)는 내부 이름을 쓰지 않고 세부 형태 네 개를 플레이 방법으로 설명한다 (Q118)

## 2. 어디서 가르나

| 판단 | 기준 | 위치 |
|---|---|---|
| 메시지(answer / input), 틱 유무, 라운드 상태 저장(Storage / 메모리), 카운트다운 준비 3초, `tickRate` 허용 | **큰 묶음** `gameGroup(manifest)` | `packages/shared/game.ts` |
| 서버 runner | 세부 형태 `kind` | `apps/server/room/match.ts`의 `runners` **한 곳뿐** |
| rules 모양, 계약 테스트, 템플릿, 혼자 플레이 루프, 웹 net(`realtimeNet`·`laneNet`) | 세부 형태 `kind` | `GameModule`, `shared/testing.ts`, `_template-*`, `lib/local*Loop.ts`, `lib/netcode` |
| 묶음을 가로지르는 값: `allDoneEndSec`(판형·각자 진행형), `snapshotRate`(각자 진행형), 가로 캔버스(한 무대형) | 세부 형태 `kind` | `shared/testing.ts` `checkManifest`, `GameStage.tsx` `wideStage` |

- 묶음으로 갈리는 판단을 `kind === "realtime" || kind === "lane"`처럼 다시 풀어 쓰지 않는다. `gameGroup()`을 쓴다
- runner 분기를 `match.ts` 밖(`GameRoom.ts`, 다른 runner)에 넣지 않는다 (ADR-03)

## 3. 형태를 바꾸거나 더할 때

- 새 세부 형태를 더하면: `GameKind`, `GAME_GROUP`(Record라 빠지면 타입 오류), `runners`, `GameModule`, 계약 테스트, 템플릿과 `scripts/new-game.mjs`, ARCHITECTURE §5.0 표, 이 파일 1절 표, 화면 문구 `kind.*`(ko·en)를 같이 고친다
- 새 큰 묶음을 더하거나 묶음을 옮기는 일은 구조 결정이다. 먼저 사용자에게 묻고 SPEC·ARCHITECTURE(ADR)에 남긴다
- 새 게임의 형태를 고를 때: 문제나 판을 풀고 답·수를 내면 문제 풀이형, 몸이 움직이는 실시간이면 실시간형. 몸끼리 막거나 밀면 한 무대형, 아니면 각자 진행형. 닿기만 하는 판정(폭탄 넘김)은 각자 진행형에서 넘긴 사람 화면 기준 + 서버 검증으로 한다 (ADR-53) (입력이 밀려도 내 화면이 고쳐지지 않는다, ADR-31)

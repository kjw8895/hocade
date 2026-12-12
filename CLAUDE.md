# Hocade 프로젝트 지침

링크 하나로 바로 들어와 1~5라운드(기본 3)를 겨루는 **멀티플레이 미니게임 모음 웹**이다 (서비스 이름 hocade).
단순한 보드게임 모음 웹이므로 **과설계하지 않는다.**

## 먼저 읽을 문서

| 문서 | 내용 |
|---|---|
| [SPEC.md](SPEC.md) | 작업 단위 목록 (M0~M9), 완료 조건, 결정 사항, 미정 사항 |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | 코드 구조, 게임 계약, 방 로직, 프로토콜 |
| [docs/INFRA.md](docs/INFRA.md) | Cloudflare 구성, 라우팅, 배포, 비용 |
| [docs/GAMES.md](docs/GAMES.md) | 게임별 규칙 상세 |
| [docs/RESEARCH.md](docs/RESEARCH.md) | 조사 배경 (벤치마킹, 법·정책, 광고, 비용) |

작업 전에 SPEC.md와 해당 작업에 관련된 ARCHITECTURE 절을 읽는다.

## 진행 방식

- **사용자가 지정한 마일스톤·작업만 진행한다.** 지정이 없으면 SPEC.md에서 아직 끝나지 않은 가장 앞 작업을 제안하고 확인받는다.
- 진행 순서: 비회원 웹 출시(M0~M7) → 회원(M8) → 앱(M9). 순서를 건너뛰지 않는다.
- 작업 하나를 시작하기 전에 무엇을 할지 짧게 말한다.
- 작업이 끝나면 **SPEC의 완료 조건을 실제로 확인한 결과**(명령 출력, 테스트 결과)를 보여준다. 확인한 작업만 SPEC.md에서 `[ ]` → `[x]`로 바꾼다.
- 완료 조건을 확인할 수 없으면 `[~]`로 두고 이유를 말한다.

## 지켜야 할 구조 (ARCHITECTURE 요약)

- 레포: pnpm workspace, `apps/web`, `apps/server`, `packages/shared`, `packages/games` (앱 2개 + 패키지 2개)
- 쓰지 않는 것: 헥사고날(포트·어댑터), Effect 패턴, Feature-Sliced Design, Turborepo, 패키지 세분화
- 게임 하나 = `packages/games/<id>/` 폴더 하나 (`manifest.ts`, `rules.ts`, `scene.ts`, `i18n.ts`). 게임 추가 시 방 로직은 수정하지 않는다
- 게임을 할 수 있는 곳은 매니페스트 `modes`로 정한다 (없으면 방 경기만, `["room", "daily"]`은 오늘의 도전 순환에도, `["daily"]`은 오늘의 도전 전용, `[]`은 내림. ARCHITECTURE §5.1). 공개 전 숨김 단계는 없다: 테스트를 다 마친 뒤 배포한다
- 방에 나오는 새 게임은 **1명·2명으로도 정상 진행돼야 한다** (오늘의 도전 전용 게임은 1명만 확인하고, 방에 넣을 때 확인한다). 경기 중 인원이 줄어도 라운드를 바꾸지 않고 시작한 게임 그대로 하기 때문이다 (SPEC Q19, 2026-12-02 사용자 결정). 로비에서 그 인원을 막는 게임이어도(`players.min`, `players.solo`) 규칙·씬·결과 연출이 1명·2명에서 깨지지 않게 만들고, 규칙 테스트와 데모 E2E(`?players=2` 등)로 확인한다. 예: 눈치 숫자는 2명이면 수 싸움이 거의 없어 로비에서는 3명부터지만, 2명이 되면 숫자 1~3으로 그대로 진행한다
- 게임 규칙은 결정적 순수 함수. `packages/shared`와 게임 `rules.ts`·`manifest.ts`에서 Phaser·React·Cloudflare·DOM import 금지
- 서버 방 로직은 `apps/server/room/` 모듈로 분리 (`GameRoom.ts`는 분배만, `lobby`·`match`·`parallelRound`·`boardRound`·`realtimeRound`·`laneRound`). 게임 형태 분기는 `match.ts`의 runner 선택 한 곳에만. 형태 이름과 묶음은 [game-kinds.md](.claude/rules/game-kinds.md)
- 서버 권위: 판정·점수는 서버가 한다. 클라이언트 값은 표시용
- 프레임마다 바뀌는 값은 React state에 넣지 않는다
- 로비 등 `playing`이 아닌 페이즈에서 틱 타이머를 돌리지 않는다 (DO 과금)

**문서와 다르게 구현해야 할 것 같으면 바꾸기 전에 먼저 묻는다.** 결정이 바뀌면 ARCHITECTURE·SPEC도 함께 고친다 (사용자 승인 후).

## 화면 문구

- 사용자에게 보이는 문구(`i18n/messages/*.json`, 게임 `i18n.ts`, 페이지 제목·설명·미리보기 `lib/seo.ts`)에 **엠대시(—)를 쓰지 않는다.** 마침표·쉼표로 문장을 나누고, 제목에서 이름을 이을 때는 `·`를 쓴다 (2026-12-01 사용자 결정). 코드 주석·문서는 해당하지 않는다
- 게임 설명 한국어 말투는 **자리별로 통일**한다 (2026-12-02 사용자 결정, M5-71)
  - 게임 안내(`i18n.ts`의 `howTo`, 라운드 직전 짧은 설명): **짧은 지시형**. "~누르기", "~하면 1등", "바꾸기 가능"처럼 끝내고 "~해요"·"~하세요"를 쓰지 않는다. 조작은 "키보드: …", "터치: …" 줄로
  - 소개 페이지 규칙(`ko.json` `gameAbout`의 `summary`·`rules`): **존댓말(~해요)**. "~예요", "~돼요"
  - 순위는 "앞"·"앞서요" 대신 "높은 순위"로 쓴다 (예: "같은 점수면 먼저 제출한 사람이 높은 순위예요"). 동점은 "공동 순위"

## 사용자에게 먼저 물어야 하는 것

- SPEC 미정 사항 **Q10(랭킹 조회 캐시)**, **Q11(팀전·턴제 지원)**: 해당 작업 착수 시 묻고, 결정을 SPEC·ARCHITECTURE에 반영
- 그 밖의 미정 사항(Q9 랭킹 대상 게임)에 걸리는 작업
- 새 의존성(라이브러리) 추가 중 문서에 없는 것
- Cloudflare 계정·도메인·결제·비밀값(`wrangler secret`)·외부 서비스 가입처럼 계정이나 비용이 걸린 일은 **사용자가 직접 한다.** 필요한 시점에 무엇을 해야 하는지 알려준다
- 원격(preview·staging·production) 배포와 D1·KV 쓰기는 실행하지 않고 명령만 제시한다 → [cloudflare-safety.md](.claude/rules/cloudflare-safety.md)
- git push

## 규칙 파일 (`.claude/rules/`)

| 파일 | 언제 |
|---|---|
| [review-checklist.md](.claude/rules/review-checklist.md) | 로직을 짜거나 고칠 때: 수정 절차, 게임 규칙·방 진행·프로토콜 체크리스트 |
| [spec-conventions.md](.claude/rules/spec-conventions.md) | SPEC에 작업을 추가하거나 끝난 작업을 처리할 때 |
| [game-kinds.md](.claude/rules/game-kinds.md) | 게임 형태(문제 풀이형·실시간형)를 고르거나 형태에 따라 갈리는 코드·문서를 고칠 때 |
| [cloudflare-safety.md](.claude/rules/cloudflare-safety.md) | `wrangler`로 원격 리소스를 건드리거나 배포할 때 |

## 기술 스택

- 웹: Next.js (정적 내보내기) + React, Phaser 4, Tailwind, Zustand, next-intl (ko, en — ja는 보류, SPEC Q5)
- 서버: Cloudflare Workers + Durable Objects (RoomHub, GameRoom), PartySocket, zod
- 판 기록(M7-21)·회원(M8): Drizzle + D1, 회원은 Better Auth
- 테스트: Vitest, `@cloudflare/vitest-plugin`, Playwright
- 앱(M9): Capacitor

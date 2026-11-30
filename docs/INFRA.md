# Hocade 인프라

> 작성일: 2026-11-24 · 상태: 초안
> 코드 구조는 [ARCHITECTURE.md](./ARCHITECTURE.md), 비용·광고 조사 근거는 [RESEARCH.md](./RESEARCH.md).

---

## 1. 구성 요약

**전부 Cloudflare 한 곳**에서 운영한다. 서버 관리(OS, 스케일링, 로드밸런서)는 없다.

| 구성 요소 | 용도 | 비고 |
|---|---|---|
| **Workers (Static Assets)** | Next.js 정적 결과물(HTML/JS/이미지) 배포 | 정적 파일 요청은 무료·무제한 |
| **Worker (`apps/server`)** | API 라우터, 인증, WebSocket 진입점 | 같은 Worker가 정적 자산과 API 모두 담당 |
| **Durable Object `RoomHub`** | 짧은 방 코드(K7QM) ↔ GameRoom ID 매핑, 코드 발급 | 코드 첫 글자 기준 샤딩 가능 |
| **Durable Object `GameRoom`** | 방 1개 = 인스턴스 1개. 상태·틱·WebSocket | WebSocket Hibernation 사용 |
| **D1** | 회원, 소셜 계정, 세션, 전적, 최고 기록, 꾸미기, 고정 방, 랭킹 | Better Auth + Drizzle. **회원 단계(M8)에 도입**, 비회원 웹 출시에는 미사용 |
| **KV** | 원격 설정, 기능 플래그, 최소 클라이언트 빌드 | 읽기 위주, 전역 캐시 |
| **Turnstile** | 방 생성·가입 봇 방지 | 무료 |
| **Cron Triggers** | 오래된 게스트 전적 삭제, 집계 | 하루 1회 |
| **Workers Analytics Engine** | 게임별 지표 (판수, 완주율, 지역) | 사용량 기반 |
| **Workers Logs + Sentry** | 로그, 오류 추적 | |

```mermaid
flowchart TB
  U["사용자 (웹 / 앱)"]
  subgraph Edge["Cloudflare 엣지 (가장 가까운 데이터센터)"]
    SA["Static Assets\nHTML·JS·이미지"]
    W["Worker 라우터"]
    T["Turnstile"]
  end
  subgraph Stateful["상태 저장"]
    H["RoomHub DO"]
    R1["GameRoom DO\n(방 A, 서울 근처)"]
    R2["GameRoom DO\n(방 B, 프랑크푸르트 근처)"]
    D1[("D1")]
    KV[("KV")]
  end
  U -- "GET /, /ko/games/gugudan" --> SA
  U -- "POST /api/*" --> W
  U -- "WS /ws/K7QM" --> W
  W --> T
  W --> H
  W --> R1
  W --> R2
  W --> D1
  W --> KV
  R1 -. "경기 종료 시 결과" .-> W
```

- GameRoom은 **처음 요청한 사용자(방장의 첫 WebSocket 접속) 근처**에 생성되고 그 자리에 고정된다. 방마다 새 DO라 위치도 방마다 정해진다. 같은 사무실 사람들이 한 방에 모이므로 대부분 지연이 낮다.
- 첫 접속 때 `locationHint`로 지역을 준다 (`apps/server/region.ts`, SPEC M4-18): 한국·일본·대만 등 `apac-ne`, 그 밖의 아시아 `apac`, 유럽 `weur`, 북미 서부·동부 `wnam`·`enam` 등. 힌트 없이는 한국에서 연 방이 왕복 144ms였다 (2026-11-28 staging: 엣지까지 38ms, 엣지 → DO 약 106ms). 한국 접속은 서울이 아니라 도쿄·오사카·홍콩 엣지로 들어간다. 힌트 안에서 어느 데이터센터에 둘지는 Cloudflare가 고른다 — 힌트를 준 뒤 한국에서 연 방 3개의 경기 중 왕복은 104·51·42ms(평균 65ms)로 방마다 달랐다 (2026-11-28 staging)
- 국가가 다른 사람끼리 한 방이면 먼 쪽은 지연이 커진다. B형 게임은 보간·예측으로 완화.

---

## 2. 요청 라우팅

| 경로 | 처리 | 캐시 |
|---|---|---|
| `/` | Static Assets. 브라우저에서 `/ko`·`/en`으로 보내는 빈 페이지 (ARCHITECTURE §11.4) | 엣지 캐시 |
| `/ko`, `/en`, `/[lang]/*`, `/_next/*`, 이미지 | Static Assets (언어마다 HTML 한 벌) | 엣지 캐시, 해시 파일은 1년 |
| `/` + 코드 문자 31자 중 4자리 (방 짧은 주소, 예: `/K7QM`, 소문자 허용) | Worker → `room.html` 셸 반환 (`X-Robots-Tag: noindex`) | 캐시 안 함 |
| 그 밖에 정적 파일에 없는 주소 | Worker → `404.html`을 404로 반환 | — |
| `POST /api/rooms` | Turnstile 검증 → RoomHub에 코드 발급 요청 | — |
| `GET /api/rooms/:code` | RoomHub 조회 (존재·인원·게임 정보) | — |
| `POST /api/rooms/:code/ticket` | 신원 확인 → 60초 접속 티켓 발급 (응답에 방 ID 포함, `/ws?room=`용) | — |
| `POST /api/guest` | 게스트 토큰 발급 | — |
| `/api/auth/*` | Better Auth (요청마다 인스턴스 생성) | — |
| `GET /api/config` | KV 원격 설정 | 60초 |
| `GET /ws/:code` | IP당 분당 60회 제한(SPEC Q75) → `?room=`(티켓 응답의 방 ID)이 있으면 RoomHub 없이, 없으면 RoomHub로 ID 조회 → GameRoom으로 WebSocket 업그레이드 전달 (ARCHITECTURE §9.3). 없는 코드도 업그레이드를 받고 첫 메시지에 거부한다 (404를 주면 조회 제한 없이 코드 존재를 알 수 있어서) | — |
| `/ads.txt`, `/sitemap.xml`, `/robots.txt` | Static Assets | |

---

## 3. 환경

| 환경 | 도메인 | 리소스 | 용도 |
|---|---|---|---|
| local | `localhost:8787` | `wrangler dev` (DO·D1·KV 로컬 시뮬레이션) + `next dev` | 개발 |
| preview | PR별 `*.workers.dev` | 스테이징 리소스 공유 | PR 확인 |
| staging | `hocade-staging.hocade.workers.dev` | 별도 D1·KV·DO 네임스페이스 | `develop` 머지 시 자동 배포. 출시 전 검증, 봇 부하 테스트 |
| production (`prod`) | `hocade.com` (`www.hocade.com`은 대시보드 Redirect Rule로 루트에 보냄, workers.dev 주소 `hocade-prod.hocade.workers.dev`도 유지) | 운영 리소스 | `prod` 브랜치에서 수동 실행으로 배포. 실서비스. 데모 페이지 제외 빌드 |

- `wrangler.jsonc`에는 `env.staging`과 `env.prod`가 있다. 루트 설정(이름 `hocade`)은 로컬 개발·테스트용이고 `--env` 없이 배포하지 않는다
- 비밀값(HMAC 키, OAuth 시크릿, Sentry DSN)은 `wrangler secret`으로 환경별 등록. 레포에 커밋 금지
- 비밀값 이름은 `wrangler.jsonc`의 `secrets.required`에 루트와 `env.staging`·`env.prod` **모두** 적는다 (환경에 상속되지 않고, `wrangler types`가 이 목록으로 `Env`를 만든다). 값은 로컬 `apps/server/.dev.vars`(커밋 안 함), 서버 테스트는 `vitest.config.ts`의 바인딩, E2E는 `playwright.config.ts`의 `wrangler dev --var`로 넣는다. Turnstile은 로컬·CI에서 Cloudflare가 공개한 "항상 통과" 테스트 키를 쓰고 (E2E의 방 생성은 실제 siteverify를 부르므로 네트워크가 필요하다, SPEC Q41), 사이트 키(공개값)는 GitHub 환경(`staging`·`prod`)별 변수 `TURNSTILE_SITE_KEY`를 빌드에 넘긴다 (`deploy.yml`, `deploy-production.yml`)
- 공개값(`vars`)도 환경에 상속되지 않아 세 곳에 모두 적는다. 지금은 `HIDDEN_GAMES` 하나다 — `manifest.status: "hidden"`인 게임을 로비 선택지·무작위 후보에 넣을지 (루트 `show`, staging·prod `hide`, ARCHITECTURE §5.1). 웹은 같은 일을 빌드 환경변수 `HOCADE_HIDDEN_GAMES`로 한다 (`next.config.ts`, 배포 워크플로가 `"false"`를 준다)
- 애드센스 스크립트는 웹 빌드 환경변수 `HOCADE_ADS`로 넣는다 (`next.config.ts`, 기본 끔). production 워크플로만 `"true"`, staging은 `"false"`. 스크립트가 `<head>`에 정적으로 박혀야 소유권 확인이 되므로 실행 중에 켜고 끄지 않는다 — 광고 노출 여부·빈도는 KV 원격 설정이 맡는다 (SPEC M6-14, ADR-32). `ads.txt`는 `apps/web/public/`에 있어 모든 환경에 나간다
- 요청 제한(`ratelimits`, Rate Limiting 바인딩)도 환경에 상속되지 않아 루트와 `env.staging`·`env.prod`에 모두 적는다. `namespace_id`는 계정 안에서 공유되므로 환경마다 다르게 둔다 (방 생성 로컬 1001·staging 2001·prod 3001, 방 조회 로컬 1002·staging 2002·prod 3002, `/ws` 접속 로컬 1003·staging 2003·prod 3003)

---

## 4. 빌드·배포 (CI/CD)

```mermaid
flowchart LR
  PR["PR 생성"] --> CI["GitHub Actions\nlint · typecheck · test"]
  CI --> Prev["preview 배포"]
  Main["develop 머지\n(CI 통과)"] --> Build["pnpm -r build\nnext build (export)"]
  Build --> Stg["staging 배포\nwrangler deploy --env staging"]
  Stg --> Health["헬스체크\n/api/health"]
  Health --> Promote["develop → prod 반영\n(push)"]
  Promote --> CI2["CI"]
  CI2 --> Approve["수동 실행\n(Run workflow, prod 브랜치)"]
  Approve --> Prod["production 배포\nHOCADE_DEV_PAGES=false\nwrangler deploy --env prod"]
  Prod --> Health2["헬스체크"]
```

- 브랜치 흐름: 작업 브랜치 → `develop`(staging) → `prod`(production). `prod`에는 staging에서 확인한 develop만 올리고 직접 커밋하지 않는다
- 워크플로: staging은 `.github/workflows/deploy.yml`로, `develop` push 커밋의 CI가 성공하면 `workflow_run`으로 자동 실행된다. production은 `deploy-production.yml`로, Actions 탭에서 `prod` 브랜치를 골라 **Run workflow**를 눌러야 실행된다 (`workflow_dispatch`, 버튼이 승인 역할). 비공개 레포 무료 플랜이라 GitHub 환경의 Required reviewers를 쓸 수 없어서다
- production 워크플로는 `prod` 브랜치가 아니거나 그 커밋의 CI가 성공하지 않았으면 배포하지 않는다. GitHub 환경 이름은 `prod`이고 배포 가능 브랜치를 `prod`로 제한한다
- D1 마이그레이션(M8)과 staging E2E 스모크는 해당 작업에서 이 흐름에 추가한다

| 단계 | 도구 |
|---|---|
| 패키지·태스크 | pnpm workspace (`pnpm -r build`) |
| 정적 빌드 | `next build` (`output: 'export'`) → `apps/web/out` |
| 서버 배포 | `wrangler deploy` (정적 자산 디렉터리를 같은 Worker에 연결) |
| DB 마이그레이션 | Drizzle Kit으로 SQL 생성 → `wrangler d1 migrations apply` |
| 테스트 | Vitest (코어·게임 계약), Playwright (E2E) |

### 배포 시 주의

- **DO 코드를 배포하면 진행 중인 WebSocket 연결이 끊긴다.** → 사용 피크(국내 점심 11:30~13:30, 저녁 술자리 시간) 피해서 배포. 클라이언트는 자동 재접속 + 서버는 DO Storage에서 방 상태 복구
- 프로토콜을 깨는 변경은 `PROTOCOL_VERSION` 증가 + 이전 버전 일정 기간 동시 지원
- DO 클래스 이름 변경·삭제는 마이그레이션(`migrations` 태그) 필요

---

## 5. 비용 모델

단가는 [RESEARCH.md §5](./RESEARCH.md) 기준.

| 항목 | 무료 플랜 | 유료 플랜 ($5/월) |
|---|---|---|
| Worker 요청 | 10만/일 | 1,000만/월 포함 |
| DO 요청 | 10만/일 | 100만/월 포함, 이후 $0.15/100만 |
| DO 실행 시간 | 13,000 GB-s/일 | 40만 GB-s/월 포함, 이후 $12.50/100만 GB-s |
| DO 저장소 (SQLite) 쓰기 | rows written 10만/일 (넘으면 쓰기 실패) | 5,000만/월 포함, 이후 $1/100만 행 |
| D1 | 5GB, 읽기 500만/일 | 읽기 250억/월 포함 |
| KV | 읽기 10만/일 | 읽기 1,000만/월 포함 |
| 정적 자산 | 무료 | 무료 |

비용을 줄이는 설계 (구현 시 지켜야 할 것):

1. **WebSocket Hibernation** 사용 — 로비·결과 화면처럼 메시지가 없는 동안은 실행 시간 과금 없음
2. **틱 타이머는 `playing` 페이즈에서만** — 로비에서 `setInterval` 금지 (DO가 잠들지 못함)
3. **B형 입력은 움직이는 동안만, 틱마다 하나씩 초당 20회** — 수신 메시지는 20:1로 요청 과금. 가만히 있으면 0 (ADR-23·ADR-27). 2026-11-28 지연을 줄이려고 묶음(초당 10회)을 없앴다 (SPEC M4-20): 메시지 수가 약 2배라 DAU 10만에서 월 약 +$27 → +$54로 추정
   - **lane(인내의 계단)은 가만히 있어도 초당 20회** (SPEC Q71). 걸음을 60Hz로 올리면서 3걸음씩 묶어 보내 메시지 수는 그대로다 (SPEC M5-52, ADR-35). 서버가 보내는 스냅샷은 요청으로 과금되지 않으므로 스냅샷 주기는 비용이 아니라 대역폭·모바일 수신 부담으로 정한다
4. 방이 비면 유예 후 정리 → DO 종료
5. A형 게임은 틱 없이 시드 + 답 제출만
6. **A형 답안은 2초마다 묶어 저장** (ADR-13, SPEC Q48) — Storage 쓰기 1회가 rows written 1행으로 과금되므로 답안마다 저장하지 않는다. 방당 라운드마다 최대 30회. DAU 10만에서 답안마다 저장하면 월 약 $220~490, 묶음 저장이면 월 약 $20으로 추정. **추정치이므로 실제 사용량을 확인해야 한다** (M7-13)

예상치 (RESEARCH 계산): DAU 1만 ≈ 월 $37, DAU 10만 ≈ 월 $375.

### B형(실시간) 1경기 실측 — local, 여의봉 1라운드 (M4-8)

> 여의봉과 측정 봇은 M5-48에서 지웠다. 아래는 B형 비용을 가늠하는 기록으로 남긴 값이고, 다음 B형 게임이 생기면 다시 잰다.

그때의 봇 클라이언트(`apps/server/scripts/bot.mjs`, 지금은 없음)로 `wrangler dev`에 붙어 잰 값이다. 봇은 **초당 4회** 방향을 바꾸고(사람이 바쁘게 조작할 때의 상한 어림값) 쉬지 않고 움직인다.

> **2026-11-27 다시 잰 값 (ADR-23 입력 줄, 12인)**: 플레이 51.4초, 클라이언트 → 서버 메시지 **6,074**건(사람당 초당 약 10회), 경기 1판 DO 요청 합계 6,103. 아래 표는 이전 방식(입력이 바뀔 때만 보냄)의 값이라 메시지 수가 약 2.5배 늘었다. 봇은 늘 움직이는 최악값이고, 사람은 가만히 있는 동안 보내지 않는다. 20:1 과금이면 DAU 10만(1인 하루 3판)에서 월 약 +$27로 추정 (실제 청구 방식은 staging 대시보드에서 확인, M7-4)

| | 4인 | 12인 |
|---|---|---|
| 플레이(틱이 돈) 시간 | 39.4초 | 51.6초 |
| WS 업그레이드 (DO 요청) | 4 | 12 |
| 클라이언트 → 서버 메시지 (DO 요청) | 634 | 2,474 |
| alarm + RoomHub (DO 요청) | 9 | 17 |
| **경기 1판 DO 요청 합계** | **647** | **2,503** |
| 받은 스냅샷 (1인당) | 755장 · 1.2 MB | 985장 · 4.6 MB |

- **DO 요청은 인원에 정비례한다**: 대략 `인원 × 입력 Hz × 플레이 초` + 인원 × 2. 틱(스냅샷 전송)은 **보내는 쪽이라 요청으로 과금되지 않는다**
- **DO 실행 시간**: 틱 타이머가 도는 동안 Hibernation에 들지 못하므로 ≈ 플레이 시간이다. 128MB 기준 `플레이 초 × 0.125 GB-s` (12인 51.6초 ≈ 6.4 GB-s)
- **GB-s는 추정이다.** 실측은 staging 배포 뒤 Cloudflare 대시보드에서 본다 (M7-4와 함께)
- **스냅샷이 크다**: 12인 한 장이 4.3KB라 1인당 1라운드에 약 5MB를 받는다. 좌표를 소수 2자리로 줄이면 21%, 씬이 안 읽는 내부 필드까지 빼면 40%가 준다 → **M4-12**. 판 전체 예측(ADR-24)으로 스냅샷에 사람마다 마지막 입력(`in`, 움직이는 사람만 약 30B)이 붙어 12인 기준 최대 약 0.4KB 늘었다 (받는 쪽이라 과금과 무관)

### 사용량 경보

- Cloudflare 결제 알림: 월 $50 / $200 / $500 단계 알림
- 일일 지표 대시보드: DO 요청 수, GB-s, 동시 방 수
- 비정상 급증 시 KV 플래그로 방 생성 일시 차단 (킬 스위치, SPEC M7-3)

### 킬 스위치 (방 생성 차단)

KV 바인딩 `FLAGS`의 `room_create` 키가 `"off"`면 `POST /api/rooms`가 503 `{error: "room_creation_paused"}`를 준다. 요청 제한·Turnstile·RoomHub보다 먼저 확인해 막힌 요청은 아무것도 부르지 않는다. 키가 없거나 다른 값이면 평소대로 만든다. 읽기는 60초 캐시라 켜고 끈 값은 **최대 1분 뒤** 반영된다. 웹은 기존 "방을 만들지 못했어요" 문구를 보여 준다.

- **막는 것**: 새 방 만들기뿐이다. 이미 있는 방의 입장·재접속·경기는 그대로 진행된다
- 네임스페이스: staging `staging-FLAGS`, prod `prod-FLAGS` (id는 `wrangler.jsonc`). 루트(로컬·테스트)는 시뮬레이션이라 id가 아무 값이나 된다
- 켜고 끄기는 사용자가 한다 ([cloudflare-safety.md](../.claude/rules/cloudflare-safety.md)):

```bash
# 차단
pnpm --filter @hocade/server exec wrangler kv key put room_create off --binding FLAGS --env prod --remote
# 해제 (되돌리기)
pnpm --filter @hocade/server exec wrangler kv key delete room_create --binding FLAGS --env prod --remote
# 지금 값 보기 (읽기)
pnpm --filter @hocade/server exec wrangler kv key get room_create --binding FLAGS --env prod --remote
```

---

## 6. 보안·남용 방지

| 위협 | 대응 |
|---|---|
| 방 생성 봇 | Turnstile + IP당 분당 10회 생성 제한 (Rate Limiting 바인딩, SPEC Q28) |
| 방 코드 추측 | 코드 31자 × 4자리(≈92만) + 방 정보 조회·티켓 발급 IP당 분당 60회 (성공·실패 모두 셈, SPEC Q34). 비공개 방은 6자리 옵션 |
| 위조 접속 | HMAC 서명 티켓, 60초 만료, 방 ID 바인딩. hello 없이 10초가 지나면 연결 종료 (SPEC Q77) |
| 접속 폭주 | `/ws` 업그레이드 IP당 분당 60회 (조회 제한과 따로 셈, SPEC Q75). RoomHub·GameRoom을 부르기 전에 막아 DO 요청이 과금되지 않는다. `CF-Connecting-IP`가 없는 요청(로컬·테스트만)은 세지 않는다 |
| 메시지 폭주 | 연결당 2초에 120개, 메시지 하나 8,192자. 넘으면 `badMessage` 후 연결 종료 (SPEC Q76, ARCHITECTURE §8) |
| 점수 조작 | 서버 권위 판정. 클라이언트 점수는 표시용 |
| 부적절한 닉네임 | 금칙어 필터 (언어별), 방장 강퇴 |
| 비밀값 유출 | `wrangler secret`, GitHub Actions OIDC/암호화 시크릿 |
| 개인정보 | 게스트는 DB 미저장, 회원 탈퇴 시 즉시 삭제, 로그에 IP 원문 장기 보관 안 함 |

---

## 7. 관측성·운영

| 항목 | 도구 | 보는 것 |
|---|---|---|
| 서버 로그 | Workers Logs | 오류, 방 생성·종료, 연결 끊김 사유 |
| 오류 추적 | Sentry (웹 + Worker) | 클라이언트 크래시, 게임 씬 예외 |
| 제품 지표 | Analytics Engine | 게임별 판수·완주율·평균 인원·이탈 라운드, 국가별 |
| 웹 성능 | Cloudflare Web Analytics | LCP, 방 입장까지 걸린 시간 |
| 가용성 | 외부 헬스체크 (`/api/health`) | 5분 간격 |
| 관리자 | 내부 페이지 (Cloudflare Access 보호) | 진행 중 방 수, 기능 플래그 변경 |

---

## 8. 모바일 앱 (Capacitor, M9)

| 항목 | 방식 |
|---|---|
| 빌드 | `apps/web/out`을 Capacitor `webDir`로 사용 → iOS/Android 프로젝트 생성 |
| API 주소 | 앱은 로컬 파일에서 실행되므로 API·WS는 절대 주소(`https://hocade.com`) 사용, CORS 허용 |
| 업데이트 | 스토어 심사 대기 → 서버의 `minBuild`로 강제 업데이트 안내 |
| 광고 | AdMob (Capacitor 플러그인), 라운드 사이 전면 광고 |
| 로그인 | Apple 로그인 필수, 딥링크로 OAuth 복귀 |
| 초대 링크 | Universal Links / App Links → 앱 설치 시 앱으로, 아니면 웹으로 |
| CI | Fastlane 또는 EAS 대신 GitHub Actions macOS 러너 (검토) |

---

## 9. 외부 서비스

| 서비스 | 용도 | 단계 |
|---|---|---|
| Cloudflare | 전 인프라, 도메인 DNS | M0 |
| GitHub + Actions | 코드, CI/CD | M0 |
| Sentry | 오류 추적 | M7 |
| Google AdSense + H5 Games Ads | 웹 광고, 라운드 사이 `adBreak()` | M6 |
| Kakao AdFit | 국내 보조 광고 | M6 |
| CMP (Google 인증 CMP) | EEA·영국 동의 | M6 |
| Google / Apple / Kakao OAuth | 회원 로그인 | M8 (웹 출시 이후) |
| Google Search Console, 네이버 서치어드바이저 | SEO | M6 |
| AdMob, App Store Connect, Google Play Console | 앱 | M9 |

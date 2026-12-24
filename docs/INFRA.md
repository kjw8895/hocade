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
| **D1** | 판 기록(게스트, M7-21), 오늘의 도전 일정·기록(M10-9), 이후 회원·소셜 계정·세션·최고 기록·꾸미기·고정 방·랭킹 | Drizzle. 판 기록부터 도입(ADR-45), 회원은 Better Auth(M8) |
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
- 첫 접속 때 `locationHint`로 지역을 준다 (`apps/server/region.ts`, SPEC M4-18): 한국·일본·대만 등 `apac-ne`, 그 밖의 아시아 `apac`, 유럽 `weur`, 북미 서부·동부 `wnam`·`enam` 등. 힌트 없이는 한국에서 연 방이 왕복 144ms였다 (2026-11-28 staging: 엣지까지 38ms, 엣지 → DO 약 106ms). 한국 접속은 서울(ICN)이 아니라 통신사에 따라 해외 엣지로 들어간다: 2026-11-28 측정 망은 도쿄·오사카·홍콩, 2026-12-15 사무실 KT 회선은 **LAX**(TCP 연결 약 140ms, 방 WebSocket 왕복 256ms. 같은 회선에서 1.1.1.1은 ICN). 무료 요금제 IP 대역의 경로 문제로 알려져 있다 (SPEC Q143·Q144). 힌트 안에서 어느 데이터센터에 둘지는 Cloudflare가 고른다 — 힌트를 준 뒤 한국에서 연 방 3개의 경기 중 왕복은 104·51·42ms(평균 65ms)로 방마다 달랐다 (2026-11-28 staging)
- 국가가 다른 사람끼리 한 방이면 먼 쪽은 지연이 커진다. 실시간형 게임은 보간·예측으로 완화.

---

## 2. 요청 라우팅

| 경로 | 처리 | 캐시 |
|---|---|---|
| `/` | Worker(`run_worker_first`) → 쿠키 `hocade_lang` → `Accept-Language` 순으로 `/ko`·`/en`에 302. 둘 다 없으면 `/en`에 302, 링크 미리보기 봇(User-Agent)에만 Static Assets의 `/`(브라우저에서 보내는 빈 페이지) (ARCHITECTURE §11.4, SPEC M10-16·M10-50) | 302는 캐시 안 함 (`no-store`, `Vary: Cookie, Accept-Language, User-Agent`) |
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
| `/ads.txt`, `/sitemap.xml`, `/robots.txt` | Static Assets (sitemap·robots는 빌드 때 `app/sitemap.ts`·`app/robots.ts`로 만든다). 운영 `/robots.txt`는 우리 파일 그대로 나온다(모두 허용 + `Sitemap:` 줄, 2026-12-02 확인). 배포 전인 2026-12-01에는 Cloudflare 관리형 content signals 주석만 돌려줬다 | |

---

## 3. 환경

| 환경 | 도메인 | 리소스 | 용도 |
|---|---|---|---|
| local | `localhost:8787` | `wrangler dev` (DO·D1·KV 로컬 시뮬레이션) + `next dev` | 개발 |
| preview | PR별 `*.workers.dev` | 스테이징 리소스 공유 | PR 확인 |
| staging | `hocade-staging.hocade.workers.dev` | 별도 D1·KV·DO 네임스페이스 | `develop` 머지 시 자동 배포. 출시 전 검증, 봇 부하 테스트 |
| production (`prod`) | `hocade.com` (`www.hocade.com`은 DNS `AAAA www 100::`(Proxied) + Redirect Rule "www.hocade.com -> hocade.com"(`http.host eq "www.hocade.com"` → `concat("https://hocade.com", http.request.uri.path)`, 301, 쿼리 유지)로 루트에 보냄. 2026-12-02에 둘 다 없어 www가 접속되지 않던 것을 만들었다. `http://`는 SSL/TLS → Edge Certificates의 **Always Use HTTPS**(2026-12-02 켬)로 `https://` 같은 경로에 301, workers.dev 주소 `hocade-prod.hocade.workers.dev`도 유지) | 운영 리소스 | `prod` 브랜치에서 수동 실행으로 배포. 실서비스. 데모 페이지 제외 빌드 |

- `wrangler.jsonc`에는 `env.staging`과 `env.prod`가 있다. 루트 설정(이름 `hocade`)은 로컬 개발·테스트용이고 `--env` 없이 배포하지 않는다
- 비밀값(HMAC 키, OAuth 시크릿, Sentry DSN)은 `wrangler secret`으로 환경별 등록. 레포에 커밋 금지
- 비밀값 이름은 `wrangler.jsonc`의 `secrets.required`에 루트와 `env.staging`·`env.prod` **모두** 적는다 (환경에 상속되지 않고, `wrangler types`가 이 목록으로 `Env`를 만든다). 값은 로컬 `apps/server/.dev.vars`(커밋 안 함), 서버 테스트는 `vitest.config.ts`의 바인딩, E2E는 `playwright.config.ts`의 `wrangler dev --var`로 넣는다. Turnstile은 로컬·CI에서 Cloudflare가 공개한 "항상 통과" 테스트 키를 쓰고 (E2E의 방 생성은 실제 siteverify를 부르므로 네트워크가 필요하다, SPEC Q41), 사이트 키(공개값)는 GitHub 환경(`staging`·`prod`)별 변수 `TURNSTILE_SITE_KEY`를 빌드에 넘긴다 (`deploy.yml`, `deploy-production.yml`)
- 공개값(`vars`)도 환경에 상속되지 않아, 더하면 세 곳에 모두 적는다. 지금은 없다 (게임 숨김 `HIDDEN_GAMES`·`HOCADE_HIDDEN_GAMES`는 SPEC M10-49에서 매니페스트 `modes`로 바꾸며 없앴다, ARCHITECTURE §5.1)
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
- **D1 마이그레이션은 배포 전에 사용자가 직접 적용한다** (워크플로에 넣지 않았다, cloudflare-safety). 표가 없으면 판 기록 쓰기만 실패하고(로그) 경기는 진행된다
  ```bash
  pnpm --filter @hocade/server exec wrangler d1 migrations apply hocade-staging --remote --env staging
  pnpm --filter @hocade/server exec wrangler d1 migrations apply hocade-prod --remote --env prod
  ```
  표를 바꿀 때는 `apps/server/db/schema.ts`를 고치고 `pnpm --filter @hocade/server db:generate`로 SQL을 만든다. 로컬은 `db:migrate:local`(E2E webServer가 먼저 돌린다)
- staging E2E 스모크는 해당 작업에서 이 흐름에 추가한다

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
| D1 | 저장 5GB, 읽은 행 500만/일, 쓴 행 10만/일 | 읽은 행 250억/월(이후 $0.001/100만), 쓴 행 5,000만/월(이후 $1/100만, 인덱스 갱신 포함), 저장 5GB(이후 $0.75/GB-월). 판 기록은 4명 3라운드 한 판에 약 20~25행 쓰기 |
| KV | 읽기 10만/일 | 읽기 1,000만/월 포함 |
| 정적 자산 | 무료 | 무료 |

비용을 줄이는 설계 (구현 시 지켜야 할 것):

1. **WebSocket Hibernation** 사용 — 로비·결과 화면처럼 메시지가 없는 동안은 실행 시간 과금 없음
2. **틱 타이머는 `playing` 페이즈에서만** — 로비에서 `setInterval` 금지 (DO가 잠들지 못함)
3. **한 무대형 입력은 움직이는 동안만, 틱마다 하나씩 초당 20회** — 수신 메시지는 20:1로 요청 과금. 가만히 있으면 0 (ADR-23·ADR-27). 2026-11-28 지연을 줄이려고 묶음(초당 10회)을 없앴다 (SPEC M4-20): 메시지 수가 약 2배라 DAU 10만에서 월 약 +$27 → +$54로 추정
   - **lane(인내의 계단)은 가만히 있어도 초당 20회** (SPEC Q71). 걸음을 60Hz로 올리면서 3걸음씩 묶어 보내 메시지 수는 그대로다 (SPEC M5-52, ADR-35). 서버가 보내는 스냅샷은 요청으로 과금되지 않으므로 스냅샷 주기는 비용이 아니라 대역폭·모바일 수신 부담으로 정한다
   - **판형 공유 판(땅따먹기)은 누를 때마다 `answer` 하나** (SPEC M5-85, ADR-48). 연타를 막지 않으므로 누르는 속도만큼 온다 (사람당 초당 수 회). 서버가 보내는 `board` 메시지는 50ms 묶음이라 사람 수가 늘어도 방당 초당 최대 20회이고, 요청 과금이 아니다
4. 방이 비면 유예 후 정리 → DO 종료
5. 문제 풀이형 게임은 틱 없이 시드 + 답 제출만
6. **문제 풀이형 답안은 2초마다 묶어 저장** (ADR-13, SPEC Q48) — Storage 쓰기 1회가 rows written 1행으로 과금되므로 답안마다 저장하지 않는다. 방당 라운드마다 최대 30회. DAU 10만에서 답안마다 저장하면 월 약 $220~490, 묶음 저장이면 월 약 $20으로 추정. **추정치이므로 실제 사용량을 확인해야 한다** (M7-13)

예상치 (RESEARCH 계산): DAU 1만 ≈ 월 $37, DAU 10만 ≈ 월 $375.

### 한 무대형(실시간) 1경기 실측 — local, 여의봉 1라운드 (M4-8)

> 여의봉과 측정 봇은 M5-48에서 지웠다. 아래는 한 무대형 비용을 가늠하는 기록으로 남긴 값이고, 다음 한 무대형 게임이 생기면 다시 잰다.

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

### 이용 통계 데이터셋 (SPEC M7-2)

바인딩 `METRICS`(`wrangler.jsonc` `analytics_engine_datasets`). 데이터셋은 환경마다 따로다: 로컬 `hocade_local`, staging `hocade_staging`, 운영 `hocade_prod`. 첫 쓰기 때 생기고 **3개월 보관**한다 (Cloudflare 제한, 개인정보처리방침 2절). 쓰는 곳은 `apps/server/metrics.ts` 한 곳이고, 이 표와 칸 배치가 같아야 한다 (`test/metrics.test.ts`).

처음 배포하기 전에 계정에서 Analytics Engine을 켜야 한다 (대시보드 Workers & Pages → Analytics Engine). 꺼져 있으면 `wrangler deploy`가 code 10089로 실패한다 (2026-12-02 staging 배포에서 겪음). 계정 단위라 한 번 켜면 staging·prod 모두 된다.

| 사건 (`index1` = `blob1`) | 남기는 곳 | `blob2` | `blob3` | `blob4` | `blob5` | `double1` | `double2` |
|---|---|---|---|---|---|---|---|
| `room_create` | 방 만들기 성공 (`index.ts`) | 나라 (`request.cf.country`, 없으면 `XX`) | 언어 (`ko`·`en`, 판단 못 하면 `unknown`) | 엣지 (`request.cf.colo`, 없으면 빈 값) | | 1 | |
| `match_start` | 방장이 시작 (`match.ts` control) | 엣지 종류 (자리 있는 사람들의 `request.cf.colo`, 정렬·중복 제거, 예: `HKG,LAX`) | | | 판 ID | 인원 | 라운드 수 |
| `round_end` | 라운드 결과 (`match.ts` enterRoundResult, 순위가 빈 라운드 제외) | 게임 id | 난이도 | | 판 ID | 순위표 인원 | 라운드 번호 |
| `match_end` | 최종 결과 (`match.ts` enterFinal) | | | | 판 ID | 인원 | 순위가 있는 라운드 수 |
| `seat_left` | 자리 빠짐 (`lobby.ts` removeSeat) | 페이즈 | 이유 (`grace`·`kick`·`leave`) | 게임 id (로비면 빈 값) | 판 ID (로비면 빈 값) | 1 | 라운드 번호 (로비면 0) |

- **판 ID** (SPEC M7-20): 경기를 시작할 때 서버가 만드는 `시작 시각(UTC yyyyMMddHHmmss)-무작위 6자` (예: `20261202045701-Xk3f9a`, `match.ts` newMatchId). 다시하기는 새 경기라 새 ID다. 한 경기의 사건을 `blob5`로 묶어 볼 수 있다. 방 코드·사람과 연결되지 않는 값이다. 판 ID를 넣기 전에 시작한 경기(배포 전 저장분)는 빈 값

- **엣지** (SPEC M7-25): 요청을 받은 Cloudflare 데이터센터 코드(공항 세 글자, 예: `ICN`·`LAX`). 한국 통신사에 따라 해외 엣지로 들어가는 경로 문제(§1)와 방 DO 지역 판단(Q143·Q144)에 쓴다. `room_create`는 방 만들기 요청의 엣지라, 방 DO 위치를 정하는 첫 WebSocket 접속의 엣지와 다를 수 있다. 사람별 엣지는 웹소켓 접속 요청에서 방 상태 `clients`에 둔다 (`device.ts`)
- 게스트 ID·IP·닉네임·방 코드는 넣지 않는다 (판 ID는 무작위 값이라 해당하지 않는다)
- 쓰기 실패는 무시한다. 통계 때문에 방 진행이 멈추지 않게 한다
- 집계는 표본 추출을 고려해 `count()` 대신 `SUM(_sample_interval)`로 센다

조회는 SQL API로 한다. 토큰은 **Account Analytics 읽기** 권한으로 사용자가 발급한다 (읽기라 cloudflare-safety의 실행 금지 대상이 아니다).

```bash
curl "https://api.cloudflare.com/client/v4/accounts/$ACCOUNT_ID/analytics_engine/sql" \
  -H "Authorization: Bearer $API_TOKEN" \
  --data "SELECT blob2 AS game, SUM(_sample_interval) AS rounds, SUM(_sample_interval * double1) / SUM(_sample_interval) AS avg_players FROM hocade_staging WHERE index1 = 'round_end' AND timestamp > NOW() - INTERVAL '7' DAY GROUP BY game ORDER BY rounds DESC"
```

| 보고 싶은 것 | 쿼리 (`FROM`은 환경의 데이터셋) |
|---|---|
| 게임별 판 수·평균 인원 | 위 예시 |
| 완주율 | `SELECT index1, SUM(_sample_interval) AS n FROM hocade_prod WHERE index1 IN ('match_start', 'match_end') AND timestamp > NOW() - INTERVAL '7' DAY GROUP BY index1` → `match_end ÷ match_start` |
| 나라·언어별 방 수 | `SELECT blob2 AS country, blob3 AS lang, SUM(_sample_interval) AS rooms FROM hocade_prod WHERE index1 = 'room_create' AND timestamp > NOW() - INTERVAL '7' DAY GROUP BY country, lang ORDER BY rooms DESC` |
| 한 판씩 (판 ID) | `SELECT blob5 AS match, timestamp, index1 AS event, blob2 AS game, double1 AS players, double2 AS round FROM hocade_prod WHERE blob5 != '' AND timestamp > NOW() - INTERVAL '1' DAY ORDER BY match, timestamp` |
| 엣지별 방 수 | `SELECT blob4 AS colo, SUM(_sample_interval) AS rooms FROM hocade_prod WHERE index1 = 'room_create' AND timestamp > NOW() - INTERVAL '7' DAY GROUP BY colo ORDER BY rooms DESC` |
| 엣지가 섞인 경기 (Q143) | `SELECT blob2 AS colos, SUM(_sample_interval) AS matches FROM hocade_prod WHERE index1 = 'match_start' AND double1 >= 2 AND timestamp > NOW() - INTERVAL '7' DAY GROUP BY colos ORDER BY matches DESC` → `colos`에 `,`가 있는 줄의 합 ÷ 전체 |
| 이탈 라운드 | `SELECT blob4 AS game, double2 AS round, blob3 AS reason, SUM(_sample_interval) AS n FROM hocade_prod WHERE index1 = 'seat_left' AND blob2 != 'lobby' GROUP BY game, round, reason ORDER BY n DESC` |

### 판 기록 (D1, SPEC M7-21)

바인딩 `DB`. 데이터베이스는 환경마다 따로다: 로컬 `hocade-local`(`.wrangler/state`), staging `hocade-staging`, 운영 `hocade-prod`. 표·쓰는 때는 ARCHITECTURE §10. **보관 90일**: 하루 한 번(18:00 UTC = 한국 새벽 3시, `triggers.crons`) `index.ts` `scheduled`가 `started_at`이 90일 지난 판과 하위 행을 지운다 (개인정보처리방침 2절).

조회는 `SELECT`라 읽기다 (cloudflare-safety 허용):

```bash
pnpm --filter @hocade/server exec wrangler d1 execute hocade-prod --remote --env prod --command "<SQL>"
```

시각은 ms 정수(UTC)라 `/1000`과 `'unixepoch'`로 바꾸고, 한국 날짜로 보려면 `'+9 hours'`를 더한다. 아래는 자주 보는 것만 줄였고, 하루 참가자 목록·방별 연속 판·게임별 지정·무작위 비율 같은 집계 샘플은 [QUERIES.md](QUERIES.md)에 있다.

| 보고 싶은 것 | SQL |
|---|---|
| 하루 순 이용자·판 수 (한국 날짜) | `SELECT date(m.started_at/1000,'unixepoch','+9 hours') AS day, COUNT(DISTINCT p.player_ref) AS players, COUNT(DISTINCT m.id) AS matches FROM matches m JOIN match_players p ON p.match_id = m.id GROUP BY day ORDER BY day DESC` |
| 사람별 판 수 (닉네임은 판마다 다를 수 있어 가장 최근 것) | `SELECT player_ref, (SELECT p2.nickname FROM match_players p2 JOIN matches m2 ON m2.id = p2.match_id WHERE p2.player_ref = p.player_ref ORDER BY m2.started_at DESC LIMIT 1) AS nickname, COUNT(*) AS matches FROM match_players p GROUP BY player_ref ORDER BY matches DESC LIMIT 50` |
| 사람별 게임 (라운드 수) | `SELECT p.player_ref, r.game_id, COUNT(*) AS rounds FROM match_players p JOIN match_rounds r ON r.match_id = p.match_id GROUP BY p.player_ref, r.game_id ORDER BY p.player_ref, rounds DESC` |
| 판 상태 (끝나지 않은 판 구분) | `SELECT CASE WHEN status = 'playing' AND started_at < (unixepoch() - 3600) * 1000 THEN 'unfinished' ELSE status END AS state, COUNT(*) FROM matches GROUP BY state` |
| 기기·앱 안 브라우저 | `SELECT device, in_app, COUNT(*) AS n FROM match_players GROUP BY device, in_app` |
| 나라별 이용자·참가 수 (`XX`는 나라를 모름, M7-22 전 행 포함) | `SELECT country, COUNT(DISTINCT player_ref) AS players, COUNT(*) AS entries FROM match_players GROUP BY country ORDER BY players DESC` |
| 끝까지 한 비율 | `SELECT end_reason, COUNT(*) FROM match_players GROUP BY end_reason` |
| 많이 뺀 게임 | `SELECT game_id, COUNT(*) AS n FROM match_excluded GROUP BY game_id ORDER BY n DESC` |
| 직접 지정·무작위 게임 | `SELECT game_id, source, COUNT(*) AS n FROM match_rounds GROUP BY game_id, source ORDER BY n DESC` |

읽을 때 알아 둘 것 (ARCHITECTURE §10):

- **시작 1시간이 지난 `playing`은 끝나지 않은 판**이다. 쓰기를 재시도하지 않아서, 배포 순간이나 D1 오류로 `finish`·`abandon`을 잃으면 `playing`으로 남는다. 고쳐 쓰지 않고 위 "판 상태"처럼 조회할 때 구분한다 (한 판은 최대 5라운드라 15분 안쪽)
- `end_reason`은 `finished`·`grace`만 나온다 (경기 중에는 강퇴·나가기가 없다). `grace`의 `left_at`은 실제로 끊긴 시각보다 30초 늦다
- **start가 실패하면** 그 판은 통째로 남지 않는다. 뒤따르는 UPDATE는 0행으로 조용히 끝나고, `match_rounds` INSERT는 외래키 오류로 실패해 라운드마다 `matchLog failed round <판 ID>` 로그가 찍힌다. 판 하나가 빠진 것이고 경기는 정상이다
- 표를 만들기 전에 배포하면 모든 쓰기가 `no such table`로 실패한다. 마이그레이션을 먼저 적용한다 (§4)

**삭제 요청** (개인정보처리방침의 열람·삭제 요청): 이용자는 자기 게스트 ID를 모르므로 닉네임과 경기한 날짜·시각으로 찾는다. `SELECT p.match_id, p.player_ref, p.nickname, m.started_at FROM match_players p JOIN matches m ON m.id = p.match_id WHERE p.nickname = '<닉네임>'`로 `player_ref`를 확인하고, 본인 판이 맞는지 확인한 뒤 아래 두 줄을 실행한다. 게스트 ID는 `match_players.player_ref`와 `matches.host_ref` 두 곳에 있다. D1 쓰기이므로 원격 실행은 사용자가 한다 (cloudflare-safety)

- `DELETE FROM match_players WHERE player_ref = '<게스트 ID>'`
- `UPDATE matches SET host_ref = '' WHERE host_ref = '<게스트 ID>'`
- 확인: `SELECT (SELECT COUNT(*) FROM match_players WHERE player_ref = '<게스트 ID>') + (SELECT COUNT(*) FROM matches WHERE host_ref = '<게스트 ID>') AS left_rows`가 0

### 오늘의 도전 (D1, SPEC M10-9)

표 `daily_challenges`(날짜 → 게임·시드)·`daily_records`(날짜·게스트별 첫 시작 판)는 ARCHITECTURE §10.1. 마이그레이션 `apps/server/drizzle/0002_daily_challenge.sql`. 표가 없으면 `/api/daily*`가 500이고 홈 섹션은 숨는다 (방·경기는 영향 없음).

- **요청 제한**: `DAILY_LIMITER` 시작·완주 IP당 분당 30회 (SPEC Q129), 네임스페이스 local 1004·staging 2004·prod 3004
- **조회 캐시**: `GET /api/daily` 응답을 Cache API(`caches.default`)에 60초 둔다. 데이터센터마다 따로이고, 새 기록이 3위 안이면 그 데이터센터 캐시만 지운다. 캐시가 실제로 맞는지는 배포 뒤 같은 주소를 두 번 불러 D1 읽기 행 수(대시보드)로 확인한다
- **보관**: 기록 90일 (판 기록과 같은 크론). 일정은 지우지 않는다

| 보고 싶은 것 | SQL |
|---|---|
| 날짜별 게임·시작·완주 | `SELECT c.date, c.game_id, COUNT(r.player_ref) AS started, COUNT(r.time_ms) AS finished FROM daily_challenges c LEFT JOIN daily_records r ON r.date = c.date GROUP BY c.date ORDER BY c.date DESC` |
| 그날 순위 | `SELECT nickname, time_ms, finished_at FROM daily_records WHERE date = '<YYYY-MM-DD>' AND time_ms IS NOT NULL ORDER BY time_ms, finished_at LIMIT 20` |

특정 날의 게임·시드를 미리 정하려면 그날 첫 요청 전에 행을 넣는다 (D1 쓰기라 사용자가 실행): `INSERT INTO daily_challenges (date, game_id, seed, created_at) VALUES ('<YYYY-MM-DD>', '<게임 id>', <시드>, <ms>)`. 이미 정해진 날을 바꾸면 그날 먼저 시작한 사람과 판이 달라진다.

**삭제 요청**: 판 기록과 같이 닉네임으로 `SELECT date, player_ref, nickname FROM daily_records WHERE nickname = '<닉네임>'`을 찾고 `DELETE FROM daily_records WHERE player_ref = '<게스트 ID>'` (사용자가 실행).

---

## 8. 모바일 앱 (Capacitor, M9)

| 항목 | 방식 |
|---|---|
| 빌드 | `apps/web/out`을 Capacitor `webDir`로 사용 → iOS/Android 프로젝트 생성 |
| API 주소 | 앱은 로컬 파일에서 실행되므로 API·WS는 절대 주소(`https://hocade.com`) 사용, CORS 허용 |
| 업데이트 | 스토어 심사 대기 → 서버의 `minBuild`로 강제 업데이트 안내 |
| 광고 | AdMob (Capacitor 플러그인), 웹과 같은 지점(로비 입장·경기 끝)의 전면 광고 (SPEC Q63) |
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
| Google AdSense + H5 Games Ads | 웹 광고. 전면(`adBreak()`)은 로비 입장·경기 끝 (SPEC Q63). H5 Games Ads는 따로 신청 | M6 |
| CMP (Google 인증 CMP) | EEA·영국 동의 | M6 |
| Google / Apple / Kakao OAuth | 회원 로그인 | M8 (웹 출시 이후) |
| Google Search Console, Bing Webmaster Tools, 네이버 서치어드바이저 | 검색 등록 (§10, SPEC Q81) | M6 |
| AdMob, App Store Connect, Google Play Console | 앱 | M9 |

---

## 10. 검색 엔진 등록 (영어권·한국 타겟)

1차 타겟은 영어권과 한국이다 (SPEC Q81). 작업은 SPEC M6-6(색인 준비)·M6-18(등록)·M7-19(출시 4주 뒤 점검). 계정·DNS 작업은 사용자가 한다.

### 등록할 검색 엔진

| 검색 엔진 | 등록 | 이유 |
|---|---|---|
| Google | **Search Console** | 영어권 검색 대부분 |
| Bing | **Bing Webmaster Tools** (Search Console에서 가져오기) | Bing 색인을 Yahoo·DuckDuckGo·Ecosia가 쓰고 AI 검색(Copilot 등)도 기댄다. 가져오기로 몇 분이면 끝난다 |
| 네이버 | **네이버 서치어드바이저** | 국내 검색 점유율 1위. DNS 확인을 받지 않아 소유확인 메타 태그를 레이아웃에 넣는다 (M6-18) |
| 다음 | 선택 | 점유율이 작다. 등록이 몇 분이면 끝나 여유가 있을 때 한다 |
| IndexNow | 하지 않음 | 색인 페이지가 수십 장이고 자주 바뀌지 않아 sitemap으로 충분하다. 쓰려면 배포 워크플로에 외부 호출을 넣어야 한다 |

Search Console의 국가 타겟 설정은 없어졌다(2022). 언어·지역 신호는 **각 언어 페이지 자체와 hreflang**으로만 준다.

### 색인할 주소와 막을 주소

| 주소 | 색인 | 방법 |
|---|---|---|
| `/en`, `/ko`, `/[lang]/games`, `/[lang]/daily`, `/[lang]/games/<id>`, `/[lang]/for/<용도>`, `/[lang]/about`, `/[lang]/privacy`, `/[lang]/terms` | **함** | sitemap에 싣는다 (언어 2 × (홈 + 목록 + 오늘의 도전 + 공개 게임 수 + 용도 페이지 수 + 서비스 소개 + 정책 2), `app/sitemap.ts`. 목록은 `lib/seo.ts`의 `indexedPaths`). canonical은 `https://hocade.com`의 같은 주소, hreflang ko·en·x-default(`/en`), OG·Twitter 카드 (`lib/seo.ts`의 `pageMetadata`) |
| `/` | sitemap에 넣지 않음 | Worker가 쿠키·`Accept-Language`로 `/ko`·`/en`에 302 (SPEC M10-16). 언어를 알 수 없는 요청(검색·광고 크롤러 포함)은 `/en`에 302, 링크 미리보기 봇에만 브라우저에서 보내는 빈 페이지 (SPEC M10-50). hreflang으로 `/en`을 x-default로 알린다. 공유 미리보기(OG)는 그 빈 페이지에 있고 두 언어를 함께 적는다 |
| 방 `/K7QM`, `room.html` | 안 함 | Worker가 `X-Robots-Tag: noindex` (§2), 페이지 메타 noindex. 초대 링크 미리보기(OG)는 있다 — 언어가 없어 두 언어를 함께 적는다 (SPEC M10-1) |
| 데모 `/dev/*` | 안 함 | production 빌드에 없다 |
| staging·preview·prod의 `*.workers.dev` | 안 함 | `apps/web/public/_headers`의 `https://:version.:subdomain.workers.dev/*` 규칙이 정적 응답에 `X-Robots-Tag: noindex`를 단다 (Worker가 만드는 응답에는 붙지 않는다). prod workers.dev는 canonical도 `hocade.com`을 가리킨다 (M6-6) |
| `www.hocade.com` | — | http·https 모두 루트의 같은 경로로 301 (§3 production 줄) |

### 순서

| 단계 | 언제 | 누가 | 할 일 |
|---|---|---|---|
| 1. 소유권 확인 | 지금 해도 된다 (애드센스 심사와 무관) | 사용자 | Search Console에 **도메인 속성** `hocade.com`을 추가하고, 안내된 TXT 레코드를 Cloudflare DNS에 넣어 확인한다. 도메인 속성은 `www`·`http`까지 한 번에 본다 **완료 (2026-12-01)**: Cloudflare 자동 확인(Domain Connect — 그 한 번만 허락하고 이후 변경 권한은 주지 않는다)으로 루트에 `google-site-verification=…` TXT 레코드가 들어갔다. 지우면 확인이 풀린다 |
| 2. 색인 준비 | M6-6 | Claude 구현, 사용자 production 배포 | sitemap·robots·canonical·hreflang·OG·staging noindex. 배포 뒤 `https://hocade.com/sitemap.xml`·`/robots.txt` 응답 확인 |
| 3. Google 등록 | M6-18 (2단계 배포 뒤) | 사용자 | Search Console에 sitemap 제출 → `/en`·`/en/games`·게임 상세를 URL 검사해 canonical·hreflang 인식 확인 → 색인 생성 요청 **sitemap 제출 완료 (2026-12-02)**: `https://hocade.com/sitemap.xml` 상태 "성공", 발견된 페이지 42(sitemap 주소 수와 같다). URL 검사에서 `/en`·`/ko`·`/en/games`·게임 상세·용도 페이지가 이미 색인돼 있어(2026-12-01 크롤링, 표준 URL은 `hocade.com` 주소 그대로) 색인 요청은 하지 않았다 |
| 4. Bing·네이버 등록 | M6-18 | 사용자 (네이버 메타 태그는 Claude가 넣고 사용자가 배포) | Bing Webmaster Tools에서 "Google Search Console에서 가져오기" → sitemap 상태 확인. 네이버 서치어드바이저에서 사이트 추가 → 받은 메타 태그 값을 전달 → 배포 뒤 소유확인 → sitemap 제출 → 수집 현황 확인 **Bing 완료 (2026-12-01)**: Search Console 가져오기는 "사이트를 찾지 못했다"고 나왔지만 `hocade.com`은 이미 등록돼 있었고 대시보드가 열린다("데이터 처리 중, 최대 48시간"). sitemap은 2026-12-02 제출했다(상태 Processing, 발견 URL 수는 처리 뒤 확인). **네이버 (2026-12-02)**: 소유확인 태그(`lib/seo.ts`의 `SITE_VERIFICATION`)를 두 루트 레이아웃에 넣었다. `/`는 `Accept-Language`가 없으면 정적 `/`를 주므로 `/`·`/ko`·`/en` 모두에 태그가 있다. 2026-12-02 production 배포 뒤 소유확인 완료, sitemap 제출, `/ko`·`/ko/games` 수집 요청, 검증 → robots.txt에서 `/ko` "수집 허용". 수집 현황 확인이 남았다. 네이버 서치어드바이저는 Claude in Chrome 안전 제한으로 열리지 않아 사용자가 직접 한다 |
| 5. 오픈 | M7-11 | 사용자 | 영어권 런칭 채널(Product Hunt, Reddit r/WebGames, Show HN)과 국내 커뮤니티에 올려 외부 링크를 만든다 (RESEARCH §7) |
| 6. 점검 | M7-19 (출시 4주 뒤) | 사용자가 수치 전달, Claude 정리 | 아래 지표를 기록하고 고칠 거리를 새 작업으로 올린다 |

### 언어별 페이지 점검 (M6-6·M6-13과 함께)

- `/en` 페이지의 `<html lang="en">`, title·description이 원어민이 읽기에 자연스러운가 (M6-13 영어 검수)
- `/en` title·description에 영어 키워드를 넣는다 (RESEARCH §7: "online party games with friends", "multiplayer browser game no download", "games to play with coworkers")
- `/ko` title·description에 한국어 키워드를 넣는다 (RESEARCH §7: "친구랑 하는 웹게임", "단체 게임 사이트")
- 광고 자리 크기를 미리 잡아 Core Web Vitals(CLS)를 지킨다 (M6-8)
- OG 이미지가 있어 공유 링크에 미리보기가 뜬다 (M6-6)

### 점검 지표 (M7-19)

| 지표 | 어디서 | 볼 것 |
|---|---|---|
| 색인된 페이지 / 제출한 페이지 | Search Console 페이지 색인, Bing 사이트 탐색기 | 빠진 페이지와 이유 |
| 국가별 노출·클릭 | Search Console 실적(국가) | 미국·영국·캐나다·호주·인도 등 영어권과 한국 비중 |
| 상위 검색어·클릭률 | Search Console 실적(검색어) | 노출은 많은데 클릭률이 낮은 페이지의 title·description |
| Core Web Vitals | Search Console 경험 | 광고를 붙인 뒤 CLS가 나빠졌는가 |
| 네이버 수집·노출 | 네이버 서치어드바이저 수집 현황·검색 노출 | 수집된 `/ko` 페이지 수, 노출·클릭 |
| 광고 수익 | 애드센스 보고서(광고 단위별, 국가별) | 자리별 수익, `adBreak` 노출 수, 영어권·한국 단가 |

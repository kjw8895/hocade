# Cloudflare 안전 규칙

이 프로젝트는 서버·DB·설정이 모두 Cloudflare에 있고, `wrangler` 명령 하나로 운영 리소스를 바로 바꿀 수 있다. 자동 방어선이 거의 없으므로 **원격 리소스를 건드리는 행위 자체를 좁힌다.**

## 대상

| 환경 | 성격 | 이 규칙 적용 |
|---|---|---|
| local (`wrangler dev`, 로컬 D1·KV·DO, `--local`) | 언제든 지우고 다시 만드는 개발용 | **예외: 자유롭게 실행** |
| preview (PR별 `*.workers.dev`) | staging 리소스를 공유 | **적용** |
| staging | 출시 전 검증용 | **적용** |
| production | 실서비스 | **적용** |

## 직접 실행하지 않는 것

staging·production(그리고 preview)에 영향을 주는 아래 명령은 **실행하지 않고, 명령 텍스트만 응답에 제시**해 사용자가 실행하게 한다.

| 분류 | 명령 |
|---|---|
| 배포 | `wrangler deploy` (env 지정 여부와 상관없이 원격에 올리는 모든 배포), `wrangler versions deploy`, `wrangler rollback` |
| D1 쓰기 | `wrangler d1 execute --remote`의 `INSERT`·`UPDATE`·`DELETE`·`CREATE`·`ALTER`·`DROP`, `wrangler d1 migrations apply --remote` |
| KV 쓰기 | `wrangler kv key put` / `delete`, `wrangler kv bulk put` / `delete` (`--remote` 또는 기본 원격 대상) |
| 비밀값 | `wrangler secret put` / `delete` / `bulk` |
| 리소스 생성·삭제 | `wrangler d1 create` / `delete`, `wrangler kv namespace create` / `delete`, Worker 삭제 |
| DO 마이그레이션 | `wrangler.jsonc`의 `migrations`에서 DO 클래스 이름 변경·삭제 (`renamed_classes`, `deleted_classes`). **삭제하면 그 DO의 저장 데이터가 사라진다** |
| 계정·결제 | Cloudflare 대시보드 설정, 도메인, 결제, 사용량 경보 |

GitHub Actions 워크플로(`.github/workflows/*`)에 위 명령을 추가하거나 바꾸는 것도 같은 수준으로 본다. 파일 변경은 할 수 있지만, 무엇이 언제 실행되는지 사용자에게 먼저 설명하고 승인받는다.

## 읽기는 해도 되는 것

- `wrangler d1 execute --remote`의 `SELECT`
- `wrangler kv key get` / `list`
- `wrangler tail` (실시간 로그. 로그에 개인정보가 찍히면 응답에 옮기지 않는다)
- `wrangler deployments list`, `wrangler versions list`

## 변경이 필요할 때

1. 실행할 명령을 응답에 **그대로 제시**한다 (환경 이름 `--env staging` / `--env production`을 반드시 포함)
2. **영향 범위**를 적는다: 대상 환경, 바뀌는 리소스, 진행 중인 방에 미치는 영향
3. **되돌리는 방법**을 적는다: 이전 버전으로 rollback, 이전 KV 값, 반대 방향 SQL
4. D1 스키마 변경이면 Drizzle 마이그레이션 파일을 먼저 만들고 local·staging 순서로 확인했는지 적는다
5. 실행은 사용자가 한다

## 배포 전 확인

- **진행 중인 방 연결이 끊긴다.** DO 코드가 바뀌면 배포 시 WebSocket이 모두 끊기고, 클라이언트 자동 재접속 + DO Storage 복구에 의존한다
- **피크 시간을 피한다.** 국내 점심(11:30~13:30), 저녁 술자리 시간대. 다른 지역 사용자가 많아지면 그 지역 피크도 고려한다
- **프로토콜을 깨는 변경**이면 `PROTOCOL_VERSION`을 올렸고, 이전 버전 클라이언트가 `upgradeRequired`를 받는지 확인했다
- **게임 규칙 변경**이면 해당 `manifest.version`을 올렸다
- staging에서 E2E 스모크(다인원 접속, 라운드 완주)를 통과했다
- 배포 후 확인할 것: `/api/health`, 방 생성·입장, `wrangler tail`의 오류

## 비용 관련

- 부하 테스트·봇 테스트는 **local 또는 staging에서만** 하고, 실행 전에 예상 요청 수와 비용을 사용자에게 알린다 (DO 요청·실행 시간이 과금된다)
- production KV의 킬 스위치(방 생성 차단) 값 변경도 사용자가 한다

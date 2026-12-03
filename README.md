# hocade

링크 하나로 바로 들어와 1~5라운드(기본 3)를 겨루는 멀티플레이 미니게임 모음 웹.

- 웹: Next.js(정적 내보내기) + Phaser 4
- 서버: Cloudflare Workers + Durable Objects
- 문서: [SPEC.md](SPEC.md) · [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) · [docs/INFRA.md](docs/INFRA.md) · [docs/GAMES.md](docs/GAMES.md)

## 준비

- Node.js 22.12 이상
- pnpm 10 (`corepack enable`로 켜면 `packageManager`에 적힌 버전을 쓴다)

```bash
pnpm install
```

로컬 비밀값 파일 `apps/server/.dev.vars`를 만든다 (커밋하지 않는다):

```
AUTH_SECRET=local-dev-secret
TURNSTILE_SECRET_KEY=1x0000000000000000000000000000000AA
```

`TURNSTILE_SECRET_KEY`는 Cloudflare가 공개한 "항상 통과" 테스트 키다. 웹은 사이트 키가 없으면 테스트 키를 쓴다.

## 로컬 실행

### 방 만들기·입장까지 (서버 포함)

로컬 서버가 빌드된 웹(`apps/web/out`)과 `/api`, WebSocket을 함께 서빙한다.

```bash
pnpm build                          # 웹 정적 내보내기 + 서버 번들 확인
pnpm --filter @hocade/server dev    # http://localhost:8787
```

웹 코드를 바꾸면 `pnpm --filter @hocade/web build`를 다시 실행한다 (서버는 켜 둔 채로).
여러 명은 브라우저 창(또는 시크릿 창)을 여러 개 열어 같은 방 링크로 들어간다.

#### 폰으로 접속 (같은 와이파이)

```bash
pnpm --filter @hocade/web build
pnpm --filter @hocade/server exec wrangler dev --ip 0.0.0.0 --port 8787
```

폰에서 `http://<이 컴퓨터 IP>:8787`로 들어간다. macOS는 `ipconfig getifaddr en0`로 IP를 확인한다.

- macOS 방화벽이 들어오는 연결을 물으면 허용한다
- https가 아니라서 친구 초대(공유 창)·링크 복사가 동작하지 않을 수 있다. 방 코드나 QR로 들어간다

### 데모 페이지만 (서버 없이 혼자 플레이)

```bash
pnpm --filter @hocade/web dev       # http://localhost:3000
```

| 주소                       | 내용                        |
| -------------------------- | --------------------------- |
| `/dev/gugudan`             | 구구단                      |
| `/dev/left-right`          | 편 가르기                   |
| `/dev/ten-seconds`         | 10초세기                    |
| `/dev/rock-paper-scissors` | 가위바위보 |
| `/dev/patience-stairs` | 인내의 계단 |
| `/dev/input`, `/dev/touch` | 키보드·터치 입력 확인       |

데모 페이지는 8787 서버에서도 열린다. `HOCADE_DEV_PAGES=false` 빌드(운영)에서는 빠진다.

## 검사

```bash
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test          # 단위·계약·room 모듈·DO 시나리오 테스트
pnpm build && pnpm test:e2e   # Playwright (8787 서버를 알아서 띄운다)
```

## 새 게임 추가

docs/GAMES.md에 규칙 절을 먼저 쓰고 뼈대를 만든다 (자세한 절차는 [ARCHITECTURE §5.6](docs/ARCHITECTURE.md)):

```bash
pnpm new:game rock-paper-scissors                # A형 (동시 진행형)
pnpm new:game flags --kind board                 # A형 판형 (판 하나에 수를 둔다)
pnpm new:game sumo --kind realtime               # B형 (실시간)
pnpm new:game rock-paper-scissors --dry-run      # 만들 파일만 보기
```

게임 폴더·등록·데모 페이지(`/dev/<id>`)·E2E 뼈대가 만들어지고, 그 상태로 검사가 모두 통과한다. 그다음 규칙·화면·문구를 채운다.

## 배포

staging·production 배포와 원격 D1·KV·비밀값 변경은 직접 실행한다 → [docs/INFRA.md](docs/INFRA.md), [.claude/rules/cloudflare-safety.md](.claude/rules/cloudflare-safety.md)

# Hocade 기획 조사 요약

> 작성일: 2026-11-24 · 상태: 조사 완료, 구현 전
> 이 문서는 "무엇을 왜 그렇게 정했는지"를 기록한다. 구조는 [ARCHITECTURE.md](./ARCHITECTURE.md), 인프라는 [INFRA.md](./INFRA.md), 작업 목록은 [../SPEC.md](../SPEC.md)를 본다.

---

## 1. 제품 정의

| 항목 | 내용 |
|---|---|
| 한 줄 정의 | 링크 하나로 모여 **몇 분 안에 끝나는 실력형 멀티플레이 미니게임** |
| 1차 사용 상황 | 직장인 점심시간 커피 내기 (PC·맥북에서 URL 입력으로 바로 참가) |
| 2차 사용 상황 | 술자리·모임 파티게임 (앱 출시 후) |
| 출시 순서 | **웹 먼저 → 앱(iOS/Android) 나중** |
| 타겟 | 글로벌 (한국에서 시작). **검색·광고 1차 타겟은 영어권과 한국** (SPEC Q81, 2026-12-01) |
| 수익 | 광고 (웹: AdSense/H5 Games Ads, 앱: AdMob) |
| 차별점 | 기존 커피 내기 도구(사다리, 룰렛)는 전부 **운**에 의존. 실력으로 빠르게 겨루는 멀티플레이 웹 서비스는 조사 범위에서 찾지 못함 |

### 게임 방식

- 방 만들기 → 링크(짧은 코드) 생성 → 링크로 참가
- 3~5 라운드, 라운드마다 미니게임 1개, 모든 게임에 제한시간
- **순위별 차등 점수** (N명이면 1등 N-1점 … 꼴등 0점) 누적 → 최종 순위 1등~꼴등
- 게임 두 종류
  - **A형 (동시 진행형)**: 같은 문제를 각자 풀고 서버가 판정. 예: 구구단, 큐브세기, 편 가르기, 카드 짝맞추기 (전체 목록은 docs/GAMES.md)
  - **B형 (공유월드형)**: 같은 맵에서 서로 부딪히는 실시간 게임. 조작은 방향키 + 버튼 1~2개 (지금은 이 형태의 게임이 없다)

### 사용자가 검토 대상에서 제외한 항목

- 실력 차이로 같은 사람이 계속 꼴찌하는 문제 → 고려하지 않음
- 회사 네트워크의 게임 사이트·웹소켓 차단 → 고려하지 않음

---

## 2. 벤치마킹: 텐텐오락실

| 항목 | 텐텐오락실 | 시사점 |
|---|---|---|
| 형태 | 앱 전용, 무료 + 인앱결제 | 웹 링크로 설치 없이 바로 참가하는 것이 차별점 |
| 콘셉트 | "JUST ONLY TEN SECONDS", 게임 30종 이상 | 한 판이 짧아야 함. 게임 수가 재방문 동력 |
| 입장 | 방 이름·비번 없이 QR(바코드) 스캔 | 웹은 링크 + QR + 짧은 코드 |
| 인원 | 한 방에 100~1,000명 이상 가능하다고 홍보 | 대규모 방 수요 존재 |
| 규모 | 다운로드 약 250만+, 평점 4.7 (비공식 집계) | 국내 수요 검증됨 |
| 등급 | **청소년이용불가** 판정 후 텐텐패밀리(전체이용가) 분리 | 술자리 성격이 드러나면 등급이 올라감 |
| 아트 | 2D 스티커형 캐릭터, 단색 배경, 탄성 있는 연출 | 2D로 충분한 퀄리티 |

---

## 3. 법·정책 이슈

### 저작권 (법률 자문 아님)

- 게임 규칙·장르는 원칙적으로 아이디어라 보호 대상이 아님
- 단, **2019년 대법원 팜히어로 사가 판결**은 규칙의 선택·배열·조합이 사실상 같으면 실질적 유사성을 인정. 텐텐오락실의 게임 구성·명칭·UI·아트를 **묶음으로** 따라 하면 위험
- 대응: 개별 룰만 참고, 게임 이름·아트·캐릭터·제한시간·게임 조합은 독자적으로 제작
- 큐브 세기(참고 사이트 quoridorgame.com)도 장르는 자유롭지만 색 조합·모눈 배경·버튼 디자인·문제 데이터는 따라 하지 않음

### 등급분류·광고 정책

- 국내에서 광고 수익을 내는 게임 서비스는 웹이라도 등급분류 대상인지 확인 필요 (출시 전 전문가 확인)
- Google 게시자 제한 정책 "알코올 판매 또는 오용"에 **폭음·술 마시기 대결의 긍정적 묘사**가 포함됨 → 광고 입찰 감소 또는 미노출. AdSense·AdMob 공통
- 결론: 브랜드·사이트·스토어 문구는 **중립적인 파티게임**으로 유지. "술게임", "벌칙", "원샷" 표현 금지

---

## 4. 기술 스택 결정

### 결정 요약

| 영역 | 결정 | 근거 |
|---|---|---|
| 언어 | TypeScript 단일 | 게임 로직을 서버·클라이언트가 공유 |
| 웹 | Next.js **정적 내보내기** + React | SEO용 정적 페이지, Capacitor 앱으로 그대로 감쌀 수 있음. Cloudflare에서 SSR 어댑터(OpenNext/vinext)를 쓰지 않아도 됨 |
| 게임 렌더링 | **Phaser 4** (2026-04 정식, 4.2.x) | 씬·입력·트윈·사운드·로더 내장 프레임워크. PixiJS는 렌더러만 제공 |
| 실시간 서버 | **Cloudflare Workers + Durable Objects** | 방 1개 = DO 1개. 방장 근처 데이터센터에 생성되어 같은 장소의 참가자 지연이 낮음. 운영 부담 없음 |
| 서버 라이브러리 | PartyServer + PartySocket (0.x) | 방 라우팅, hibernation, 자동 재접속 클라이언트 |
| 앱 | Capacitor | 정적 빌드를 그대로 감쌈. React Native 재작성 불필요 |
| 그래픽 | **2D 스티커 스타일** | 리소스 작음(게임당 100~500KB), 제작 빠름, 웹 즉시 로딩 |

### 검토 후 제외한 선택지

| 선택지 | 제외 이유 |
|---|---|
| Node + Socket.IO | 대규모에서 Redis·스티키 세션·증설 운영 필요 |
| Firebase / Supabase Realtime | 중계만 가능, 서버 판정·틱 루프 불가 |
| Colyseus | 좋은 대안. 게임이 단순해 내장 넷코드 이점이 작고 운영 부담이 남음. 한국 위주·Node 친숙성이 우선이면 재검토 |
| Unity WebGL / 3D (Three.js) | 2D 캐주얼에 비해 용량·제작비 과다 |

### Durable Objects 실사례 확인

| 사례 | 내용 | 상태 (2026-11 확인) |
|---|---|---|
| Multiplayer Doom (silentspacemarine.com) | 원작 Doom을 WASM으로 이식, DO로 멀티 | 실행됨 |
| Durable World | Unity WebGL 3D 캡슐 월드 | 실행됨 |
| Full Tilt | 휴대폰을 컨트롤러로 쓰는 게임잼 작품 | 데모 미확인 |

- 모두 2021년 기술 데모. 상용 수준 DO 게임은 찾지 못함 → 넷코드는 직접 구현
- **Full Tilt 교훈**: DO는 처음 생성된 위치에 고정됨. 짧은 방 코드로 DO 이름을 만들면 코드 재사용 시 먼 지역에 방이 생김 → **방마다 무작위 ID + 코드 매핑(RoomHub)**

### 큐브 세기 참고 사이트 분석 (Claude in Chrome으로 확인)

- 2D Canvas (WebGL 없음, Three.js 없음), Next.js
- 연속 회전, 드래그 회전·확대·축소 지원
- 결론: 좌표 회전 → 투영 → 깊이 정렬 → 다각형 그리기로 2D 재현 가능. 이미지 리소스 0KB
- 설계 주의: 정답이 하나로 정해지도록 **높이맵(바닥부터 빈틈없는 기둥)**만 허용

---

## 5. 비용·수익

### Durable Objects 요금 (Cloudflare 공식)

| | 무료 플랜 | 유료 플랜 (월 $5) |
|---|---|---|
| 요청 | 하루 10만 | 월 100만 포함, 초과 100만당 $0.15 |
| 실행 시간 | 하루 13,000 GB-s | 월 40만 GB-s 포함, 초과 100만 GB-s당 $12.50 |
| 한도 초과 시 | 요청 실패 (게임 멈춤) | 초과분 과금 |

- 들어오는 WS 메시지는 20:1로 과금, 나가는 메시지 무료
- 그래픽이 2D든 3D든 DO 과금과 무관 (서버는 좌표만 계산)
- 정적 자산 전송 무료
- 출시 시 $5 플랜 권장 (무료 플랜 한도 초과 시 한국 시간 09시까지 서비스 중단)

### 트래픽별 서버비 vs 광고 수입 (가정 기반 추정)

가정: 1인 1세션, 4인 방, 경기 5분, 배너 8회 + 전면 1~2회, 광고 채움률·애드블록 ×0.7

| DAU | 월 광고 수입 (비관 / 기본 / 낙관) | DO 서버비 | 기타 인프라 |
|---|---|---|---|
| 1,000 | $90 / $270 / $660 | $5 | ~$10 |
| 1만 | $900 / $2,700 / $6,600 | ~$37 | ~$50 |
| 10만 | $9,000 / $27,000 / $66,000 | ~$375 | ~$300 |
| 100만 | $9만 / $27만 / $66만 | ~$3,700 | ~$2,000 |

- 1인당 하루 서버비 약 $0.000125 vs 광고 수입 $0.003~0.022 → 서버비는 모든 구간에서 광고 수입의 2~6%
- 진짜 비용은 **아트 제작, 인건비, 마케팅**
- 리스크: H5 Games Ads는 신청형 베타. 미승인 시 배너만 → 수입 절반 이하
- 서버비 폭증의 유일한 원인은 버그(빈 방의 틱 루프가 안 멈춤) → 접속자 0명이면 루프 중지, 방 최대 수명, 사용량 알림

---

## 6. 광고 수익화

### 지켜야 할 정책

- AdSense 콘텐츠 광고는 게임 영역에서 최소 150px 거리, 또는 플레이 화면에서 제거
- 게임 로딩 중 전면광고 금지 (건너뛰기 허용해도 금지)
- 전면·보상형 광고는 **H5 Games Ads `adBreak()`**로만, 자연스러운 전환 지점에서만. H5 Games Ads는 애드센스 승인과 별개로 **따로 신청**하고 승인이 보장되지 않는다
- `adBreak` 빈도는 구글이 다시 거른다: 기본 평균 2분에 1번, 힌트(`data-ad-frequency-hint`)로 당겨도 최소 30초 (첫 호출은 제한 없음)
- 사용자 동작 없이 광고를 새로고침하지 않는다. 방 화면의 페이즈 전환은 서버 타이머가 일으키므로 배너를 페이즈마다 다시 부르지 않는다
- 연타 버튼 근처 배너 금지 (오클릭 → 무효 클릭 → 계정 정지 위험). 텐텐오락실의 버튼 바로 아래 배너 배치는 따라 하지 않음
- EEA/영국: Google 인증 CMP 필수
- **네이버 애드포스트는 네이버 블로그 전용** → 외부 사이트 불가. 국내 대안은 **카카오 애드핏**
- AdSense 승인을 위해 텍스트 콘텐츠 페이지(게임 설명·규칙·FAQ) 필요

### 광고 위치

2026-12-01 검토로 바꿨다 (SPEC Q63, ARCHITECTURE ADR-37). 처음 안은 라운드 결과마다 전면 광고였는데, 서버가 모두를 같은 시계로 진행해(라운드 결과 6초 + 설명 10초 뒤 플레이) **광고를 본 사람만 다음 라운드 앞부분을 놓친다.** 그래서 전면 광고는 시간 압박이 없는 지점에만 둔다.

| 위치 | 형식 | 비고 |
|---|---|---|
| 로비에 처음 들어설 때 | 전면 (`adBreak` `start`) | 로비는 기다리는 시간. 방장도 똑같이 본다 (2026-12-01 사용자 결정) |
| 로비·라운드 결과·최종 결과 | 방 셸에 고정한 배너 1개 | 로비 체류가 가장 김. 페이즈마다 다시 부르지 않는다. 시작·다시하기 버튼과 떨어뜨린다 |
| 최종 결과 → 로비 | 전면 (`adBreak` `next`) | 경기당 1번. 최종 결과 화면은 30초라 시간 압박 없음 |
| 라운드 사이 | **없음** | 광고 본 사람만 다음 라운드를 놓친다 |
| PC 플레이 중 | 좌우 세로 배너 | 캔버스에서 150px 이상 |
| 모바일 플레이 중 | **없음** | 조작부 오클릭 방지 |
| 홈·게임 소개 (정적 페이지) | 자동 광고 | 검색 유입. 방 페이지는 자동 광고 제외 |
| 보상형 | 꾸미기 보상만 | 실력에 영향 주는 보상 금지 (M8 이후) |

수익을 바꾸는 다른 변수: 영어권 트래픽 비중(한국보다 단가가 몇 배 높다), EEA CMP(없으면 개인화 광고가 거의 안 나간다), 다시하기 비율(전면 광고가 경기 끝에 붙는다), 음주 표현 배제(단가 하락·미노출). 광고 단위는 자리별로 나눠 만들어 보고서에서 비교한다.

### 보완 수익원 (나중)

- 앱 AdMob, 트래픽이 커지면 게임 특화 광고 네트워크(AdinPlay 등)
- B2B 유료 플랜 (광고 제거, 회사 로고, 대규모 방, Slack/Teams 연동)
- Discord Activities 입점

---

## 7. SEO·성장

- 게임별·언어별 **정적 소개 페이지** (`/en/games/...`, `/ko/games/...`) + hreflang
- 방 링크(`/K7QM`)는 **noindex**
- 광고 슬롯 크기를 미리 확보해 CLS 방지
- 키워드: "online party games with friends", "multiplayer browser game no download", "games to play with coworkers", "친구랑 하는 웹게임", "단체 게임 사이트"
- "사다리 말고 실력으로 정하기" 비교 페이지로 운 게임 검색자 유입
- 바이럴: **결과 카드 OG 이미지**(꼴등 표시)를 카카오·슬랙·팀즈 공유용으로 동적 생성, 카카오 공유 SDK
- 런칭 채널: Product Hunt, Reddit(r/WebGames), Show HN, 국내 커뮤니티
- 검색 엔진 등록은 Google Search Console·Bing Webmaster Tools·네이버 서치어드바이저 (SPEC Q81·M6-18, 절차는 INFRA §10)
- 웹게임 포털(Poki, CrazyGames)은 수익 배분·독점 조건 때문에 자체 도메인 전략과 충돌 여부 검토 후 결정

---

## 8. 앱 이름

| 후보 | 상태 |
|---|---|
| **Tapdown** (추천) | tap + showdown. 검색 범위에서 동일 이름 게임 없음. 도메인·상표 미확인 |
| Party Blitz | "Blitz Party" 벌칙 파티게임 앱이 이미 있음 → 제외 |
| Rumble Room | "Rumble Club" 등 유사 다수 → 제외 |
| Boop Party | "boop." 보드게임 브랜드 → 제외 |
| Mochi Clash / Party | 모찌 테마 게임 다수 → 제외 |
| Pokopa | 닌텐도 Pokémon Pokopia와 유사 → 제외 |
| Dibs | 동명 앱·보드게임 → 제외 |

확정 전 확인: 도메인(.gg/.io/.com), KIPRIS·USPTO·EUIPO 상표(9류·41류), App Store·Google Play 동명 앱.
프로젝트 코드명은 `hocade`로 사용한다.

---

## 9. 출처

- 텐텐오락실: [App Store](https://apps.apple.com/kr/app/id1144557284), [텐텐패밀리](https://apps.apple.com/py/app/%ED%85%90%ED%85%90%ED%8C%A8%EB%B0%80%EB%A6%AC/id6446232780)
- 저작권: [법률신문](https://www.lawtimes.co.kr/news/articleView.html?idxno=108887), [게임메카 판례.zip](https://www.gamemeca.com/view.php?gid=1697159), [한경](https://magazine.hankyung.com/business/article/202310122877b)
- 광고 정책: [AdSense 게임 광고](https://support.google.com/adsense/answer/1346295), [H5 Games Ads](https://support.google.com/adsense/answer/9959170), [게시자 제한](https://support.google.com/adsense/answer/10437795), [알코올 오용](https://support.google.com/publisherpolicies/answer/10438039), [카카오 애드핏 FAQ](https://kakaobusiness.gitbook.io/main/partner/adfit/faq)
- 인프라: [DO 가격](https://developers.cloudflare.com/durable-objects/platform/pricing/), [DO 위치](https://developers.cloudflare.com/durable-objects/reference/data-location/), [DO 무료 플랜](https://developers.cloudflare.com/changelog/post/2025-04-07-durable-objects-free-tier/), [Doom on Workers](https://blog.cloudflare.com/doom-multiplayer-workers), [Durable World](https://blog.cloudflare.com/building-real-time-games-using-workers-durable-objects-and-unity/), [Full Tilt](https://blog.cloudflare.com/developer-spotlight-guido-zuidhof-full-tilt/), [PartyServer](https://github.com/cloudflare/partykit), [OpenNext on Cloudflare](https://developers.cloudflare.com/workers/framework-guides/web-apps/opennext/)
- 엔진: [Phaser 4.0 변경 로그](https://raw.githubusercontent.com/phaserjs/phaser/HEAD/changelog/v4/4.0/CHANGELOG-v4.0.0.md), [Phaser 3 vs 4](https://phaser.io/news/2026/05/phaser-3-vs-phaser-4)
- 수익 추정: [Playgama eCPM](https://playgama.com/blog/business-faqs/what-ecpm-is-normal-for-html5-games/), [Playgama ARPDAU](https://playgama.com/blog/business-faqs/what-is-arpdau-for-html5-browser-games/), [Playio ARPDAU](https://blog.playio.co/arpdau-benchmarks-mobile-games)
- 앱: [Apple 4.2 사례](https://developer.apple.com/forums/thread/812889)

---

## 10. 실시간 넷코드 조사 (SPEC M5-103)

> 조사일: 2026-12-12 · 상태: 조사 완료, **B안으로 결정** (2026-12-12 사용자 결정, ARCHITECTURE ADR-53)
> 목적: 폭탄 돌리기(M5-102)처럼 **몸이 닿는 판정**이 있는 12명 브라우저 실시간 게임에서 지연·끊김을 느끼지 않게 하는 방식을 고른다. 기존 한 무대형 구조는 전제로 두지 않는다 (2026-12-12 사용자 결정). 목표 기준은 SPEC Q138.

### 10.1 전제: 지연은 없앨 수 없고 감춘다

- 왕복 지연(국내 모바일 수십~200ms)은 구조로 0이 되지 않는다. 업계 방식은 모두 **감추는 방법**이다. 조사한 기법은 Claypool의 지연 보상 분류(ACM Computing Surveys 2022 기반)에 거의 다 들어간다: 예측(내 몸·남의 몸), 보간, 외삽, 시간 되감기(TimeWarp), 입력 지연, 지연 가림(Latency Concealment) 등
- 두 사람이 서로를 과거 위치로 보는 이상, **닿음을 누구 화면 기준으로 판정할지** 골라야 한다. 한쪽을 고르면 다른 쪽에 어긋남이 남는다. 업계는 대개 **행동한 쪽(쏜 사람·태그한 사람) 화면**을 고르고("favor the shooter"), 남는 어긋남에 상한을 두고 연출로 가린다

### 10.2 업계 방식

| 방식 | 하는 것 | 쓰는 곳 (출처) |
|---|---|---|
| **A. 서버 권위 + 내 몸 예측 + 상대 보간 + 되감기 판정** | 서버가 모든 몸을 틱마다 진행한다. 내 몸은 입력 번호로 예측·재적용(reconciliation), 상대는 조금 과거 상태를 보간해 그린다. 명중은 서버가 쏜 사람이 보던 시점으로 되감아 판정한다 | Valve Source 엔진(보간 기본 100ms, 되감기 기록 1초), Overwatch(서버 권위, 예측 실패 시 되감아 다시 진행, 쏜 사람 우선), Gambetta 정리. 기존 hocade 한 무대형도 이것 (ADR-23·26·28) |
| **B. 내 몸은 내가 진행 + 행동은 내 화면 기준으로 내고 서버가 검증** | 내 몸 이동은 내 입력만으로 정해져 서버가 고치지 않는다. 남에게 영향을 주는 행동(태그·명중)은 행동한 사람 화면에서 먼저 판정해 보여 주고, 서버가 기록·거리로 검증해 확정한다 | Roblox(가까운 부품의 물리를 클라이언트에 맡김, 대신 서버 검증 필요), Roblox 술래잡기 구현 사례(클라이언트가 먼저 판정, 서버가 거리 검증), Photon Fusion Shared 모드(각자 자기가 맞힌 것을 정함, 정확하지만 조작에 약함), Halo MCC 일부 무기(클라이언트 명중 판정) |
| **C. 다툼은 서버가 판정 + 모두에게 같은 작은 입력 지연** | 다툼이 걸린 행동(태클·잡기)은 서버가 판정하고, 모두의 동작을 50ms 늦게 시작해 그 사이 서버가 결과를 정한다. 지연이 큰 사람의 손해를 그 사람이 지게 한다 | Rematch 넷코드 2.0 (Sloclap, 2026-10). "보정은 훨씬 줄지만 0은 아니다"라고 밝힘 |
| **D. 롤백** | 남의 입력을 예측해 먼저 진행하고, 실제 입력이 오면 되감아 다시 진행한다 | 격투 게임(GGPO). 4인 게임(2XKO)은 P2P에서 서버 방식으로 옮겼다. 입력이 늦게 오면 롤백도 소용없고, 인원이 늘수록 다시 진행과 보정이 잦다 |
| **E. 락스텝** | 모두의 입력이 모이면 한 걸음 진행한다 | RTS. 누른 뒤 왕복 지연만큼 기다리므로 즉시 반응이 안 된다. 대신 소리·표시로 즉시 피드백을 준다 (Code of Honor) |
| **지연 가림 연출** (모든 방식에 덧붙임) | 결과를 서버가 정하기 전에 반응 동작·소리를 먼저 보여 주고, 동작 길이로 확정을 기다린다 | Unity Boss Room(행동 미리 재생, 서버가 취소하면 짧은 동작이 헛돈 것뿐), Sony 특허(공격 동작을 늘려 상대 응답을 기다림) |

### 10.3 전송

| 선택지 | 결론 |
|---|---|
| WebSocket (지금) | TCP라 패킷 하나를 잃으면 뒤 메시지가 같이 멈춘다(head-of-line blocking). 손실이 큰 모바일에서 끊김의 원인이 된다. 그리기 여유(보간 지연)로 흡수해야 한다 |
| WebTransport (QUIC 데이터그램) | **Workers·DO에서 못 쓴다.** workerd에 QUIC/HTTP3 구현이 없고 지원 요청이 우선순위 밖이라는 답 (workerd #6451) |
| WebRTC DataChannel (Cloudflare Realtime SFU) | 2026-08부터 순서 없음·재전송 없음 채널을 지원하지만, 채널 끝은 **브라우저·네이티브만**이고 서버(DO)가 끝이 될 수 없다. 서버 권위 판정과 맞지 않는다 (ADR-46에서 내린 결론과 같다) |

→ 전송은 **DO WebSocket 그대로**다. 끊김은 전송이 아니라 그리기·진행 구조로 줄여야 한다.

### 10.4 폭탄 돌리기 기준 비교

Q138 기준: 내 몸 고쳐짐 0번 · 상대 순간이동 0번·멈춤 1% 미만 · 기준 쪽 넘김 뒤집힘 0번 · 폭발·탈락 취소 0번.

| | 내 몸 고쳐짐 | 상대 끊김 | 넘김 (넘긴 사람 화면) | 받는 사람 "피했는데 받음" | 12명 | 비용 | 작업량 |
|---|---|---|---|---|---|---|---|
| A | 서버 입력 줄이 비면 생김 (서버 틱 기준이라 피할 수 없음) | 보간이라 튀지 않음. 모바일 끊김은 시계 문제를 고쳐야 함 | 되감기로 거의 0 (남는 경계 있음, ADR-28) | 최대 되감기 한도 (기존 0.4초) | 됨 | 움직일 때만 초당 20 | 기존 코드 있음 + 모바일 수정 |
| **B** | **0번** (lane에서 지연 시뮬레이션 0번 확인) | lane 방식 그대로 (ADR-46, staging 실측 멈춤 0.7~1.3%) | 내 화면에서 바로 넘어가고 서버가 검증. 거절은 다툼(같은 사람에게 두 폭탄, 이미 탈락)일 때뿐 | 넘긴 사람의 업로드 지연 + 그리기 지연. 서버 검증에 상한을 둔다 | 됨 | 가만히 있어도 초당 20 (lane과 같음, 방 1판 60초 12명 = 요청 과금 약 720건) | lane 확장: 몸끼리 판정 훅·서버 몸 기록·검증 |
| C | 줄지만 0 아님 (개발사도 인정) | A와 같음 | 50ms 입력 지연 뒤 서버 판정 | 가장 공정 | 됨 | A와 같음 | A + 입력 지연 |
| D | 남 입력 예측이 틀릴 때마다 | 상대가 자주 튐 (순간이동 기준 불가) | — | — | 어려움 | — | 큼 |
| E | 없음 | 없음 | — | — | 됨 | — | 누르면 왕복만큼 늦음 (기준 불가) |

B에서 남는 문제와 대책:

- **폭탄을 받으면 속도가 바뀐다** (Q137 1.15배). 받은 순간을 서버 걸음으로 정하면, 이미 앞서 예측한 내 몸이 고쳐진다. 대책: 효과를 **받는 사람의 미래 걸음**(서버가 허용하는 앞섬 한도 0.5초 뒤)부터 적용하면 예측이 그 걸음에 아직 닿지 않아 고쳐짐 0번이 된다. 그 사이는 폭탄이 날아가는 연출로 채운다 (지연 가림)
- **받는 사람 쪽 어긋남**: 넘긴 사람은 받는 사람을 (업로드 지연 + 그리기 지연) 과거로 본다. Valve처럼 검증에 시간 상한을 두고(예: 0.5초. lane 상대 그리기 지연 D보다 길어야 한다), 넘었으면 서버가 거절한다. 거절되면 넘긴 사람 화면에서 넘김이 뒤집히므로, 상한을 넘는 경우를 재서 Q138 "뒤집힘 0번"과 함께 본다
- **조작**: B는 클라이언트 주장을 받는다. 서버는 이동 속도(이미 lane이 걸음 수·앞섬 한도로 막음)와 넘김 거리·시점을 검증하므로, 판정·점수는 여전히 서버가 정한다 (CLAUDE.md 서버 권위)

### 10.5 권장

**B: 각자 진행 이동 + 넘긴 사람 화면 기준 넘김(서버 검증, 시간 상한) + 효과는 미래 걸음부터 + 날아가는 연출.**

- Q138의 "내 몸 고쳐짐 0번"을 구조로 만족하는 방식은 B와 E뿐이고, E는 즉시 반응이 안 된다
- 이동·그리기는 이미 staging에서 다듬은 lane(ADR-31·35·46)을 그대로 쓰고, 새로 만드는 것은 몸끼리 판정과 검증뿐이다
- 술래잡기 같은 캐주얼 게임에서 "행동한 사람 우선"은 Roblox·Photon 사례와 같다. Rematch처럼 공정성을 더 원하면 C로 바꿀 수 있지만, 내 몸 고쳐짐을 받아들여야 한다

결정 (2026-12-12): **B안**. 넘김 검증 시간 상한은 0.5초로 시작해 M5-104 실측으로 정하고(SPEC Q138. 처음 권장 0.3초는 lane 상대 그리기 지연보다 짧았다), 새 세부 형태 대신 lane 선택 훅으로 넓힌다 (공유 사건 ADR-36과 같은 방식, ADR-53)

### 10.6 출처

- 기본 기법: [Gambetta, 예측과 재적용](https://gabrielgambetta.com/client-side-prediction-server-reconciliation.html), [Gambetta, 보간](https://gabrielgambetta.com/entity-interpolation.html), [Valve, Source 멀티플레이 네트워킹](https://developer.valvesoftware.com/wiki/Source_Multiplayer_Networking), [Valve, Lag Compensation](https://developer.valvesoftware.com/wiki/Lag_Compensation), [Valve, Interpolation](https://developer.valvesoftware.com/wiki/Interpolation), [Gaffer on Games, Snapshot Interpolation](https://gafferongames.com/post/snapshot_interpolation), [Gaffer on Games, State Synchronization](https://gafferongames.com/post/state_synchronization/)
- 게임 사례: [Overwatch 넷코드 정리 (Edgegap)](https://edgegap.com/blog/game-backend-deep-dive-overwatch-2016-netcode-architecture-rollback), [Overwatch 쏜 사람 우선 (PCGamesN)](https://www.pcgamesn.com/overwatch/cute-stickers-and-little-cups-help-explain-the-overwatch-netcode), [Rematch 넷코드 2.0](https://mixed-news.com/en/rematch-netcode-2-0-server-initiated-hits-50ms-input-delay/), [2XKO 온라인 플레이](https://2xko.riotgames.com/en-us/news/dev/how-2xko-handles-online-play/), [GGPO](https://en.wikipedia.org/wiki/GGPO), [Halo MCC 넷코드](https://c20.reclaimers.net/h1/engine/netcode/)
- 권위 나누기: [Roblox 네트워크 소유권](https://create.roblox.com/docs/scripting/security/network-ownership), [Roblox 서버 권위 모델](https://create.roblox.com/docs/projects/server-authority), [Roblox 술래잡기 판정 토론](https://devforum.roblox.com/t/tag-game-hitbox/3397279), [Photon Fusion 2 Lag Compensation](https://doc.photonengine.com/fusion/current/manual/lag-compensation), [Unity, 지연 다루기](https://mp-docs.dl.it.unity3d.com/netcode/1.6.0/learn/dealing-with-latency/)
- 지연 가림: [Claypool, 지연 가림 분류](https://web.cs.wpi.edu/~claypool/papers/lag-taxonomy/LatencyConcealment.html), [Sony 특허 US9674267](https://patents.google.com/patent/US9674267), [Code of Honor, 체감 지연 줄이기](https://www.codeofhonor.com/blog/reducing-perceived-latency/), [Unity Boss Room 행동](https://mp-docs.dl.it.unity3d.com/netcode/1.8.1/learn/bossroom/bossroom-actions)
- 전송: [workerd WebTransport 요청 #6451](https://github.com/cloudflare/workerd/issues/6451), [Cloudflare Realtime DataChannels](https://developers.cloudflare.com/realtime/sfu/features/datachannels/), [DataChannel 신뢰성·순서 변경 로그 (2026-08)](https://developers.cloudflare.com/changelog/post/2026-08-13-datachannels-reliability-ordering/), [Realtime 연결 방식](https://developers.cloudflare.com/realtime/sfu/get-started/connection-patterns/), [브라우저 실시간 전송 비교 실험](https://github.com/Sh3b0/realtime-web), [Gaffer on Games, 브라우저 UDP](https://gafferongames.com/post/why_cant_i_send_udp_packets_from_a_browser/)

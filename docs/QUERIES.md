# D1 판 기록 조회 쿼리 모음

D1 판 기록(SPEC M7-21·M7-22)을 볼 때 쓸 만한 집계 쿼리 샘플이다. 표 구조와 쓰는 때는 ARCHITECTURE §10, 읽을 때 알아 둘 것(끝나지 않은 판, `grace`의 `left_at` 30초 지연, 삭제 요청 처리)은 INFRA §7 "판 기록"을 본다.

## 실행

`SELECT`는 읽기라 원격에도 실행할 수 있다 (cloudflare-safety). 쓰기(`INSERT`·`UPDATE`·`DELETE`)는 이 문서에 두지 않는다.

```bash
# 운영
pnpm --filter @hocade/server exec wrangler d1 execute hocade-prod --remote --env prod --command "<SQL>"
# staging
pnpm --filter @hocade/server exec wrangler d1 execute hocade-staging --remote --env staging --command "<SQL>"
# 로컬 (wrangler dev가 쓰는 .wrangler/state)
pnpm --filter @hocade/server exec wrangler d1 execute DB --local --command "<SQL>"
```

긴 쿼리는 파일로 저장해 `--file <경로>.sql`로 넘기면 따옴표 문제가 없다.

## 읽기 전에

- 시각 칼럼(`started_at`, `ended_at`, `left_at`)은 **ms 정수(UTC)**다. 아래 쿼리는 모두 `datetime(x/1000, 'unixepoch', '+9 hours')`로 **한국 시각**으로 바꿔 보여준다. UTC로 보려면 `'+9 hours'`를 뺀다
- 날짜 조건도 한국 날짜 기준이다: `date(started_at/1000, 'unixepoch', '+9 hours')`
- **시작 1시간이 지난 `playing`은 끝나지 않은 판**이다 (쓰기를 잃은 판, INFRA §7). 아래에서는 `unfinished`로 바꿔 보여준다
- `country`의 `XX`는 나라를 모른다는 뜻이다 (M7-22 전 행 포함)
- 기록은 90일 뒤 지워지므로 그보다 오래된 기간은 나오지 않는다

## 1. 사람·판

### 오늘 플레이한 사람 목록과 판 시작 시각

판마다 한 사람씩 한 줄. 날짜를 바꾸려면 `date('now', '+9 hours')`를 `'2026-12-03'`처럼 쓴다.

```sql
SELECT
  datetime(m.started_at / 1000, 'unixepoch', '+9 hours') AS started_kst,
  m.id AS match_id,
  m.room_code,
  p.nickname,
  p.player_ref,
  p.is_host,
  p.device,
  p.in_app,
  p.country,
  p.end_reason,
  datetime(p.left_at / 1000, 'unixepoch', '+9 hours') AS left_kst,
  p.final_rank,
  p.score
FROM match_players p
JOIN matches m ON m.id = p.match_id
WHERE date(m.started_at / 1000, 'unixepoch', '+9 hours') = date('now', '+9 hours')
ORDER BY m.started_at, p.final_rank IS NULL, p.final_rank;
```

### 최근 5일 판별 라운드·참가자 (닉네임·나라·기기)

한 판이 한 줄. 판 상태(`state`)를 함께 보여 주고, 라운드는 `1.게임 > 2.게임`, 참가자는 `닉네임(나라/기기)`로 묶는다. 방장이 맨 앞이고 나머지는 닉네임순이다.

```sql
SELECT
  datetime(m.started_at / 1000, 'unixepoch', '+9 hours') AS started_kst,
  m.room_code,
  CASE WHEN m.status = 'playing' AND m.started_at < (unixepoch() - 3600) * 1000
    THEN 'unfinished' ELSE m.status END AS state,
  (SELECT group_concat(round_no || '.' || game_id, ' > ') FROM
    (SELECT round_no, game_id FROM match_rounds r
      WHERE r.match_id = m.id ORDER BY r.round_no)) AS rounds,
  (SELECT group_concat(nickname || '(' || country || '/' || device || ')', ', ') FROM
    (SELECT nickname, country, device FROM match_players p
      WHERE p.match_id = m.id ORDER BY p.is_host DESC, p.nickname)) AS players
FROM matches m
WHERE date(m.started_at / 1000, 'unixepoch', '+9 hours') >= date('now', '+9 hours', '-4 days')
ORDER BY m.started_at DESC;
```

- `state`는 판 상태다: `finished` 끝까지 한 판, `abandoned` 경기 중 모두 나가 방이 닫힌 판, `playing` 진행 중, `unfinished` 시작 1시간이 지난 `playing`(끝 기록을 잃은 판)
- 기간은 오늘을 포함한 5일이다. N일로 바꾸려면 `'-4 days'`의 4를 N-1로 쓴다 (7일이면 `'-6 days'`)
- 기기는 `pc`·`mobile`·`tablet`·`unknown`이고, iPad Safari는 `pc`로 나온다
- `players`에는 도중에 나간 사람도 들어간다. 나간 사람을 가리려면 위 "오늘 플레이한 사람 목록"의 `end_reason`을 본다

### 하루별 판·사람·완주 수

```sql
SELECT
  date(m.started_at / 1000, 'unixepoch', '+9 hours') AS day_kst,
  COUNT(DISTINCT m.id) AS matches,
  COUNT(DISTINCT m.room_id) AS rooms,
  COUNT(DISTINCT p.player_ref) AS players,
  COUNT(DISTINCT CASE WHEN m.status = 'finished' THEN m.id END) AS finished_matches,
  ROUND(AVG(m.player_count), 1) AS avg_players_per_entry
FROM matches m
JOIN match_players p ON p.match_id = m.id
GROUP BY day_kst
ORDER BY day_kst DESC;
```

`avg_players_per_entry`는 참가자 행마다 그 판의 인원을 평균낸 값이라 인원이 많은 판 쪽으로 기운다. 판 기준 평균 인원은 2절 "인원별 판 수"를 본다.

### 사람별 판 수와 처음·마지막으로 한 날

다시 오는 사람이 얼마나 되는지 볼 때. 닉네임은 판마다 다를 수 있어 가장 최근 것을 쓴다.

```sql
SELECT
  p.player_ref,
  (SELECT p2.nickname FROM match_players p2 JOIN matches m2 ON m2.id = p2.match_id
    WHERE p2.player_ref = p.player_ref ORDER BY m2.started_at DESC LIMIT 1) AS nickname,
  COUNT(*) AS matches,
  COUNT(DISTINCT date(m.started_at / 1000, 'unixepoch', '+9 hours')) AS days_played,
  datetime(MIN(m.started_at) / 1000, 'unixepoch', '+9 hours') AS first_kst,
  datetime(MAX(m.started_at) / 1000, 'unixepoch', '+9 hours') AS last_kst
FROM match_players p
JOIN matches m ON m.id = p.match_id
GROUP BY p.player_ref
ORDER BY matches DESC
LIMIT 50;
```

### 나라·기기별 사람 수와 끝까지 한 비율

```sql
SELECT
  p.country,
  p.device,
  COUNT(DISTINCT p.player_ref) AS players,
  COUNT(*) AS entries,
  ROUND(100.0 * SUM(CASE WHEN p.end_reason = 'finished' THEN 1 ELSE 0 END) / COUNT(*), 1) AS finished_pct
FROM match_players p
GROUP BY p.country, p.device
ORDER BY players DESC;
```

진행 중인 판(`end_reason`이 null)도 분모에 들어간다. 끝난 판만 보려면 `WHERE p.end_reason IS NOT NULL`을 더한다.

## 2. 판·방

### 최근 판 목록 (상태·걸린 시간·라운드 구성)

```sql
SELECT
  datetime(m.started_at / 1000, 'unixepoch', '+9 hours') AS started_kst,
  datetime(m.ended_at / 1000, 'unixepoch', '+9 hours') AS ended_kst,
  ROUND((m.ended_at - m.started_at) / 60000.0, 1) AS minutes,
  CASE WHEN m.status = 'playing' AND m.started_at < (unixepoch() - 3600) * 1000
    THEN 'unfinished' ELSE m.status END AS state,
  m.id AS match_id,
  m.room_code,
  m.player_count,
  m.round_count,
  m.difficulty,
  (SELECT group_concat(game_id, ' > ') FROM
    (SELECT game_id FROM match_rounds r WHERE r.match_id = m.id ORDER BY r.round_no)) AS games
FROM matches m
ORDER BY m.started_at DESC
LIMIT 50;
```

### 방별 연속 판

한 방에서 다시하기로 몇 판을 이어 했는지. `room_id`는 다시 쓰이지 않아 한 방의 판을 묶는다 (방 코드는 방이 닫히면 다른 방이 다시 쓴다).

```sql
SELECT
  m.room_id,
  MAX(m.room_code) AS room_code,
  COUNT(*) AS matches,
  MAX(m.player_count) AS max_players,
  datetime(MIN(m.started_at) / 1000, 'unixepoch', '+9 hours') AS first_kst,
  datetime(MAX(COALESCE(m.ended_at, m.started_at)) / 1000, 'unixepoch', '+9 hours') AS last_kst,
  ROUND((MAX(COALESCE(m.ended_at, m.started_at)) - MIN(m.started_at)) / 60000.0, 1) AS span_minutes
FROM matches m
GROUP BY m.room_id
ORDER BY matches DESC
LIMIT 50;
```

### 방당 판 수 분포

```sql
SELECT matches_in_room, COUNT(*) AS rooms
FROM (SELECT room_id, COUNT(*) AS matches_in_room FROM matches GROUP BY room_id)
GROUP BY matches_in_room
ORDER BY matches_in_room;
```

### 인원별 판 수와 완주 비율

```sql
SELECT
  player_count,
  COUNT(*) AS matches,
  ROUND(100.0 * SUM(status = 'finished') / COUNT(*), 1) AS finished_pct,
  ROUND(AVG(round_count), 1) AS avg_rounds
FROM matches
GROUP BY player_count
ORDER BY player_count;
```

### 시간대별 판 시작 (한국 시각)

```sql
SELECT
  strftime('%H', started_at / 1000, 'unixepoch', '+9 hours') AS hour_kst,
  COUNT(*) AS matches
FROM matches
GROUP BY hour_kst
ORDER BY hour_kst;
```

## 3. 게임·라운드

### 게임별 라운드 수 (직접 지정·무작위)

```sql
SELECT
  game_id,
  COUNT(*) AS rounds,
  SUM(source = 'pick') AS picked,
  SUM(source = 'random') AS random,
  ROUND(100.0 * SUM(source = 'pick') / COUNT(*), 1) AS picked_pct,
  ROUND(AVG(player_count), 1) AS avg_players
FROM match_rounds
GROUP BY game_id
ORDER BY rounds DESC;
```

`player_count`는 라운드 결과 순위표 인원이라 결과 전에 끊긴 라운드는 null이고 평균에서 빠진다.

### 직접 지정한 게임 순위

방장이 고른 게임만. 사람들이 일부러 고르는 게임이 무엇인지 본다.

```sql
SELECT game_id, COUNT(*) AS picked, COUNT(DISTINCT match_id) AS matches
FROM match_rounds
WHERE source = 'pick'
GROUP BY game_id
ORDER BY picked DESC;
```

### 무작위에서 뺀 게임 (무작위 라운드가 있던 판 대비 비율)

`match_excluded`는 무작위 라운드가 있는 판에만 남는다. 분모도 그런 판으로 맞춘다.

```sql
SELECT
  e.game_id,
  COUNT(*) AS excluded_matches,
  ROUND(100.0 * COUNT(*) /
    (SELECT COUNT(DISTINCT match_id) FROM match_rounds WHERE source = 'random'), 1) AS excluded_pct
FROM match_excluded e
GROUP BY e.game_id
ORDER BY excluded_matches DESC;
```

### 라운드 번호별 게임 (첫 판에 많이 하는 게임)

```sql
SELECT round_no, game_id, COUNT(*) AS rounds
FROM match_rounds
GROUP BY round_no, game_id
ORDER BY round_no, rounds DESC;
```

# 서버 운영 안내

공개 주소: **https://withoutuitsawasteoftime.com** (www 포함)

```
브라우저 → Cloudflare DNS (회색 구름) → 호스트 217.142.252.226 nginx (HTTPS, certbot 자동 갱신)
       → code-server 컨테이너 172.19.0.2:8090 → scripts/service.js (감시) → server.js
```

- 서버는 감시 프로세스(`scripts/service.js`)가 돌립니다.
  - 서버가 죽거나, 30초마다 하는 상태 확인(`/api/health`)에 3번 연속 실패하면 자동으로 다시 켭니다.
  - 로그는 `run/server.log`에 쌓이고, 5MB가 넘으면 이전 파일 하나만 남깁니다.
- 컨테이너나 서버가 재부팅되면 호스트 cron이 5분 안에 다시 켭니다.
- 호스트 쪽 설정(nginx, 인증서, DNS, cron)은 [deploy/HOSTING.md](deploy/HOSTING.md)에 있습니다.

## 기본 명령 (컨테이너 터미널, `~/aero`에서)

| 하고 싶은 것 | 명령 |
|---|---|
| 켜기 | `npm start` |
| 재시작 | `npm run restart` |
| 끄기 | `npm stop` |
| 상태 보기 | `npm run status` (`"healthy": true`면 정상) |
| 최근 로그 | `npm run logs` |

`npm run …`은 `node scripts/service.js …`와 같습니다.

## 코드를 고친 뒤

| 고친 파일 | 할 일 |
|---|---|
| `public/` 아래 HTML·JS·CSS | **재시작 필요 없음.** 브라우저에서 새로고침하면 바로 반영됩니다 (항상 최신인지 확인하도록 설정됨). |
| `public/` 아래 이미지·폰트·영상 | 재시작 필요 없음. 다만 브라우저가 하루 동안 캐시합니다. 바로 바꾸려면 파일 이름을 바꾸세요. |
| `server.js`, `auth.js`, `browser-engine.js` | `npm run restart` |
| `scripts/service.js` (감시 프로그램 자체) | `npm run restart` (감시 프로세스도 새로 뜹니다) |
| `package.json` 의존성 | `npm install` → `npm run restart` |
| playwright 버전을 바꿨을 때 | `npm install` → `npx playwright install chromium` → `npm run restart` |

재시작 후 확인:

```bash
npm run status                                         # "healthy": true
curl -s https://withoutuitsawasteoftime.com/api/health # {"ok":true,...}
```

재시작 영향:
- 2~3초 동안 접속이 끊깁니다.
- 열려 있던 IE 탭은 닫혀서 다시 열어야 합니다.
- 로그인 상태, 방명록, 사진, 픽토챗은 파일에 저장돼 있어서 그대로 남습니다.

### 고친 코드를 공개 서버에 올리기 전에 따로 시험하기

```bash
PORT=8091 node server.js     # http://127.0.0.1:8091 (Ctrl+C로 종료)
```

이 시험 서버는 실제 서비스와 같은 `data/` 폴더를 씁니다. 여기서 글을 쓰거나 지우면 공개 서버에도 그대로 반영됩니다.

## 데이터와 백업

| 위치 | 내용 |
|---|---|
| `data/accounts.json`, `data/sessions.json` | 프로필(비밀번호는 해시), 로그인 세션 |
| `data/admin-bootstrap.json` | 관리자 비밀번호 해시 |
| `data/pictochat.json`, `data/pictochat-secret.key` | 픽토챗 방·메시지, 비밀방 토큰 서명 키 |
| `data/guestbook.json`, `data/photos.json`, `data/photo-comments.json`, `data/music.json`, `data/visits.json` | 방명록, 사진 정보, 댓글, 음악 목록, 방문 수 |
| `data/ie-chromium/<프로필>` | IE 브라우저 프로필별 데이터 (사이트 로그인·쿠키·캐시). 지우면 그 프로필의 IE 로그인이 모두 풀림 |
| `uploads/` | 올린 사진·동영상 파일 |
| `run/` | 감시 프로세스 PID, 로그 (지워도 됨) |

백업:

```bash
cd ~/aero && tar czf ~/aero-backup-$(date +%Y%m%d).tar.gz data uploads public/videos
```

`data/`의 비공개 파일(계정, 세션, 픽토챗, 키)은 `.gitignore`에 들어 있어 git에 올라가지 않습니다.

## 관리자

- 관리자 비밀번호를 쓰는 프로필은 관리자가 됩니다.
  - 그 비밀번호로 가입하거나 로그인해도 되고, 프로필 창에서 비밀번호를 그것으로 바꿔도 됩니다.
  - 관리자 비밀번호 자체를 바꾸려면: `node scripts/set-admin-password.js <새비밀번호>`
- 관리자가 할 수 있는 일 (프로필 창 아래 관리자 패널):
  - 가입 신청 승인·거절
  - 다른 프로필을 관리자로 지정·해제
  - 방명록, 사진 댓글, 픽토챗 메시지 삭제 (글 옆 × 버튼)
  - 방문자 분석: IP별로 위치·통신사·기기·체류 시간·열어 본 창·세션 목록 (기간: 오늘/7일/30일)
    - 위치·통신사는 무료 오프라인 DB(DB-IP Lite, `data/geoip/`, 약 135MB)로 찾습니다. 달이 바뀌면 서버가 알아서 새 달 파일을 받습니다.
      바로 받으려면 `node geoip.js`, 조회 확인은 `node geoip.js 8.8.8.8`.
    - 체류 시간은 탭별 세션으로 `data/visit-sessions.json`에 30일치 남습니다 (방문 로그는 `data/visit-log.jsonl`).
- 승인된 프로필이면 누구나 쓸 수 있는 것: IE(서버 인터넷으로 접속), 사진 올리기·편집·삭제(내 사진만), 동영상·음악 추가·삭제

## 크롤러

- 모든 응답에 검색 제외 표시(`X-Robots-Tag: noindex…`)를 붙입니다.
- `/robots.txt`로 AI 봇의 접근을 거부합니다.
- AI 봇 40여 개는 이름(User-Agent)으로 알아보고 403으로 막습니다.
- 설정은 `server.js`의 `AI_BOTS` 목록에 있습니다.

## 문제 해결

| 증상 | 확인 |
|---|---|
| 사이트가 502 Bad Gateway | `npm run status` → 꺼져 있으면 `npm start`, 켜져 있는데 안 되면 `npm run logs` |
| 재시작해도 계속 꺼짐 | `npm run logs`에서 오류 확인 (`server exited …` 줄 앞부분) |
| IE 화면이 안 뜸 | `npm run logs`에서 Chromium 오류 확인 → `npx playwright install chromium` |
| 컨테이너를 새로 만든 뒤 사이트가 안 열림 | 컨테이너 주소·ID가 바뀌었을 수 있음 → `hostname -I`로 새 주소 확인 후 [deploy/HOSTING.md](deploy/HOSTING.md)대로 호스트 설정 갱신 |
| 인증서 만료 경고 | 호스트에서 `sudo certbot renew --dry-run` (DNS가 회색 구름인지, 80번 포트가 열려 있는지 확인) |

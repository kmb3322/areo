# withoutuitsawasteoftime.com 연결 (studyplanet.app과 같은 방식)

## 구조

```
브라우저 → Cloudflare DNS → 호스트 서버 217.142.252.226 (nginx 또는 Caddy, HTTPS)
        → code-server 컨테이너 172.19.0.2
            ├ :3001  studyplanet.app  (soop.note, scripts/operate.mjs 감시)
            └ :8090  Aero 미니홈피    (aero, scripts/service.js 감시)
```

- 두 앱 모두 컨테이너 안에서 감시 프로세스가 돌립니다. 앱이 죽거나 헬스 체크(30초 간격)에 3번 연속 실패하면 자동으로 다시 켜집니다.
- 컨테이너나 서버가 재부팅되면 감시 프로세스를 다시 켜야 합니다. 아래 4번의 cron이 이 일을 합니다.
- 서버는 `/`와 `/absproxy/8090/` 경로를 모두 받습니다. 그래서 studyplanet 설정이 어떤 경로 형식을 쓰든 그대로 따라 하면 됩니다.

## 1. Cloudflare DNS

`withoutuitsawasteoftime.com` → DNS → Records에서 아래 두 개를 추가합니다.

| Type | Name | Content | Proxy |
|---|---|---|---|
| A | `@` | `217.142.252.226` | DNS only (회색 구름) |
| CNAME | `www` | `withoutuitsawasteoftime.com` | DNS only (회색 구름) |

- 회색 구름으로 두어야 호스트에서 인증서를 바로 받을 수 있습니다.
- 회색 구름이어야 픽토챗 비밀번호 잠금이 실제 사용자 IP 기준으로 동작합니다.

## 2. 호스트(SSH)에서 studyplanet이 어떻게 연결돼 있는지 확인

```bash
grep -rn "studyplanet" /etc/nginx /etc/caddy 2>/dev/null
docker ps --format '{{.Names}}\t{{.ID}}\t{{.Image}}'   # code-server 컨테이너 이름 확인 (ID는 b6f1cedaf813으로 시작)
```

- nginx 설정이 나오면 3-A, Caddy 설정이 나오면 3-B로 갑니다.
- studyplanet 설정에 적힌 컨테이너 주소가 `172.19.0.2`가 아니라 다른 값(예: 컨테이너 이름, `127.0.0.1:포트`)이면, 아래 파일의 `172.19.0.2:8090`도 같은 형식으로 바꿉니다.

## 3-A. nginx인 경우

```bash
C=b6f1cedaf813     # 2번에서 확인한 컨테이너 이름이나 ID
sudo docker cp $C:/home/coder/aero/deploy/nginx-aero.conf /etc/nginx/sites-available/aero.conf
sudo ln -s /etc/nginx/sites-available/aero.conf /etc/nginx/sites-enabled/aero.conf
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d withoutuitsawasteoftime.com -d www.withoutuitsawasteoftime.com
```

- 호스트에 `sites-available` 폴더가 없으면 `/etc/nginx/conf.d/aero.conf`로 복사합니다. 이 경우 `ln` 줄은 빼세요.
- certbot은 인증서를 받고 HTTPS 설정과 http→https 이동을 자동으로 넣어 줍니다.

## 3-B. Caddy인 경우

```bash
C=b6f1cedaf813
sudo docker cp $C:/home/coder/aero/deploy/Caddyfile.aero /tmp/Caddyfile.aero
cat /tmp/Caddyfile.aero | sudo tee -a /etc/caddy/Caddyfile
sudo caddy validate --config /etc/caddy/Caddyfile && sudo systemctl reload caddy
```

- Caddy는 인증서를 알아서 받습니다.
- Caddy가 Docker 컨테이너로 돌고 있다면 Caddyfile 위치와 reload 방법은 studyplanet 설정을 따라 합니다. 예: `docker exec <caddy> caddy reload --config /etc/caddy/Caddyfile`

## 4. 재부팅 후 자동 시작 (호스트 cron)

```bash
sudo crontab -e
```

맨 아래에 추가합니다. `b6f1cedaf813`은 2번에서 확인한 컨테이너 이름으로 바꿉니다.

```cron
# 5분마다 확인: 꺼져 있으면 켜고, 켜져 있으면 아무것도 안 함
*/5 * * * * docker exec -u coder b6f1cedaf813 /home/coder/.nvm/versions/node/v24.21.0/bin/node /home/coder/aero/scripts/service.js start >/dev/null 2>&1
*/5 * * * * docker exec -u coder -w /home/coder/soop.note b6f1cedaf813 /home/coder/.nvm/versions/node/v24.21.0/bin/node scripts/operate-production.mjs start >/dev/null 2>&1
```

- 첫 줄은 Aero입니다.
- 두 번째 줄은 studyplanet입니다. 원하면 같이 넣으세요. studyplanet도 지금은 재부팅 후 수동으로 켜야 합니다. 이미 켜져 있으면 "already running" 오류만 내고 끝나니 괜찮습니다.
- node를 업그레이드해서 경로가 바뀌면 `docker exec -u coder <컨테이너> bash -lc 'which node'`로 새 경로를 확인해 고칩니다.

## 5. 확인

```bash
curl -I https://withoutuitsawasteoftime.com/            # 200
curl https://withoutuitsawasteoftime.com/api/health     # {"ok":true,...}
```

브라우저에서 IE 창을 열어 웹 페이지가 보이면 WebSocket 전달도 정상입니다.

## 컨테이너 안에서 쓰는 명령

```bash
cd ~/aero
node scripts/service.js status    # 상태
node scripts/service.js restart   # 재시작 (코드 수정 후)
node scripts/service.js logs      # 최근 로그
```

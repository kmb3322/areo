#!/usr/bin/env bash
# Run on the HOST (ubuntu@…), not in the container:
#   sudo docker exec b6f1cedaf813 cat /home/coder/aero/deploy/host-setup.sh | sudo bash
# Safe to run again: it replaces its own nginx file and cron line, never touches studyplanet.
set -euo pipefail

C="${AERO_CONTAINER:-b6f1cedaf813}"
DOMAIN="withoutuitsawasteoftime.com"
IP="217.142.252.226"
UPSTREAM="172.19.0.2:8090"
NODE="/home/coder/.nvm/versions/node/v24.21.0/bin/node"
ok()   { printf '\033[32m✔ %s\033[0m\n' "$*"; }
warn() { printf '\033[33m! %s\033[0m\n' "$*"; }
fail() { printf '\033[31m✘ %s\033[0m\n' "$*"; exit 1; }

[ "$(id -u)" = 0 ] || fail "sudo로 실행해야 합니다"
docker inspect "$C" >/dev/null 2>&1 || fail "컨테이너 $C 없음 — 'sudo docker ps'로 이름 확인 후 AERO_CONTAINER=<이름> 붙여 다시 실행"

echo "== 1. 컨테이너 연결 확인"
grep -n "proxy_pass" /etc/nginx/sites-available/studyplanet 2>/dev/null | sed 's/^/   studyplanet: /' || true
if curl -fs --max-time 5 "http://$UPSTREAM/api/health" >/dev/null; then
  ok "호스트에서 $UPSTREAM 응답함"
else
  fail "호스트에서 $UPSTREAM 에 닿지 않음 — 위 studyplanet proxy_pass 줄을 Claude에게 보여 주세요"
fi

echo "== 2. nginx 설정"
docker cp "$C:/home/coder/aero/deploy/nginx-aero.conf" /etc/nginx/sites-available/aero
ln -sf /etc/nginx/sites-available/aero /etc/nginx/sites-enabled/aero
nginx -t 2>&1 | tail -2
systemctl reload nginx
if curl -fs --max-time 5 -H "Host: $DOMAIN" http://127.0.0.1/api/health >/dev/null; then
  ok "nginx → Aero 연결됨"
else
  fail "nginx를 거친 요청이 실패함 — 'sudo tail -20 /var/log/nginx/error.log' 결과를 보여 주세요"
fi

echo "== 3. HTTPS 인증서"
RESOLVED="$(getent ahostsv4 "$DOMAIN" | awk 'NR==1{print $1}')"
if [ "$RESOLVED" != "$IP" ]; then
  warn "DNS가 아직 이 서버를 가리키지 않음 (지금: ${RESOLVED:-없음})"
  warn "Cloudflare에서 A @ → $IP, CNAME www → $DOMAIN (회색 구름) 추가 후 이 명령을 다시 실행하세요"
elif [ -d "/etc/letsencrypt/live/$DOMAIN" ]; then
  ok "인증서 이미 있음"
else
  certbot --nginx -d "$DOMAIN" -d "www.$DOMAIN" --redirect --non-interactive --agree-tos \
    && ok "인증서 발급 + https 이동 설정 완료" \
    || warn "certbot 실패 — www DNS가 아직이면 잠시 뒤 다시 실행"
fi

echo "== 4. 재부팅 후 자동 시작 (5분마다 확인)"
LINE="*/5 * * * * docker exec -u coder $C $NODE /home/coder/aero/scripts/service.js start >/dev/null 2>&1"
( crontab -l 2>/dev/null | grep -v 'aero/scripts/service.js' || true; echo "$LINE" ) | crontab -
ok "root crontab에 등록됨"

echo
curl -fs --max-time 8 "https://$DOMAIN/api/health" >/dev/null 2>&1 \
  && ok "https://$DOMAIN 접속 성공" \
  || warn "https://$DOMAIN 은 아직 안 열림 (DNS/인증서 단계 확인)"

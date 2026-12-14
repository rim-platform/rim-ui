#!/usr/bin/env bash
# Runs rim-server at https://rim.test on a macOS runner the way a production relay runs: its own
# PostgreSQL 17 database with the migrations applied, the server on 127.0.0.1:8080, and Caddy in
# front of it on port 443 with a certificate from Caddy's local authority, which the System
# keychain trusts.
#
#   setup-server.sh <directory with rim_server and migration> <artifacts dir>
#
# Writes DATABASE_URL and PG_BIN to GITHUB_ENV for the steps after it. The server's and Caddy's
# logs go to the artifacts dir.
set -euo pipefail

bin=$(cd "$1" && pwd)
mkdir -p "$2"
out=$(cd "$2" && pwd)
pg_bin="$(brew --prefix postgresql@17)/bin"
state="$RUNNER_TEMP/rim-check"
mkdir -p "$state"

log() { printf '[%s] %s\n' "$(date +%H:%M:%S)" "$*"; }

# Retries a command once a second for up to the given number of seconds.
retry() {
  local seconds=$1
  shift
  for _ in $(seq 1 "$seconds"); do
    if "$@"; then return 0; fi
    sleep 1
  done
  "$@"
}

log "PostgreSQL 17"
"$pg_bin/initdb" -D "$state/pgdata" -U postgres --auth=trust --encoding=UTF8 >/dev/null
"$pg_bin/pg_ctl" -D "$state/pgdata" -l "$out/postgres.log" \
  -o "-h 127.0.0.1 -p 5432 -k $state" -w -t 60 start
"$pg_bin/createdb" -h 127.0.0.1 -U postgres rim
export DATABASE_URL=postgres://postgres@127.0.0.1:5432/rim

log "migrations"
"$bin/migration" up 2>&1 | tail -n 5

log "rim-server"
# The settings of a relay behind a proxy: the public https origin, key sign-up with the smallest
# proof-of-work, X-Forwarded-For from Caddy trusted and cookies always Secure, so a request from
# the desktop app's origin gets SameSite=None.
env \
  RUST_LOG=info \
  RIM_SERVER_HOST=127.0.0.1 \
  RIM_SERVER_PORT=8080 \
  RIM_ROLE=both \
  RIM_PUBLIC_BASE_URL=https://rim.test \
  RIM_KEY_LOGIN_AUDIENCES=rim.test \
  RIM_REGISTRATION_POW_BITS=1 \
  RIM_TRUST_FORWARDED_HEADERS=true \
  RIM_FORCE_SECURE_COOKIES=true \
  RIM_DATA_DIR="$state/data" \
  RIM_STORAGE_LOCAL_PATH="$state/data/uploads" \
  nohup "$bin/rim_server" >"$out/server.log" 2>&1 &
echo $! >"$state/rim-server.pid"
if ! retry 90 curl -fsS -o /dev/null http://127.0.0.1:8080/healthz; then
  tail -n 50 "$out/server.log"
  echo "::error::rim-server did not answer /healthz within 90 s"
  exit 1
fi

log "rim.test in /etc/hosts"
printf '127.0.0.1 rim.test\n::1 rim.test\n' | sudo tee -a /etc/hosts >/dev/null
sudo dscacheutil -flushcache
sudo killall -HUP mDNSResponder || true

log "Caddy on :443"
cat >"$state/Caddyfile" <<EOF
{
	skip_install_trust
	log {
		output file $out/caddy.log
	}
}

rim.test {
	tls internal
	log {
		output file $out/caddy-access.log
	}
	reverse_proxy 127.0.0.1:8080 {
		header_up -Forwarded
	}
}
EOF
caddy start --config "$state/Caddyfile" --adapter caddyfile

log "trust Caddy's local authority"
root="$HOME/Library/Application Support/Caddy/pki/authorities/local/root.crt"
retry 30 test -f "$root"
sudo security add-trusted-cert -d -r trustRoot -k /Library/Keychains/System.keychain "$root"

log "https://rim.test without -k"
curl -V | head -n 1
# Secure Transport checks the certificate against the keychain, as the app's native-tls does.
if ! retry 30 env CURL_SSL_BACKEND=secure-transport \
  curl -fsS -o "$out/rim-server-discovery.json" https://rim.test/.well-known/rim-server; then
  echo "::error::https://rim.test/.well-known/rim-server failed without -k"
  exit 1
fi
head -c 300 "$out/rim-server-discovery.json"
echo

{
  echo "DATABASE_URL=$DATABASE_URL"
  echo "PG_BIN=$pg_bin"
} >>"$GITHUB_ENV"

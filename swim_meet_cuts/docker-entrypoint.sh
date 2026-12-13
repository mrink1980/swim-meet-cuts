#!/usr/bin/env bash
# Starts Swim Meet Cuts. Reads the app options and (optionally) joins Tailscale
# so phones get their own HTTPS address, the same way Doodoo List does.
set -euo pipefail

OPTS=/data/options.json
PORT="${PORT:-8099}"

opt() {
  node -e "try { const v = require('$OPTS')[process.argv[1]]; process.stdout.write(v == null ? '' : String(v)); } catch {}" "$1"
}

start_tailscale() {
  local hostname key ts
  hostname="$(opt tailscale_hostname)"; hostname="${hostname:-swimcuts}"
  key="$(opt tailscale_authkey)"
  ts="tailscale --socket=/tmp/tailscaled.sock"
  mkdir -p /data/tailscale
  # Userspace networking: no special container privileges needed.
  tailscaled --tun=userspace-networking --statedir=/data/tailscale --socket=/tmp/tailscaled.sock >/tmp/tailscaled.log 2>&1 &
  for _ in $(seq 1 40); do [ -S /tmp/tailscaled.sock ] && break; sleep 0.25; done
  (
    echo "[swimcuts] Connecting to Tailscale as '$hostname'..."
    echo "[swimcuts] First time? Open the 'To authenticate, visit' link below to add this device to your tailnet."
    if [ -n "$key" ]; then
      $ts up --hostname="$hostname" --accept-dns=false --authkey="$key" 2>&1 | sed -u 's/^/[tailscale] /'
    else
      $ts up --hostname="$hostname" --accept-dns=false 2>&1 | sed -u 's/^/[tailscale] /'
    fi
    $ts serve --bg --https=443 "http://127.0.0.1:$PORT" 2>&1 | sed -u 's/^/[tailscale] /' || true
    name="$($ts status --json | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>process.stdout.write(JSON.parse(s).Self.DNSName.replace(/\.\$/,'')))")"
    echo "[swimcuts] Swim Meet Cuts is ready at https://$name  (open this on your phone)"
  ) &
}

if [ -f "$OPTS" ]; then
  echo "[swimcuts] Running as a Home Assistant app"
  if [ "$(opt tailscale)" = "true" ]; then start_tailscale; fi
fi

exec node /app/server.js

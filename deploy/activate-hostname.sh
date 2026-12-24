#!/usr/bin/env bash
# Install one new site into a pre-existing wildcard import. Never rewrite the main Caddyfile.
set -euo pipefail
domain=${1:-}
[[ $EUID == 0 && $domain =~ ^[a-z0-9-]+(\.[a-z0-9-]+)+$ ]] || { echo "Run as root with a lowercase DNS name" >&2; exit 1; }
cd "${QM_APP_DIR:-/opt/bhms}"
grep -Fxq "QM_DOMAIN=$domain" .env || { echo "Set QM_DOMAIN to match" >&2; exit 1; }
grep -Eq '^import /etc/caddy/sites-enabled/\*\.caddy$' /etc/caddy/Caddyfile || { echo "Add the sites-enabled wildcard import first" >&2; exit 1; }
curl -fsS --max-time 5 http://127.0.0.1:3003/readyz >/dev/null
dir=/etc/caddy/sites-enabled
install -d -m 0755 "$dir"
site="$dir/bhms.caddy"
tmp=$(mktemp "$dir/.bhms.XXXXXXXX")
trap 'rm -f -- "$tmp"' EXIT
sed "s/minis\.example\.com/$domain/g" deploy/Caddyfile.example > "$tmp"
chmod 644 "$tmp"
# Hard linking fails if the site already exists. The old active config stays
# in memory until validation succeeds.
ln -T -- "$tmp" "$site"
rollback() {
  if [[ $site -ef $tmp ]]; then rm -- "$site"; fi
  systemctl reload caddy || echo "Check Caddy immediately" >&2
}
trap 'rollback; exit 1' ERR INT TERM
caddy validate --config /etc/caddy/Caddyfile
systemctl reload caddy
curl -fsS --retry 15 --retry-all-errors --retry-delay 4 --max-time 8 "https://$domain/api/auth/status" | grep -q '"needsSetup"'
trap - ERR INT TERM
echo "BhMS is active at https://$domain"

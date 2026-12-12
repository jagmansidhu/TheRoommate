#!/bin/sh
# Renders the nginx site config from its template, then starts nginx in the foreground.
set -eu

export PORT="${PORT:-80}"
REACT_APP_BASE_API_URL="${REACT_APP_BASE_API_URL:-}"
export REACT_APP_BASE_API_URL="${REACT_APP_BASE_API_URL%/}"

# nginx re-resolves the proxy target through these nameservers (see the resolver in nginx.conf), so a
# backend redeploy that changes its *.railway.internal address is picked up without restarting nginx.
# IPv6 nameservers (Railway uses fd12::10) must be bracketed; zone ids are not supported by nginx.
NGINX_RESOLVER="$(awk '$1 == "nameserver" { ip = $2; sub(/%.*/, "", ip); if (ip ~ /:/) ip = "[" ip "]"; printf "%s ", ip }' /etc/resolv.conf)"
export NGINX_RESOLVER="${NGINX_RESOLVER:-127.0.0.11}"

envsubst '$PORT $REACT_APP_BASE_API_URL $NGINX_RESOLVER' \
    < /etc/nginx/default.conf.template > /etc/nginx/conf.d/default.conf

exec nginx -g 'daemon off;'

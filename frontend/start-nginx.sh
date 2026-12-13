#!/bin/sh
# Renders the nginx site config from its template, then starts nginx in the foreground.
set -eu

export PORT="${PORT:-80}"

envsubst '$PORT' < /etc/nginx/default.conf.template > /etc/nginx/conf.d/default.conf

exec nginx -g 'daemon off;'

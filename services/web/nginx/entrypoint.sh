#!/bin/sh
set -eu

: "${PORT:?Railway must provide PORT}"
: "${INGESTION_UPSTREAM:?Set INGESTION_UPSTREAM to the private ingestion service URL}"
: "${AGENT_UPSTREAM:?Set AGENT_UPSTREAM to the private agent service URL}"

INGESTION_UPSTREAM="${INGESTION_UPSTREAM%/}"
AGENT_UPSTREAM="${AGENT_UPSTREAM%/}"
NGINX_RESOLVER="${NGINX_RESOLVER:-$(awk '/^nameserver/{print ($2 ~ /:/ ? "["$2"]" : $2); exit}' /etc/resolv.conf)}"
export INGESTION_UPSTREAM AGENT_UPSTREAM NGINX_RESOLVER

envsubst '${PORT} ${INGESTION_UPSTREAM} ${AGENT_UPSTREAM} ${NGINX_RESOLVER}' \
    < /etc/nginx/templates/default.conf.template \
    > /etc/nginx/conf.d/default.conf

exec "$@"

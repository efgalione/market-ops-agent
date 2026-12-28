#!/bin/sh
set -eu

: "${PORT:?Railway must provide PORT}"
: "${INGESTION_UPSTREAM:?Set INGESTION_UPSTREAM to the private ingestion service URL}"
: "${AGENT_UPSTREAM:?Set AGENT_UPSTREAM to the private agent service URL}"

envsubst '${PORT} ${INGESTION_UPSTREAM} ${AGENT_UPSTREAM}' \
    < /etc/nginx/templates/default.conf.template \
    > /etc/nginx/conf.d/default.conf

exec "$@"

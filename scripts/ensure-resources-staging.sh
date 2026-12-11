#!/usr/bin/env bash
# Creates a missing staging queue or the AI Gateway. An existing resource stays as it is.
set -euo pipefail

DLQ=refund-guard-staging-events-dlq
EVENTS=refund-guard-staging-events
GATEWAY=refund-guard-staging-ai-gateway

ensure_queue() {
  local name="$1"
  local list
  if ! list=$(cf queues list -q 2>&1); then
    printf '%s\n' "$list" >&2
    exit 1
  fi
  if printf '%s' "$list" | jq -e --arg name "$name" '.[] | select(.queue_name == $name)' >/dev/null; then
    echo "Queue $name exists."
    return
  fi
  cf queues create --queue-name "$name"
  echo "Created queue $name."
}

ensure_queue "$DLQ"
ensure_queue "$EVENTS"

gateway=$(cf ai-gateway gateways get "$GATEWAY" 2>&1 || true)
if ! printf '%s' "$gateway" | grep -q 'APIError'; then
  echo "AI Gateway $GATEWAY exists."
elif printf '%s' "$gateway" | grep -q '404 Not Found'; then
  cf ai-gateway gateways create \
    --id "$GATEWAY" \
    --authentication \
    --collect-logs true \
    --cache-ttl 0 \
    --cache-invalidate-on-update false \
    --rate-limiting-interval 0 \
    --rate-limiting-limit 0
  echo "Created AI Gateway $GATEWAY."
else
  printf '%s\n' "$gateway" >&2
  exit 1
fi

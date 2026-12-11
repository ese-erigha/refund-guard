#!/usr/bin/env bash
# Creates a missing staging queue or the AI Gateway. An existing resource stays as it is.
set -euo pipefail

DLQ=refund-guard-staging-events-dlq
EVENTS=refund-guard-staging-events
GATEWAY=refund-guard-staging-ai-gateway

queue_exists() {
  cf queues list -q | jq -e --arg name "$1" '.[] | select(.queue_name == $name)' >/dev/null
}

if queue_exists "$DLQ"; then
  echo "Queue $DLQ exists."
else
  cf queues create --queue-name "$DLQ"
  echo "Created queue $DLQ."
fi

if queue_exists "$EVENTS"; then
  echo "Queue $EVENTS exists."
else
  cf queues create --queue-name "$EVENTS"
  echo "Created queue $EVENTS."
fi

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
elif printf '%s' "$gateway" | grep -q '403 Forbidden'; then
  echo "The CI token cannot read AI Gateway. $GATEWAY already exists, so this deploy continues."
  echo "Add AI Gateway Edit to the CI token before a later deploy creates a missing gateway."
else
  printf '%s\n' "$gateway" >&2
  exit 1
fi

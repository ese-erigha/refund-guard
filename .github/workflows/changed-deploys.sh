#!/usr/bin/env bash
# Prints web=true or web=false, and the same for api, from the files in one push.
set -euo pipefail

before="${1:-}"
sha="${2:-}"
web=false
api=false

if [ "$before" = "0000000000000000000000000000000000000000" ]; then
  files="$(git ls-tree -r --name-only "$sha")"
else
  files="$(git diff --name-only "$before" "$sha")"
fi

while IFS= read -r file; do
  [ -z "$file" ] && continue
  case "$file" in
    apps/web/*|apps/evals/baseline.json|packages/domain/*|pnpm-lock.yaml|pnpm-workspace.yaml|package.json|turbo.json|.github/workflows/deploy-web.yml|.github/workflows/changed-deploys.sh)
      web=true
      ;;
  esac
  case "$file" in
    apps/api/*|apps/commerce/*|packages/*|infra/*|scripts/ensure-resources-staging.sh|pnpm-lock.yaml|pnpm-workspace.yaml|package.json|turbo.json|.github/workflows/deploy-api.yml|.github/workflows/changed-deploys.sh)
      api=true
      ;;
  esac
done <<< "$files"

echo "web=$web" >> "$GITHUB_OUTPUT"
echo "api=$api" >> "$GITHUB_OUTPUT"

#!/usr/bin/env bash
# CI で起動した Supabase の URL と、公開してよい鍵と、シークレットキーを、ステップの出力(api_url、publishable_key、secret_key)に書く。
# test、integration、e2e のジョブが、Supabase を起動したあと(scripts/ci-supabase-start.sh)に呼ぶ(.github/workflows/ci.yml)。
# どの環境でも同じ、ローカル用の値である。
set -euo pipefail

status="$(npx supabase status -o env)"
api_url="$(printf '%s\n' "$status" | sed -n 's/^API_URL="\{0,1\}\([^"]*\)"\{0,1\}$/\1/p')"
publishable_key="$(printf '%s\n' "$status" | sed -n 's/^PUBLISHABLE_KEY="\{0,1\}\([^"]*\)"\{0,1\}$/\1/p')"
secret_key="$(printf '%s\n' "$status" | sed -n 's/^SECRET_KEY="\{0,1\}\([^"]*\)"\{0,1\}$/\1/p')"
if [ -z "$api_url" ] || [ -z "$publishable_key" ] || [ -z "$secret_key" ]; then
  echo "::error::supabase status から、API_URL、PUBLISHABLE_KEY、SECRET_KEY を読めませんでした。"
  exit 1
fi
echo "api_url=$api_url" >> "$GITHUB_OUTPUT"
echo "publishable_key=$publishable_key" >> "$GITHUB_OUTPUT"
echo "secret_key=$secret_key" >> "$GITHUB_OUTPUT"

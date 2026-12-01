#!/usr/bin/env bash
# CI で Supabase を起動する。test、integration、e2e のジョブが呼ぶ(.github/workflows/ci.yml)。
# 引数は、起動しないサービス(npx supabase start の -x に渡す値)。
# 部品の配布元(public.ecr.aws)の回数の上限(Rate exceeded)などで起動に失敗したときは、
# 途中まで作ったコンテナを片づけてから、間を置いて、もう一度起動する(Issue #246)。
set -euo pipefail

if [ "$#" -ne 1 ]; then
  echo "::error::使い方: bash scripts/ci-supabase-start.sh <起動しないサービス>"
  exit 1
fi
exclude="$1"
max_attempts=3
wait_seconds=30

for attempt in $(seq 1 "$max_attempts"); do
  if npx supabase start -x "$exclude"; then
    exit 0
  fi
  echo "::warning::Supabase の起動に失敗しました(${attempt}回目)。理由は、このステップの上のログにあります。"
  # 途中まで作ったコンテナを消し、ポートを空ける。CI のデータベースは、残す必要がない。
  npx supabase stop --no-backup || true
  if [ "$attempt" -lt "$max_attempts" ]; then
    sleep $((wait_seconds * attempt))
  fi
done

echo "::error::Supabase の起動に、${max_attempts}回続けて失敗しました。"
exit 1

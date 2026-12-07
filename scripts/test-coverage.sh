#!/usr/bin/env bash
# テストのカバレッジを測る(CONTRIBUTING.md の「テストのカバレッジ」)。
#   unit:        単体テスト(npm test と同じ)を動かし、結果を blob-report/unit.json に書く
#   integration: 結合テスト(npm run test:integration と同じ)を動かし、結果を blob-report/integration.json に書く
#   merge:       blob-report の2つの結果を1つにまとめ、coverage/ に一覧(html、json)を書き、ログに一覧(text)を出す
#   all:         unit、integration、merge の順に動かす(手元で使う。npm run test:coverage)
# CI は、test と integration のジョブが unit と integration を、coverage のジョブが merge を呼ぶ(.github/workflows/ci.yml)。
set -euo pipefail

# blob を足すと、既定のレポーターが外れる。ログの出方を変えないよう、既定と同じものを指定する。
# GitHub Actions では、既定に github-actions(失敗したテストの注釈)が加わる。
reporters=(--reporter=default)
if [ "${GITHUB_ACTIONS:-}" = "true" ]; then
  reporters+=(--reporter=github-actions)
fi

run_unit() {
  npx vitest run --coverage.enabled --coverage.reporter=json-summary "${reporters[@]}" --reporter=blob --outputFile.blob=blob-report/unit.json
}

run_integration() {
  npx vitest run --config vitest.integration.config.mts --coverage.enabled --coverage.reporter=json-summary "${reporters[@]}" --reporter=blob --outputFile.blob=blob-report/integration.json
}

run_merge() {
  # 単体テストと結合テストの実行が coverage/ に書いた途中の結果を残さない。
  rm -rf coverage
  # テストの結果は、それぞれのジョブのログで見る。ここでは、テストの名前を並べず、カバレッジの一覧だけを読む。
  npx vitest --merge-reports=blob-report --coverage.enabled --reporter=dot
}

case "${1:-}" in
  unit) run_unit ;;
  integration) run_integration ;;
  merge) run_merge ;;
  all)
    rm -rf blob-report
    run_unit
    run_integration
    run_merge
    ;;
  *)
    echo "使い方: bash scripts/test-coverage.sh unit|integration|merge|all" >&2
    exit 1
    ;;
esac

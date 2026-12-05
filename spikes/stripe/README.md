# 方式検証のコード(Stripe)

Stripe のサンドボックスで、お金の流れの前提(生産者のアカウントの設定、返金、不審請求など)を確かめるコードです。本番のコードには使いません。確かめた結果は ADR に記録します(開発の進め方([CONTRIBUTING.md](../../CONTRIBUTING.md#工程とゲート))の「工程とゲート」)。

## 動かし方

1. Node.js 22.18 以上を使う(TypeScript のファイルを、ビルドせずにそのまま動かすため)。
2. このフォルダーで `npm install` を実行する。
3. `.env.example` を `.env` にコピーし、Stripe のサンドボックスの鍵を入れる。
4. `node --env-file=.env <ファイル名>` で動かす。

## 決まり

- Stripe のサンドボックスの鍵だけを使う。本番の鍵は入れない。
- `.env` に入れるのは、開発のサンドボックス(`emu-farm-ec-development`)の鍵だけにする。検証のサンドボックス(`emu-farm-ec-staging`)で確かめるときは、鍵をファイルに保存せず、`read -rs STRIPE_SECRET_KEY && export STRIPE_SECRET_KEY` で入れてから、`--env-file` を付けずに動かす(開発の進め方([CONTRIBUTING.md](../../CONTRIBUTING.md#stripe-のサンドボックス))の「Stripe のサンドボックス」)。
- 結果を ADR に書く前に、どのサンドボックスで動かしたかを、Stripe のダッシュボードで確かめる。
- `.env` はコミットしない(リポジトリの `.gitignore` で除いている)。
- 1つのファイルで1つのことを確かめ、何を確かめるかをファイルの冒頭に書く。

# Cloudflareへの配信

`main` への反映ごとに、GitHub Actionsが静的サイトをビルドし、Cloudflare Workersの静的アセットとして配信する。

## 仕様

| 項目 | 内容 |
|---|---|
| ワークフロー | `.github/workflows/deploy.yml` |
| 起動条件 | `main` へのpush、またはActions画面からの手動実行（`main` のみ） |
| 処理 | `npm ci` → `npm run build` → `npm run deploy` |
| 配信設定 | `wrangler.jsonc`（Worker名 `solar-sim`、配信元 `dist`） |
| 公開範囲 | `solar-sim.<アカウントのサブドメイン>.workers.dev` で誰でも閲覧できる。リポジトリが非公開でも、ゲームと `/reports/` の報告は公開される |

- Workerのコードは持たず、ファイルだけを配信する。計算と保存は従来どおりブラウザ内で行う。
- 同時に複数の配信が始まった場合は、進行中のものを止めずに順番に実行する。待機中の古い配信は新しいものに置き換わる。
- `/reports/*.html` は拡張子のないURLへ転送される（Cloudflareの既定動作）。

## CloudflareのGit連携

Cloudflare側のGit連携（Workers Builds）も同じWorkerに接続されており、PRのブランチでは `npm run build` のあとに `npx wrangler preview` を実行する。このコマンドには `wrangler.jsonc` の `previews` 項目が必要で、内容は空でよい。

Git連携が `main` の配信も行う設定なら、GitHub Actionsと合わせて同じ内容を二重に配信する。どちらか一方を無効にする。

## 初回の準備

GitHubリポジトリの Settings → Secrets and variables → Actions に、次の2つを登録する。未登録の間、配信は失敗する。

| 名前 | 値 |
|---|---|
| `CLOUDFLARE_API_TOKEN` | Cloudflareの「Edit Cloudflare Workers」テンプレートで作ったAPIトークン。対象は配信先のアカウントに絞る |
| `CLOUDFLARE_ACCOUNT_ID` | 配信先のアカウントID |

Workersを初めて使うアカウントでは、先にCloudflareの画面で `workers.dev` のサブドメインを決める。

## 制約

- 配信前に `npm test` は実行しない。4コアの環境で約5分かかるため、反映前に手元で実行する。
- 保存データはURLのオリジンごとに分かれる。手元や別のURLで作った保存は引き継がれない。
- wranglerはNode.js 22.19以降を必要とする。ゲームの開発とビルドは22.12以降でよい。

## 検証

2026-12-25、Node.js 22.24.0で確認した。

- `npm run build` が成功し、`npm test` は133ファイル・595件がすべて通過（298秒）。
- `npm run deploy -- --dry-run` が成功。
- `wrangler dev` で、トップ、報告のHTMLとCSV、Worker用スクリプトが200、存在しないパスが404を返した。
- シミュレーションのコードは変更していないため、長期進行と処理時間の比較は行っていない。
- GitHub Actions上での実行と、Cloudflareへの実際の配信は未検証。

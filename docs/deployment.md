# Cloudflareへの配信

CloudflareのGit連携（Workers Builds）が、リポジトリの更新を受けて静的サイトをビルドし、配信する。

## 仕様

| 項目 | 内容 |
|---|---|
| 配信設定 | `wrangler.jsonc`（Worker名 `solar-sim`、配信元 `dist`） |
| PRのブランチ | `npm run build` のあと `npx wrangler preview` でプレビューを配信する |
| 公開範囲 | `workers.dev` のURLを使う。閲覧の制限は、このリポジトリでは設定していない |

- `wrangler preview` には `previews` 項目が必要で、内容は空でよい。ないとビルドが成功しても配信で失敗する。
- Workerのコードは持たず、ファイルだけを配信する。計算と保存はブラウザ内で行う。
- 保存データはURLごとに分かれ、プレビューと本番の間では引き継がれない。
- `main` を更新したときの動作はCloudflare側の設定で決まり、このリポジトリからは確認できない。

## 検証

2026-12-25、wrangler 4.177.0で確認した。

- `npm run build` と `wrangler deploy --dry-run` が成功。
- 手元の `wrangler preview` は、`previews` 不足のエラーが消え、認証の段階まで進んだ。

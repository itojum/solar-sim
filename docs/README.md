# 開発ガイド

変更に着手するときは、[開発方針](../AGENTS.md)と[構成・保存の仕組み](references/architecture.md)を確認します。現在の挙動は[ゲーム仕様書](references/README.md)で確認できます。

## 作業から探す

| 作業 | 参照先 |
| --- | --- |
| 不具合や数値の原因を調べる | [調査記録](investigations/README.md)で再現条件や仮説を確認する |
| 変更方法を検討する | [設計案](design/README.md)で前提と判断基準を読む |
| 実装順序を決める | [実装計画](plans/README.md)で段階と依存関係を確認し、[実装履歴](history/README.md)と照合する |
| 変更を検証する | [CI・長期試験](testing/verification.md) · [Benchの使い方](testing/verification.md#計算時間github-actionsのbench) · [Zig版の検証](testing/zig-wasm.md) |
| 過去の結果と比較する | [測定記録](results/README.md) · [長期試験の結果](results/measurements.md) · [集計データ](reports/README.md) |
| 配信する | [Cloudflareの設定](operations/deployment.md) · [素材の利用条件](operations/licensing.md) |

## 文書の更新

- 設計の選択肢と採用理由は `design/`、実装の順序と完了条件は `plans/` に書きます。過去の案も含むため、着手時点の計画から実装済みの範囲を区別します。
- 実装時は `references/` の現行仕様を更新し、変更理由・制約・検証結果を `history/` に残します。同じ変更の続報は既存の記録に追記します。
- 繰り返し使う手順は `testing/` にまとめます。個別の測定結果が長くなる場合は `results/` に分け、実装履歴からリンクします。
- 新しい文書は各フォルダの目次に追加します。実装履歴は追加日ごとに新しい順に並べます。

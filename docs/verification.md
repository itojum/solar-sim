# 長期検証

仕様は[ゲーム仕様書](references/README.md)を参照。ここには試験の実行方法と、過去の測定記録を置く。

## 試験の実行

| 目的 | コマンド |
|---|---|
| 軌道、気象、経済、再現性、Worker、組み合わせの試験 | `npm test` |
| 介入と拠点の組み合わせを広く検査（500通り） | `VITE_PROPERTY_RUNS=500 VITE_PROPERTY_SEED=7 npx vitest run src/sim/properties` |
| 200年の歴史と統計（計算を変えたとき） | `npm run -s simulate` |
| 400年間の人口、地球外の生産・発送、戦争 | `VITE_CENTURIES=1 VITE_SEED=2026 npx vitest run src/sim/centuries.test.ts --silent=false` |
| 1000年規模の居住、住宅、備蓄、輸入 | `VITE_MILLENNIUM=1 VITE_SEED=2026 npx vitest run src/sim/centuries.test.ts --silent=false` |
| 2400年1月1日時点の物流の構成 | `VITE_FREIGHT=1 VITE_SEED=2026 npx vitest run src/sim/freight.test.ts --silent=false` |

長期試験は日を飛ばさずに計算し、100年ごとの値を出力する。1つのシードの結果は一例であり、統計的な予測ではない。

通常の試験は、数十年かけて現れる変化を見ない。計算を変えたときは `npm run simulate` も実行する。構成の理由と所要時間は[試験と描画の高速化](performance.md)を参照。

### 長期の統計（`npm run simulate`）

画面を使わずに複数のシードを並列に計算し、統計をJSON Linesで標準出力に書く。経過と所要時間は標準エラーに出る。計算を変える前後で保存し、`diff` で比べる。同じ計算なら出力は完全に一致する。

```bash
npm run -s simulate > before.jsonl
```

指定できる項目は `--seeds 2026,0,1`、`--years 200`、`--every 20`（いずれも既定値）。例: `npm run -s simulate -- --seeds 7 --years 50 --every 10`。

| `type` | 内容 |
|---|---|
| `period` | 期間ごとの統計。人口、国家・拠点数、GDP、失業率、債務、技術、航行、出来事など |
| `problem` | 計算の不具合とみなす異常。対象と、最初に見つかった年（360日ごとに検査） |
| `summary` | 異常の件数、起きなかった出来事や航行（`missing`）、航行の合計 |

- 異常が1件でもあれば終了コード1になる。条件は `src/sim/longRun.ts` の `violations`（在庫・人口・損傷の範囲、債務と投資家の保有額の一致、開戦と講和の件数、世界人口40億〜160億人など）。
- `missing` は失敗にしない。独立や戦争などが全シードで消えたときは、歴史が単調になっていないか調べる。
- `tech` は国家の最小・平均・最大。`beyondEarth` は地球を発着しない航行。`trips`、`events`、`deficitPct`、`restructurings`、`peakDebtToTrendPct`、`peakShips` は期間内、ほかは期末の値。

### 自動実行（CI）

PRを作ったときと、PRのあるブランチにpushしたときに、GitHub Actionsが `npm run lint`、`npm run build`、`npm test` を順に実行する（`.github/workflows/ci.yml`、Node.js 22）。同じPRに続けてpushすると、古い実行を止める。`npm run simulate` は含まないので、計算を変えたときは手元で実行する。lintは警告だけでは失敗しない。配信用のCloudflareのビルドとは別に動く。

段階ごとの確認項目は[実装計画](technology-roadmap.md)、観察画面の照合手順は[経済と観測](observation.md)を参照。

## 測定記録

### 住宅モデルの変更

旧版は、今の住宅定員と工場規模をもとに増設を繰り返せたため、開発できる面積に関係なく供給力が複利で増えた。シード2026の旧版では、3026年に火星スピカ基地だけで約3兆人を記録した。現在は[住宅と居住の上限](references/settlements.md#住宅と居住の上限)で制限する。

### 造船・定期航路の導入前後の貿易

シード2026で介入せず、開始後1,801〜2,400期（1期30日）に到着して正の数量で決済された取引を集計した。売り手と買い手の国が異なり、出荷拠点と受取拠点の天体も異なるものに絞った。国内輸送、無償補給、空荷、回航は含まない。

| 指標 | 旧版 9309ddb | 造船・定期航路導入後 |
| --- | ---: | ---: |
| 決済件数 | 1,446 | 2,049 |
| 売り手国・買い手国・品目の組み合わせ数 | 205 | 192 |
| うち1回のみ | 130 | 55 |
| うち10回以上 | 13 | 50 |
| 参加国数 | 36 | 24 |

シードが同じでも、出航や産業条件の変更により乱数を消費する順序と国家の独立状況が変化する。参加国の総数や立地が異なるため、全シードで同じ増減を保証する結果ではない。

### 仕様書の整理（文書のみの変更）

- READMEにあった仕様を `docs/references/` へ移し、現在のコードの値と照合した。開拓枠の総数、サービスの業種数、主権画面の場所など、古い記述は改めた。
- `npm run build` は成功。`npm test` は566件中565件が成功した。
- 失敗した1件は `src/sim/traffic.test.ts` の「runs traffic beyond Earth with both passenger and military return legs」。変更前のコミット a201654 でも、同じ箇所で失敗する。

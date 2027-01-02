# Zig・Wasm版の削除

2027年1月2日。[移行計画](../plans/zig-wasm-migration.md)を終了し、Zig・Wasmの実装と、それを選ぶ分岐をすべて取り除いた。計算はTypeScript（TS）だけで行う。比較元は `314d454`。

## 理由

- 既定はTS版で、Wasm版は `?engine=zig`、`?engine=zig-live` を付けたときだけ動く試作だった。[#453](https://github.com/itojum/solar-sim/issues/453) は不採用で終了した。
- [#451](https://github.com/itojum/solar-sim/pull/451) の第13回計測（200年）では、TS側の改善だけで約24%短縮、Wasmも有効にすると約20%短縮だった。同じコミットでWasmだけを有効にすると約2.8%増えた。短縮の中身はTS側の改善で、Wasmの効果ではない。
- 同じ計算を二つの言語で保つため、経済の変更ごとに両方の修正と一致試験が必要だった。

## 変わること

- `?engine=` は無視する。古いブックマークでも通常どおり始まる。
- 遊び方、計算結果、乱数、セーブ形式は変わらない。Zig版で作ったセーブも読み込める。Zigで解いた低推力航路には `solver: 'zig'` の印があり、丸め誤差を相対1e-9まで許す[照合](../../src/orbit/lowThrust.ts)だけは残した。
- `npm run dev`、`build`、`test` の前にZigを取得・コンパイルしない。

## 取り除いたもの

| 対象 | 内容 |
|---|---|
| `src/wasm/`、`src/sim/*Wasm.ts` ほか | Zigの実装、TSとの受渡し、Wasm用の数値配列 |
| `src/sim/` の分岐 | `engine` がない場合の経路だけを残し、使われなくなった引数と関数を消した |
| `src/worker/boot.ts` | Wasmの取得待ち。画面は `src/worker/run.ts` を直接起動する |
| `scripts/`、CI、Bench | Zigの取得、独立市場と市場再生の試験、入力 `wasm`、`resident`、`closed`、`market_replay` |
| 試験 | Wasmとの一致だけを見る試験。TSの挙動も確かめていた試験はTS用に残した |

Workerの試験は `scripts/worker.mjs` に改め、ブラウザでの進行、停止、介入、保存、再読込を引き続き検査する。[Bench](../testing/verification.md#計算時間github-actionsのbench)の診断は削除前の版も比較元にできる。過去の文書に残るコードへのリンクは `314d454` に固定した。

## 検証

Node.js 24.22.3。

- 開始時から720日（24決算）をシード2026と0で進め、30日ごとの世界のJSON全体と乱数の状態が `314d454` と一致した。
- 月次Workerを使うBenchの走査診断（シード2026、暖機後1年）で、月別8指標12期と最終世界が一致した。
- Vitest全312ファイル・1,746件、型検査、ビルド、統計スクリプトの試験67件、ブラウザのWorker試験が成功した。手元では並行処理の負荷で15秒の制限を超える試験があったため、Vitestの制限時間だけを120秒に延ばして実行した。

200年の一致は手元では確認していない。

# 日次進行と決算の計測範囲

[検証手順](../testing/verification.md#日次進行の内訳) ・ [地球25か国の比較条件](../results/earth-comparison.md)

10地域と25か国では、月次決算以外にも更新対象の国家と拠点が増える。診断用バンドルに限り `scripts/bench-closings.mjs` から `scripts/bench-day.mjs` の計測点を挿入する。進行側で区間を切り替えるたびに経過時間を直前の区間に加算し、1日ごとに終了する。国家別の処理は同じ日に複数回あれば合算する。日初・日末の不整合と日数の不一致をエラーにする。製品の進行処理・セーブは変更しない。

Node.js 24.22.3で `node --test --test-isolation=none scripts/bench-save.test.mjs` の14件と変更対象のoxlintを確認した。模擬時計で複数国を計測し、各区間の時間の和、回数、終了漏れと計測日数を検証した。

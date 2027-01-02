# 国別人口調査　第34版

対象はコミット `8445188`、シード2026、介入なし。現在進行中のセーブは読み込まない。[グラフ](population.html) と [年次CSV](population.csv) は同じ200年間の標本を使用した。CSVはUTF-8 BOM付き、延べ13か国、1,519行。グラフは初期6か国と後発7か国を切り替えられる。

## 再現

リポジトリ直下で実行する。抽出器・表示テンプレートは現在版、入力するシミュレーションは必ず当時の版を使う。

```sh
snapshot=$(mktemp -d)
git archive 8445188 src | tar -xf - -C "$snapshot"
node_modules/.bin/rolldown "$snapshot/src/sim/index.ts" --format esm --file /tmp/v34.mjs
node scripts/population-study.mjs /tmp/v34.mjs
python3 scripts/population-report.py
```

各年1月1日の居住人口を集計した。前年の観測日より後、当年の観測日までに閉じた30日決算の実績を合算している。年により12期または13期になるため、率は各期の居住人口を30日分積算した観測人年で割る。2026年の流量は観測前で、CSVの率欄は空白。以降は決算時点で残る拠点の人口台帳を使用する。期中の放棄・領土移転、移動中の乗客の影響があるので、人口差分と転出入・自然増減の合計は必ずしも一致しない。国境を越えた地上移動のみを国際流入・流出とし、全年度で両者の総数が一致した。2098年12月9日にセレネ共和国がソレイユ帝国を合併したことは年表で確認した。2099年初の旧ソレイユの0人の行は合併前の流量保存のために残し、図での比較からは除外した。

## 比較試験

ゲーム本体を変えず、調査用にバンドルしたモジュールでそれぞれ単独の条件を変更した。前者では地上移住だけを無効にした。後者では4年齢群の比率を初期値で固定した。航行や財政も追随して変わるため、差を単一要因の効果量とみなすことはできない。

```sh
sed '/^[[:space:]]*migrate(w);$/d' /tmp/v34.mjs >/tmp/no_move.mjs
sed -E '/^[[:space:]]*d\.(adult|young|elder|mature) = .* \/ total;$/d' /tmp/v34.mjs >/tmp/no_age.mjs
node scripts/population-study.mjs /tmp/no_move.mjs /tmp/no_move.json 2146
node scripts/population-study.mjs /tmp/no_age.mjs /tmp/no_age.json 2146
```

初期6か国について、年初観測が5回連続して前年人口を下回る最初の年を人口減、決算の死亡数が5年連続で出生数を上回る最初の観測年を自然減とした。合併後は観測対象外。最多人口の年は全期間の年初データから別途算出する。

| 国 | 通常の自然減 | 通常の人口減 | 地上移住停止時の人口減 |
|---|---:|---:|---:|
| イリス連邦 | 2084 | 2120 | 2084 |
| セレネ共和国 | 2083 | 2076 | 2078 |
| ルミナ同盟 | 2086 | 2086 | 2086 |
| ソレイユ帝国 | 2092 | 2071 | 2083 |
| アステラ連合 | 2090 | 2090 | 2097 |
| ヴェスタ共同体 | 2087 | 2099 | 2083 |

年齢構成固定の比較では2146年までにこの定義の自然減に入った初期国はなかった。都市人口の年齢構成が全て同じ配分で始まり、各地の医療、自動化、教育、不況、空室率が共通の式に入ることが同期の背景にある。国ごとの年齢構成の初期差や都市別の住宅費負担を検討する際には、自然減と純移動を別々に観測する。

## 第35版

[第35版の調査](population35.html) と [CSV](population35.csv) は同じ条件で第35版を計算した。初期6か国と後発4か国で1,236行。国際地上流入・流出は新旧とも全年度で世界合計が一致した。技術ツリーの変更や合併も結果に影響する。第34版の比較条件をそのまま第35版の効果量として読まないこと。

```sh
node_modules/.bin/rolldown src/sim/index.ts --format esm --file /tmp/v35.mjs
node scripts/population-study.mjs /tmp/v35.mjs /tmp/new2026.json 2226 2026
node scripts/population-study.mjs /tmp/v35.mjs /tmp/new77.json 2226 77
python3 scripts/population-report.py 35
```

見出しと注記は scripts/population-34.json と scripts/population-35.json に分析結果として固定した。再集計で結果が変わる場合は本文も更新する。

## 第36版

[死亡率・雇用改定後の推移](population36.html) と [年次CSV](population36.csv)。各版で介入なし。同じ名前でも領土や合併の時期は異なる。ゲーム内の年齢調整死亡率と同じ基準を使用。初年度の医療・介護は充足と仮定されるため、経年比較には初回決算後の観測が適する。寿命は封鎖・欠乏による直接死を除いた推計。人口・出生・死亡の集計は第35版と同じ。第35版には調整死亡率・寿命・都市圏外人口の列がない。

再現には第35版の入力を d619c2a から用意する。第36版の抽出器は旧版にも使用できる。

```sh
snapshot=$(mktemp -d)
git archive d619c2a src | tar -xf - -C "$snapshot"
node_modules/.bin/rolldown "$snapshot/src/sim/index.ts" --format esm --file /tmp/v35.mjs
node_modules/.bin/rolldown src/sim/index.ts --format esm --file /tmp/v36.mjs
for seed in 2026 77; do
  node scripts/population-study.mjs /tmp/v35.mjs /tmp/new$seed.json 2226 "$seed"
  node scripts/population-study.mjs /tmp/v36.mjs /tmp/final36-$seed.json 2226 "$seed" health
done
python3 scripts/health-report.py
```

## シード168の長期観測

[人口・国家消滅・GDPの調査と各CSVの読み方](../investigations/seed168.md) · [人口と死因](seed168.csv) · [国別指標](seed168-countries.csv) · [世界GDPとCPI](seed168-macro.csv) · [終盤の決算](seed168-gdp.csv) · [都市の人口収支](seed168-flows.csv)

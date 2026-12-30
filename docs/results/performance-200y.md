# 200年進行の処理時間と航路探索

対象は [main 41e48dd](https://github.com/itojum/solar-sim/tree/41e48dd)。シード0・42、介入なし、描画なし。実装変更に先立つ調査であり、以下の実験設定はゲームに適用していない。

**全期間で最も重いのは月次生産、後半に負荷が増すのは交易に伴う航路探索だった。** 月次生産と市場取引で全体の約41%を占める。後半の航路探索では、すでに解いた軌道を再計算する割合が小さい。まず、見積もり段階で不要と確定できる航路の特定を優先したい。

## 国数ほど計算時間が減らなかった理由

[独立判断の変更時のBench](https://github.com/itojum/solar-sim/actions/runs/52064104402) は各シードで両版を同一ランナー上で1回ずつ測った。国と有人拠点は別途、同じ版の `simulate` の200年時点から集計した。国は合併済みを除き、有人拠点は地球を含み、無人・放棄を除く。

| シード | 国 | 有人拠点 | BenchのCPU秒 | 差 |
|---|---:|---:|---:|---:|
| 0 | 41 → 18 | 66 → 69 | 188.94 → 185.94 | −1.6% |
| 42 | 39 → 19 | 65 → 70 | 269.49 → 255.35 | −5.2% |

[日次処理](../../src/sim/index.ts)は国ごとの計画を30日に分散する。一方、資源消費は毎日各拠点で、月次の雇用・製造・取引は各拠点や地域市場、品目、注文ごとに更新する。後半の追加計測で独立判定 `secede` と開戦判断 `diplomacy` の合計は各シードで0.1%未満だった。政策・予算を含む国関連処理すべての比率ではない。独立の有無は交易や人口の推移も変えるため、この比較だけで国を1つ減らした効果は算出できない。

## 200年全体の内訳

[標準プロファイル](../../scripts/profile.mjs) の `phases` を使用。V8が約2msごとに記録した位置を時間差で重み付けした推定値。各行は呼び出し先を含み、重複しない。200年の記録は77542f7で取得し、対象mainとシミュレーション・計測コードの一致を確認した。

| 処理 | シード0 | シード42 |
|---|---:|---:|
| [月次生産・雇用・企業決算](../../src/sim/accounts.ts) `productionMonth` | 24.3% | 24.4% |
| [市場取引・輸送手配](../../src/sim/commerce.ts) `commerce` | 17.2% | 16.6% |
| [長期試験の統計・検査・保存など](../../src/sim/longRun.ts) | 11.1% | 11.2% |
| 日次の資源収支 `economy` | 7.0% | 6.2% |
| [資源の取引先探索](../../src/sim/trade.ts) `exchange` | 5.2% | 6.0% |
| 経済統計の締め `closeAccounts` | 4.8% | 4.7% |
| メモリ回収 | 4.0% | 4.1% |
| 国家予算 `closeBudget` | 3.3% | 3.3% |
| その他（表示値の残差） | 23.1% | 23.5% |

「統計・検査・保存など」は `simulate` 内で日次進行の外側にある処理をまとめたもの。月ごとの履歴記録や360日ごとの検査も含む。11%すべてが保存時間とは言えず、ブラウザの描画負荷も含まない。

## 序盤と後半を分けて測る

20年・180年のセーブを読み込み、360日進めてから測定。Node.js v24.22.3、Linux、Xeon Platinum 8573C。以下の3通りの測定は目的と分母が異なる。

### 1. どの呼び出しが増えるか

各1,800日、V8のサンプリング間隔750µs。下表は全サンプルに対し呼び出しスタックに当該関数がある比率。各列のサンプル数は順に3,746、7,432、3,396、6,479。**親と子の値は加算できない。** 例として `groundMarket` は `commerce` に含まれ、航路計画は複数の処理から呼ばれる。

| 関数 | 0・序盤 | 0・後半 | 42・序盤 | 42・後半 |
|---|---:|---:|---:|---:|
| 月次生産 `productionMonth` | 39.2% | 24.3% | 38.9% | 26.5% |
| └ 製造 `manufacture` | 7.7% | 5.2% | 8.4% | 5.8% |
| └ 地域企業の決算 `reviewRegionalFirms` | 5.2% | 2.2% | 4.9% | 2.7% |
| 市場取引 `commerce` | 16.5% | 21.3% | 16.1% | 19.8% |
| └ 地上市場 `groundMarket` | 7.7% | 6.4% | 7.3% | 6.1% |
| └ 輸送手配 `shipOrder` | 2.0% | 6.6% | 2.1% | 6.2% |
| 資源交易 `exchange` | 4.0% | 7.0% | 4.8% | 9.4% |
| [航路計画](../../src/orbit/index.ts) `plan` | 2.4% | 8.7% | 2.8% | 10.2% |

後半の航路計画のうち、市場取引と資源交易から来たサンプルは合わせて両シードとも約92%。交易からの見積もりを調べる理由はここにある。月次生産では[需要予測](../../src/sim/products.ts)が後半の製造サンプルの約半分を占めた。生産の割合が下がっても、絶対時間の短縮を意味しない。

同じプロセスで0の序盤・後半、42の序盤・後半の順に測ったため、JITや航路キャッシュが次の区間に残り得る。以降は各条件を別プロセスに分けて再検証した。

### 2. 決算日にどれだけ集中するか

各900日、プロファイラと追加カウンタを無効化し、`step` 前後の `process.threadCpuUsage()` の差を集計した。通常日は870日、決算日は30日。数値はローカルでの各1回の参考値で、画面の待ち時間や別版との速度差ではない。

| シード・セーブ年 | 通常日平均 | 決算日平均 | 900日分のCPU時間に占める決算日 |
|---|---:|---:|---:|
| 0・20年 | 0.41 ms | 51.25 ms | 81.2% |
| 0・180年 | 0.97 ms | 70.75 ms | 71.5% |
| 42・20年 | 0.31 ms | 40.09 ms | 81.7% |
| 42・180年 | 0.95 ms | 67.89 ms | 71.2% |

後半は通常日も重くなる。決算日の集中を緩和する設計と、200年分の総計算量を減らす設計は別々に評価する必要がある。

### 3. 航路キャッシュの切り分け

[航路計画](../../src/orbit/index.ts)には2段の再利用がある。まず出発天体・到着天体・照会日・速度変更量の上限で最終結果を引く。見つからないときだけ `search` を呼び、出発日ごとの候補表を使う。表に候補を追加するとき、最初の解が無効なら飛行期間を1日延ばして再計算する。このため表の追加件数と[Lambert問題の計算](../../src/orbit/universal.ts)回数は異なる。

| シード・年 | 照会 | 探索 | 最終結果のヒット率 | 表への追加 | 探索用の軌道計算 | うち区間内で重複 |
|---|---:|---:|---:|---:|---:|---:|
| 0・20年 | 3,022 | 897 | 70.3% | 7,601 | 8,998 | 0 |
| 0・180年 | 11,084 | 3,432 | 69.0% | 61,954 | 78,255 | 1,109 |
| 42・20年 | 3,119 | 921 | 70.5% | 7,248 | 8,553 | 0 |
| 42・180年 | 10,006 | 3,394 | 66.1% | 70,744 | 89,091 | 2,464 |

各900日の合計。ヒット率は1 − 探索数 / 照会数。重複は出発天体・到着天体・出発日・飛行日数が同一の2回目以降。後半でも区間内重複は1.4%と2.8%。一方、**探索1回あたりの表への追加は両シードで約8件から18〜21件に増えた**。照会数が3倍以上になったうえ、探索1回で新たに解く候補も多くなっている。

#### 一時ビルドでの反証実験

出発日ごとの候補表 `columns` だけを1世代4,096件から8,192件に拡大した。[2世代キャッシュ](../../src/orbit/cache.ts)なので最大保持件数は各設定値の2倍。最終結果 `plans` の容量、探索順、飛行期間の候補は変えていない。

| 180年セーブ | 探索回数 | 軌道計算回数 | 回数の削減率 |
|---|---:|---:|---:|
| 0 | 3,432 → 3,432 | 78,255 → 75,328 | 3.7% |
| 42 | 3,394 → 3,394 | 89,091 → 84,185 | 5.5% |

序盤は両シードとも削減ゼロ。計測前の360日分もキャッシュに残すので、測定区間内の重複数を超える削減が起こり得る。各セーブで通常版・カウンタ追加版・容量拡大版の900日後の世界のJSONのSHA-256が一致した。途中の全履歴、最大メモリ、実行時間の改善は未検証。**3.7〜5.5%は軌道計算の回数に限った差**であり、容量変更の採用根拠には足りない。

## 次に試す順序

1. **交易の見積もり**。[資源交易](../../src/sim/trade.ts)はすでに候補を上位2件に絞り、[加工品取引](../../src/sim/commerce.ts)は荷役枠・予算を確認する。次は見積もり後の不成立を理由別に数える。船の発注や他の注文への副作用も確認し、結果を変えず前倒しできる判定を探す。
2. **月次生産**。製造の需要予測、地域企業の集約、雇用処理を分けて測る。更新がない場合に再利用できる計算を探し、技術更新、休止・再開、在庫変化の各ケースで検証する。製造全体の一律間引きは比較対象にしない。
3. **検証**。同じセーブで実行回数と世界の一致を確認し、変更前後の速度は[Bench](../testing/verification.md#計算時間github-actionsのbench)で比較する。キャッシュを増やす実験はメモリも測る。画面の引っ掛かりを評価する際は別途ブラウザでWorkerの応答時間と描画時間を測る。

## 再現手順

対象コミットのリポジトリ直下で `npm ci` 後に実行する。既存の保存と混ざらないよう専用の作業コピーを使う。

```bash
npm run -s simulate -- --years 200 --seeds 0,42 --every 20 > run.jsonl
```

- 全体の内訳は `saves/timing.json` の各シードの `phases`。[測定方法](../testing/verification.md#時間の内訳)も参照。
- 1,800日の追加プロファイルは下の通常版と同じセーブ・準備期間を使う。Nodeの `inspector/promises` で `Profiler.enable`、`Profiler.setSamplingInterval({interval:750})`、`Profiler.start` の順に呼び、1,800回の `step` 後に `Profiler.stop`。各ノードから親をたどり、対象関数が経路に1回以上あるノードの `hitCount` 合計を全ノードの合計で割る。バンドル後に同名関数があるため、軌道計画は `src/orbit/index.ts` 由来の `plan` を選ぶ。手元のビルドでは `plan$1`。この測定はサンプル数ベースで、全期間の時間差による重み付けとは異なる。
- 以下は900日の追加検証用。Node.js v24.22.3、Rolldown 1.6.0 で実行した。`base` の `us` が通常日・決算日の順の合計μs、`count` と `double` が回数の比較用。後者2つの時間には計測負荷が含まれる。各ファイルの `digest` を3条件で比較する。一時ディレクトリにのみ書き出し、ソース本体には変更を加えない。

<details>
<summary>計測用の一時ビルドと実行コマンド（Bash）</summary>

```bash
set -eu
tmp=$(mktemp -d ./.audit-XXXXXX)
echo "$tmp" >&2
cat > "$tmp/probe.ts" <<'TS'
import { step, START_DAY } from '../src/sim/index'
import { layOutWorld } from '../src/sim/shapes'
import { upgradeResearchSave } from '../src/sim/researchSave'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'
const [, , file, mode] = process.argv
const { world: w, version } = JSON.parse(gunzipSync(readFileSync(file)))
globalThis.stats = { plan: 0, miss: 0, cells: 0, solves: 0, unique: new Set() }
layOutWorld(w)
upgradeResearchSave(w, version)
for (let i = 0; i < 360; i++) step(w)
globalThis.stats = { plan: 0, miss: 0, cells: 0, solves: 0, unique: new Set() }
const days = [[], []]
for (let i = 0; i < 900; i++) {
  const start = process.threadCpuUsage()
  step(w)
  const { user, system } = process.threadCpuUsage(start)
  days[Number((w.day - START_DAY) % 30 === 0)].push(user + system)
}
const digest = createHash('sha256').update(JSON.stringify(w)).digest('hex')
const s = globalThis.stats
console.log(JSON.stringify({file, mode, digest, ...s, unique: s.unique.size,
  us: days.map(a => a.reduce((x,y) => x+y,0)), count: days.map(a => a.length)}))
TS
node --input-type=module - "$tmp" <<'JS'
import { rolldown } from 'rolldown'
const dir = process.argv[2]
for (const mode of ['base','count','double']) {
  const bundle = await rolldown({
    input: dir + '/probe.ts', platform: 'node',
    plugins: [{name: 'audit', transform(code, id) {
      if (mode === 'base' || !id.endsWith('/src/orbit/index.ts')) return
      function change(a,b) {
        if (code.split(a).length !== 2) throw Error(a)
        code = code.replace(a,b)
      }
      if (mode === 'double') change('Memo<Column>(4096)', 'Memo<Column>(8192)')
      change('let best = plans.get(key)', 'globalThis.stats.plan++; let best = plans.get(key)')
      change('if (best === undefined) best = plans.set',
        'if (best === undefined) globalThis.stats.miss++; if (best === undefined) best = plans.set')
      change('if (i === offers.length) offers.push',
        'if (i === offers.length) globalThis.stats.cells++; if (i === offers.length) offers.push')
      change('const solution = lambert(r1, r2, days, local)',
        'if (globalThis.stats) { globalThis.stats.solves++; globalThis.stats.unique.add([from,to,depart,days].join("/")) } const solution = lambert(r1, r2, days, local)')
      return code
    }}]
  })
  await bundle.write({file: dir + '/' + mode + '.mjs', format: 'esm'})
  await bundle.close()
}
JS
for mode in base count double; do
  for seed in 0 42; do
    for year in 20 180; do
      node "$tmp/$mode.mjs" "${SAVES:-saves}/seed$seed-$year.json.gz" "$mode"
    done
  done
done

```

</details>

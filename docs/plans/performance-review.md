# #452 性能改善の再評価

[従来の計画](monthly-soa.md) · [分割Bench](soa-architecture.md) · [測定方法](../testing/verification.md)

初回の基準は main（85604a9）。#488 統合後は 8bd5697 の経済モデルと日次進行を基準にする。既存の月次Workerを維持し、SoAの追加展開、Workerへの追加移管、Wasm化は保留する。

## スタックの評価

main → #476 → #477 → #478 → #479 → #480 → #481 → #482 → #483 → #484 → #485。#486 と #487 は #485 から分岐。実装 #476〜#486 は採用を見送り、#487 の計測基盤を独立させる。

過去の測定時点の総CPU差。各番号は検討時の先端、Benchリンクは測定した版。#478〜#484 は当時の直前段比、旧条件10年4シード各3回で全組の月別8指標と最終世界が一致。#477 のリンクはシード2026で他の3本は元PR参照。各行は別の比較なので足し合わせない。

|対象|Bench|判断|
|---|---|---|
|[#476 知識普及・再訓練](https://github.com/itojum/solar-sim/commit/5d4a2d33a71a4238d5dbb4f833636daf391f6619)|[初版は10年 −0.3%、200年 +3.76%。前月末基準への変更で月別指標が変化。同じ入力の同期→非同期は10年 +0.5%、200年 −0.04%で一致。](https://github.com/itojum/solar-sim/actions/runs/52939187781)|当月の技能計算を維持し、前月の入力作成と翌月適用を追加しない。|
|[#477 事業所・設備](https://github.com/itojum/solar-sim/commit/2deb41ffac51f75778e3a6e7a2aa4ee63fdff549)|[対 #476 で +3.47%。月別8指標と最終世界は一致。](https://github.com/itojum/solar-sim/actions/runs/52970961042)|所属索引・世代・復元の維持が必要。7432fe0 の −4.03% は既に遅くなった中間版比で、main にそのまま適用できない。閉鎖数の回帰検査を残す。|
|[#478 国・天体決算](https://github.com/itojum/solar-sim/commit/eb2556a95460c54b34e8477100d648e286830951)|[−2.3%](https://github.com/itojum/solar-sim/actions/runs/52995266130)|決算14項目の行対応と保存経路を増やす根拠が弱い。|
|[#479 設備・生産](https://github.com/itojum/solar-sim/commit/4680c6b2ce7f7d19f9fa8926af133d728c1e54f0)|[−0.5%](https://github.com/itojum/solar-sim/actions/runs/52995269860)|設備と地域生産で別の索引の整合性を保つ負担が残る。|
|[#480 地域企業](https://github.com/itojum/solar-sim/commit/ba43820fa2c14a0e05ed9421e6428a42b8870c7c)|[±0.0%](https://github.com/itojum/solar-sim/actions/runs/52995273561)|getter 削減は局所的な利点だが、先行する事業所列と企業行に依存する。|
|[#481 雇用・賃金](https://github.com/itojum/solar-sim/commit/52a2220f8c5d8d83812620769992c598a347bea7)|[−2.1%](https://github.com/itojum/solar-sim/actions/runs/52995277469)|15列の所属変更と雇用履歴の復元を維持する効果が未確認。|
|[#482 船舶](https://github.com/itojum/solar-sim/commit/3d8e1a8fca125f493017136b27157f4fa8b2d519)|[+2.2%](https://github.com/itojum/solar-sim/actions/runs/52995280918)|航海・決済・輸送にまたがる17列の更新管理が必要。|
|[#483 契約・貸付](https://github.com/itojum/solar-sim/commit/e3dcdf0917bde752bba573fd0b48d26a58d6d3ad)|[+2.4%](https://github.com/itojum/solar-sim/actions/runs/52995284496)|有効ID、行、期限索引の維持が必要。地上契約行再利用 dd8ddd3 は −4.6% と再測定 −2.5%。統合は −2.0%、−1.0%。単独候補として履歴に残し採用は保留。|
|[#484 人口・就業](https://github.com/itojum/solar-sim/commit/0e466cd74b196ca14358e301cd95fbfc937bf888)|[+2.3%](https://github.com/itojum/solar-sim/actions/runs/52995288005)|年齢・職種の更新と保存の変換を増やす。長期改善の裏付けもない。|
|[#485 保存・分析統合](https://github.com/itojum/solar-sim/commit/25cde13c8cdd07428141996ddc78870b448e2ba9)|[共有条件で #477 → 旧 #485 (2bbe512) は +4.4%、経過 +4.5%。16組一致。](https://github.com/itojum/solar-sim/actions/runs/53000599801)|7領域を統合するための展開処理。個別寄与は分離できず、旧スタックを外すと不要。|
|[#486 工場出資](https://github.com/itojum/solar-sim/commit/9f963121eb31386a41fd0c4453336682fc7fd784)|[旧 #485 比 −2.0%、経過 −2.1%。12組一致。](https://github.com/itojum/solar-sim/actions/runs/52989676947)|購入内の再利用は事業所索引に依存。連続購入で再計算するテストのみ main に移植。|
|[#487 Bench](https://github.com/itojum/solar-sim/commit/2fcdedd717d89fb2c70fb62574d262ffa6e20e77)|[同一版で非共有→共有 +0.4%、経過 +0.5%。16組一致。](https://github.com/itojum/solar-sim/actions/runs/53000480339)|計測条件の検証、順序の均等化、回帰試験、調査記録を main ベースに分離。ゲーム実装は変更しない。|

[技能の同一入力比較](https://github.com/itojum/solar-sim/actions/runs/52941586383)と[初版10年](https://github.com/itojum/solar-sim/actions/runs/52939186383)は異なる問いを扱う。#483 の[地上単独](https://github.com/itojum/solar-sim/actions/runs/53008670865)と[再測定](https://github.com/itojum/solar-sim/actions/runs/53010208739)は契約台帳が前提。main での高速化は未確認。

## 次の検証順

1. 通常のBenchと診断実行を分ける。シード・版・年代・世界規模を記録し、進行側とWorker別に工程の自己時間と子処理込み時間、月末の中央値・P95・P99、割当量・GC、同期代替を測る。候補数、実計算数、重複走査、失敗理由、キャッシュ命中・失効を同じ期間で対応付ける。短い標本のP99は件数と最大も併記する。
2. 生産・雇用・審査・投資の地域×事業所×品目別の走査、変更率、世界規模に対する増加率を測る。再計算を省ける入力と当月の資金・在庫・人員を切り分ける。
3. 地上取引は契約とスポットを分け、注文・候補・試行・決済・出荷を区別する。手動受入後の再決済で試行と決済が1対多になり得る。既存の noSpotFunds は予算、資金更新番号、閉鎖状態、残量と単価を確認する。追加与信、同月の入金、価格変更、在庫補正、順位を維持する。早期除外だけの効果は限定的で、[前回の地上版](https://github.com/itojum/solar-sim/actions/runs/53079459434)は +1.3%。契約とスポット両方で使う資金照会と出荷・記帳を分けて評価する。
4. 再計測し、残る高負荷処理でのみ並列化や配置変更を比較する。入力作成・転送・適用と索引維持を含める。

個別と統合を同一マシン上のActionsで比較する。日次進行・精度を維持し月別8指標と最終世界の完全一致を必須にする。10年±3%以内は差未確認。判定幅外でも再測定し、長期の規模に効く変更は200年でも評価する。

## #488 統合後の優先順位（#452）

[年代別診断](../testing/verification.md#年代別のts診断452) と並行して、生産・地域審査を先行する。旧mainの10年4シードの進行側142,470標本（idle込み）では、生産36.91%のうち地域の締め7.58%、雇用準備4.70%、製造4.16%。これらは進行側全体比。地上市場12.33%のうち契約経路4.20%、スポット4.90%。両経路の決済以下5.45%には出荷以下2.43%も含まれる。不成立率から削減可能時間は推定しない。終盤の負荷と実際に省ける自己時間に応じて調査順を入れ替える。

前貸しと地域支店の再集計は途中に在庫や資金の更新がある。更新を跨いだ流用を避け、同一工程内の重複と入力が変わらない範囲を探す。採掘負荷と操業倍率の最適化解除を抑えた #490 は[初回](https://github.com/itojum/solar-sim/actions/runs/53090890528) +0.7%、[追試](https://github.com/itojum/solar-sim/actions/runs/53093124135) −0.1%で終了。解除件数だけで採否を決めない。

既存のSoAとTS月次Workerを維持する。数値列を工程間で使い回せる場合に限って追加のSoAを検討し、索引維持と保存復元を含めて測る。Zig/Wasmは入力生成・転送・反映を含めた全期間のCPU時間と終盤の速度を[既存の採用基準](zig-wasm-migration.md)で判定する。

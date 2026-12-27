# 地域国家の初期名目GDP（#127）

[IMF DataMapper NGDPD](https://www.imf.org/external/datamapper/api/v1/NGDPD/2026) の2026年予測、当年価格、単位は百万米ドル（公表値の十億ドルを1000倍）。世界128,003,776に対し個別値合計127,910,741。欠測は除き、世界との差は構成比で配賦した。10地域はゲームの広域圏で、同名の単独国家やIMF公式地域と異なる。特に中国は東・東南アジアのうち日本以外、インドは南アジアを含む。

|地域|百万ドル|集計対象|
|---|---:|---|
|北アメリカ|38171874|USA CAN MEX BLZ CRI SLV GTM HND NIC PAN ATG ABW BHS BRB DMA DOM GRD HTI JAM PRI KNA LCA VCT TTO|
|南アメリカ|5319242|ARG BOL BRA CHL COL ECU GUY PRY PER SUR URY VEN|
|ヨーロッパ|29508251|ALB AND AUT BLR BEL BIH BGR HRV CYP CZE DNK EST FIN FRA DEU GRC HUN ISL IRL ITA UVK LVA LIE LTU LUX MLT MDA MNE NLD MKD NOR POL PRT ROU SMR SRB SVK SVN ESP SWE CHE UKR GBR|
|中東|5886013|ARM AZE BHR GEO IRN IRQ ISR JOR KWT LBN OMN QAT SAU SYR TUR ARE WBG YEM|
|インド|5185028|IND AFG BGD BTN MDV NPL PAK LKA|
|ロシア|3568045|RUS KAZ KGZ TJK TKM UZB|
|中国|29867452|CHN HKG MAC MNG TWN KOR BRN KHM IDN LAO MYS MMR PHL SGP THA TLS VNM|
|日本|4341986|JPN|
|オセアニア|2434165|AUS FJI KIR MHL FSM NRU NZL PLW PNG WSM SLB TON TUV VUT|
|アフリカ|3628685|SDN DZA AGO BEN BWA BFA BDI CPV CMR CAF TCD COM COD CIV DJI EGY GNQ ERI SWZ ETH GAB GHA GIN GNB KEN LSO LBR LBY MDG MWI MLI MRT MUS MAR MOZ NAM NER NGA COG RWA STP SEN SYC SLE SOM ZAF SSD TZA GMB TGO TUN UGA ZMB ZWE|

## 診断と検証

従来は世界全体に共通の換算率だけを設定し、人口や共通の設備仕様に強く依存した。予備計算の後半12期平均（各期は30日分を年換算）に対し calibration.ts で（地域目標−商業運輸の純額）÷ 国内生産の付加価値を求める。accounts.ts で初回以後も同倍率を適用。nationalAccounts.ts は現金収支と区別し評価差を分配・支出側に明示。初期値以後の生産量と価格変動はそのまま反映し、各期を統計に固定しない。

seed 2026、兆Cr。国内分換算前は倍率で割り戻した概算。初回決算は単月の年換算のため、日本で約25%下がる。2026、0とも開始時の目標比は誤差1e-10以内。実質GDPは共通基準価格のまま。

|地域|換算前概算|開始時＝配賦後目標|30日後|
|---|---:|---:|---:|
|北アメリカ|12.398|38.200|34.772|
|南アメリカ|8.152|5.323|5.178|
|ヨーロッパ|12.622|29.530|27.080|
|中東|7.148|5.890|5.904|
|アフリカ|26.206|3.631|3.404|
|インド|28.039|5.189|4.920|
|ロシア|3.167|3.571|3.439|
|中国|27.116|29.889|27.652|
|日本|2.600|4.345|3.239|
|オセアニア|0.947|2.436|2.370|

ランダム国家も内部に地域IDを持つため、randomNations が真の場合は明示的に対象外とした。関連6ファイルのうち初回に失敗したランダム国家の検査を修正後、calibration の8件はすべて成功。他の5ファイルは29件成功。

[Bench 200年](https://github.com/itojum/solar-sim/actions/runs/52055633792) は地域国家で実施（ランダム国家除外の追加前）。main比で2026は189.47秒から189.70秒（+0.1%）、0は179.17秒から192.20秒（+7.3%）。両方とも歴史は変化しており、同じ処理量の比較ではない。

## 200年の影響

Node 24.22.3 で npm run simulate -- --seeds 2026,0。main 47760df と 5543755 はともに終了コード0、異常0件、未発生項目なし。地域国家のみで、38591ee のランダム国家除外はこのモードに影響しない。ビルド成功。

|seed|名目GDP（兆Cr）|実質GDP（兆Cr）|地球外人口（百万人）|債務対GDP比|
|---|---:|---:|---:|---:|
|2026|1329.81 → 1293.00|614.61 → 614.58|104.66 → 100.84|8.2% → 38.1%|
|0|1276.62 → 1332.62|700.17 → 670.61|120.16 → 50.08|5.7% → 26.3%|

財政や信用の判断に用いる名目GDPも変化する。両例で債務比率が大きく上昇しており、表示だけの変更としては扱えない。2例から長期的な債務増加の必然性や個々の政策の寄与は判断できない。

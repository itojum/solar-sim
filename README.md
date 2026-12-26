# solar-sim

「太陽系文明史」は、太陽系に広がる国々の歴史を観察するブラウザゲーム。国家は自律的に行動し、プレイヤーは好きなときに介入できる。

## 起動

Vite、React、TypeScript の静的 SPA。Node.js 22.12 以降を使用。

```sh
npm ci
npm run dev
```

配信物は `npm run build` で `dist` に生成する。試験は `npm test` で実行する。セーブデータはブラウザ内に保存される。

## 文書

- [ゲーム仕様書](docs/references/README.md)　操作、天体、経済、外交、技術など、現在の仕様
- [長期検証](docs/verification.md)　長期試験の実行方法と測定記録
- [試験と描画の高速化](docs/performance.md)　試験の構成、測定結果
- [Cloudflareへの配信](docs/deployment.md)　配信の設定と制約
- [第42版の経済モデルと検証結果](docs/economy42.md)　最新版の変更点
- [実装計画](docs/technology-roadmap.md)　研究・産業・宇宙開発の計画
- [長期安定化の計画](docs/long-run-plan.md)　500年の試走で見つかった課題と改善の順序
- [ライセンスと素材の権利](docs/licensing.md)　適用範囲、素材ごとの条件
- 版ごとの実装メモは `docs/` 直下にある

## 出典

- https://ssd.jpl.nasa.gov/planets/approx_pos.html
- Solar System Scope, https://www.solarsystemscope.com/textures/ （CC BY 4.0 https://creativecommons.org/licenses/by/4.0/ ）。天体のテクスチャは縮小と陰影加工を施して利用。
- 冥王星の軌道は JPL Standish, Tables 8.10.3–4。地図は NASA / JHUAPL / SwRI [PIA11707](https://science.nasa.gov/photojournal/pluto-color-map/)。南半球の黒い範囲は未観測域。
- 半径は [JPL Planetary Physical Parameters](https://ssd.jpl.nasa.gov/planets/phys_par.html) と IAU 公称太陽半径。自転は向きと速度の差を見やすく圧縮しており、特定の日時の面の向きは再現しない。

## ライセンス

コードと文書は [MIT License](LICENSE)。画像には別の条件があり、MITの対象に含めない。CC BY 4.0の天体テクスチャを再利用するときは、上記の出典の表示が必要になる。素材ごとの条件は[ライセンスと素材の権利](docs/licensing.md)を参照。

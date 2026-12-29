# solar-sim

「太陽系文明史」は、太陽系に広がる国々の歴史を観察するブラウザゲーム。国家は自律的に行動し、プレイヤーは好きなときに介入できる。

## 起動

Vite、React、TypeScript の静的 SPA。Node.js 22.12 以降を使用。CIと同じ環境で検証するには [`.nvmrc`](.nvmrc) の版を使用。

```sh
npm ci
npm run dev
```

配信物は `npm run build` で `dist` に生成する。試験は `npm test` で実行する。mainとブランチの計算時間は、GitHub Actionsの[Bench](docs/verification.md#計算時間github-actionsのbench)で比べる。セーブデータはブラウザ内に保存される。

## 文書

- [ゲーム仕様書](docs/references/README.md)　操作、天体、経済、外交、技術など、現在の仕様
- [長期検証](docs/verification.md)　長期試験の実行方法と測定記録
- [試験と描画の高速化](docs/performance.md)　試験の構成、測定結果
- [Zig・WebAssemblyへの移行計画](docs/zig-wasm-migration.md)　計算の段階移行、自動試験、性能と採用の判断
- [Cloudflareへの配信](docs/deployment.md)　配信の設定と制約
- [第42版の経済モデルと検証結果](docs/economy42.md)　最新版の変更点
- [実装計画](docs/technology-roadmap.md)　研究・産業・宇宙開発の計画
- [職業・教育・産業の拡張計画](docs/occupation-economy-plan.md)　転職、地域インフラ、所得階層と性能目標
- [地域物価・企業向けサービス・住宅市場の設計案](docs/service-housing-plan.md)　バックオフィス、住宅投資と人口収容力
- [長期安定化の計画](docs/long-run-plan.md)　500年の試走で見つかった課題と改善の順序
- [ライセンスと素材の権利](docs/licensing.md)　適用範囲、素材ごとの条件
- 版ごとの実装メモは `docs/` 直下にある

## 出典

- https://ssd.jpl.nasa.gov/planets/approx_pos.html
- 冥王星の軌道は JPL Standish, Tables 8.10.3–4。
- 半径は [JPL Planetary Physical Parameters](https://ssd.jpl.nasa.gov/planets/phys_par.html) と IAU 公称太陽半径。自転は向きと速度の差を見やすく圧縮しており、特定の日時の面の向きは再現しない。

## ライセンス

コードと文書は [MIT License](LICENSE)。画像はMITの対象外で、出典と条件は[ライセンスと素材の権利](docs/licensing.md)にまとめている。

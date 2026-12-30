# solar-sim

「太陽系文明史」は、太陽系に広がる国々の歴史を観察するブラウザゲーム。国家は自律的に行動し、プレイヤーは好きなときに介入できる。

## 起動

Vite、React、TypeScript の静的 SPA。Node.js 22.12 以降を使用。CIと同じ環境で検証するには [`.nvmrc`](.nvmrc) の版を使用。

```sh
npm ci
npm run dev
```

配信物は `npm run build` で `dist` に生成する。試験は `npm test` で実行する。mainとブランチの計算時間は、GitHub Actionsの[Bench](docs/testing/verification.md#計算時間github-actionsのbench)で比べる。セーブデータはブラウザ内に保存される。

## 文書

- [ゲーム仕様書](docs/references/README.md)　操作、天体、経済、外交、技術など、現在の仕様
- [開発ガイド](docs/README.md)　設計、実装計画、調査、変更履歴
- [長期検証](docs/testing/verification.md)　CI、Bench、長期試験の手順
- [配信・ライセンス](docs/operations/README.md)　Cloudflare の設定と素材の利用条件

## 出典

- https://ssd.jpl.nasa.gov/planets/approx_pos.html
- 冥王星の軌道は JPL Standish, Tables 8.10.3–4。
- 半径は [JPL Planetary Physical Parameters](https://ssd.jpl.nasa.gov/planets/phys_par.html) と IAU 公称太陽半径。自転は向きと速度の差を見やすく圧縮しており、特定の日時の面の向きは再現しない。

## ライセンス

コードと文書は [MIT License](LICENSE)。画像はMITの対象外で、出典と条件は[ライセンスと素材の権利](docs/operations/licensing.md)にまとめている。

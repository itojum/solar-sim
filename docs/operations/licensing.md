# ライセンスと素材の権利

## 適用範囲

| 対象 | 条件 |
|---|---|
| コード、文書、`public/mark.svg` | [MIT License](../../LICENSE) |
| `public/maps` と `public/small` の画像（`pluto.jpg` を除く） | [Solar System Scope](https://www.solarsystemscope.com/textures/)、[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。縮小と陰影加工を施している |
| `public/maps/pluto.jpg`、`public/small/pluto.jpg` | NASA / JHUAPL / SwRI [PIA11707](https://science.nasa.gov/photojournal/pluto-color-map/)。NASAの画像利用条件に従う。南半球の黒い範囲は未観測域 |
| 宇宙背景 | オリジナルのCSS（`src/index.css`）。[MIT License](../../LICENSE) |
| 依存ライブラリ | 各ライブラリのライセンス |

画像を差し替えたり加えたりするときは、この表と、設定ダイアログの出典表示（`src/ui/Dialogs.tsx`）を更新する。CC BY 4.0の画像を再利用するときは、作者名、ライセンスへのリンク、改変の有無を示す必要がある。

## 配信物

ビルド時に、配信物に含まれるライブラリの著作権表示とライセンス全文を `dist/third-party-licenses.md` に書き出す。`vite.config.ts` の `build.license` で設定している。画面の設定ダイアログにある素材の出典表示は従来どおり。

`package.json` の `private` はnpmへの誤公開を防ぐ設定で、GitHubの公開範囲とは関係がない。

## 宇宙背景と地球画像の確認

宇宙画面とアトラスは共通のCSSグラデーションで星空を描く。地球の画像は天体IDからパスを組み立て、近景では `/maps/earth.jpg`、詳細欄のバナーや縮小表示では `/small/earth.jpg` を使う。Viteは未参照のファイルもコピーするため、出所未記録の旧背景と旧バナー画像はどちらも配信元の直下から削除した。従来の `Detail.tsx` では地球だけを例外としてルートの画像に切り替えていたが、他の惑星と同じ参照先に統一した。過去の版にある両画像はMITの対象外。

ビルド後に `dist/space.jpg` と `dist/earth.jpg` が存在せず、上記の地球画像2点が残ることを確認する。ブラウザで星空の上の文字と地球の描画を確認する。

## 検証

2026-12-26に `npm run build` を実行し、`dist/third-party-licenses.md` にreact、react-dom、scheduler、three、lucide-react、uplotの6件が載ることを確認した。シミュレーションの計算は変えていない。

#76 の変更後、ビルドと配信物の確認、UI・描画のテスト165件が成功した。Chromiumで太陽系の軌道とラベル、詳細欄の地球、惑星画面の地球と月を目視確認し、地球の縮小画像と近景画像がともにHTTP 200で読み込まれた。

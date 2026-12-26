# ライセンスと素材の権利

## 適用範囲

| 対象 | 条件 |
|---|---|
| コード、文書、`public/mark.svg` | [MIT License](../LICENSE) |
| `public/maps` と `public/small` の画像（`pluto.jpg` を除く） | [Solar System Scope](https://www.solarsystemscope.com/textures/)、[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。縮小と陰影加工を施している |
| `public/maps/pluto.jpg`、`public/small/pluto.jpg` | NASA / JHUAPL / SwRI [PIA11707](https://science.nasa.gov/photojournal/pluto-color-map/)。NASAの画像利用条件に従う。南半球の黒い範囲は未観測域 |
| `public/space.jpg`、`public/earth.jpg` | 出所の記録がない。MITの対象外で、再利用の許諾は示していない |
| 依存ライブラリ | 各ライブラリのライセンス |

画像を差し替えたり加えたりするときは、この表と、設定ダイアログの出典表示（`src/ui/Dialogs.tsx`）を更新する。CC BY 4.0の画像を再利用するときは、作者名、ライセンスへのリンク、改変の有無を示す必要がある。

## 配信物

ビルド時に、配信物に含まれるライブラリの著作権表示とライセンス全文を `dist/third-party-licenses.md` に書き出す。`vite.config.ts` の `build.license` で設定している。画面の設定ダイアログにある素材の出典表示は従来どおり。

`package.json` の `private` はnpmへの誤公開を防ぐ設定で、GitHubの公開範囲とは関係がない。

## 検証

2026-12-26に `npm run build` を実行し、`dist/third-party-licenses.md` にreact、react-dom、scheduler、three、lucide-react、uplotの6件が載ることを確認した。シミュレーションの計算は変えていない。

# kaku-rosen — 架空路線マップ（関東）

関東の地図の上に、架空の鉄道路線を引いて楽しむWebアプリです。

- 駅や通過点を置いて路線を描く（JR・私鉄・地下鉄・新幹線・モノレール、地上・高架・トンネル）
- 実在の駅に近づけると吸着し、乗換駅になる
- 駅を選んで「つなぐ」と、少し離れた実在の駅とも乗り換えられるようになり、乗り換え客が利用者数に加わる
- 駅ごとに、実在の路線やほかの架空路線への乗り入れ（直通運転）を選べる
- 急行・特急・快速などの優等列車を何種類か作り、名前と停車駅を自由に決められる。所要時間と乗降者数に反映
- 路線を選ぶと、停車駅・乗り換え・乗り入れが分かる縦長の路線図を表示
- 利用者数・建設費・費用便益比（B/C）の概算と、駅ごとの乗降者数の予想

## 遊ぶ

`架空路線マップ.html` をダウンロードして、ブラウザで開いてください。背景地図の表示にはインターネット接続が必要です。路線はブラウザの中に自動保存されます。

## 開発

```sh
npm ci
npm run dev     # 開発用サーバー
npm test        # 単体テスト
npm run build   # dist/index.html に1ファイルで出力
```

`架空路線マップ.html` は `dist/index.html` のコピーです。仕様と実装のメモは `CLAUDE.md` にあります。

## 注意

採算シミュレーションは遊ぶための概算です。根拠となる資料がなく仮に置いた値も含むので、実際の事業判断には使えません。

## データの出典とライセンス

| 内容 | 出典 | 条件 |
|---|---|---|
| 背景地図（表示時に読み込み、同梱なし） | [国土地理院 地理院タイル](https://maps.gsi.go.jp/development/ichiran.html) | 国土地理院の利用規約 |
| `src/stations.json`、`src/routes.json` | [station_database（Seo-4d696b75）](https://github.com/Seo-4d696b75/station_database) を関東に絞って加工 | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/deed.ja)。加工後のファイルも同じ条件 |
| `src/area.json` の人口・従業者 | 「令和2年国勢調査」「令和3年経済センサス‐活動調査」の地域メッシュ統計（総務省・経済産業省、[e-Stat](https://www.e-stat.go.jp/gis)）を加工して作成 | e-Statの利用ルール |
| `src/area.json` と `test/known-lines.json` の乗降客数 | [国土数値情報 駅別乗降客数](https://nlftp.mlit.go.jp/ksj/)（国土交通省）を加工して作成 | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.ja) |
| MapLibre GL JS（`架空路線マップ.html` に同梱） | [maplibre-gl-js](https://github.com/maplibre/maplibre-gl-js) | `licenses/maplibre-gl.txt` |

`架空路線マップ.html` には上のデータが含まれます。station_databaseは、READMEがCC BY 4.0、LICENSE.mdがCC BY-SA 4.0と食い違っているため、条件の厳しい後者として扱っています。

# Lawcal オフライン法令検索アプリ

[e-Gov法令検索](https://laws.e-gov.go.jp/)から入手した「すべての法令データ（XMLのみ）」を取り込み、**インターネットに接続せずに**法令の検索・閲覧ができる Windows 用デスクトップアプリです。

- 対応OS：Windows 11（64bit）
- 必要なもの：Microsoft Edge WebView2 Runtime（Windows 11 には通常インストール済み）
- 外部への通信は一切行いません。

## 主な機能

| メニュー | 機能 |
|---|---|
| 検索 | 法令名（略称・読み・法令番号を含む）または本文全文から検索。正規表現に対応し、スペース（全角・半角）区切りで AND 検索。法令種別（憲法・法律・政令・勅令・府省令・規則）で絞り込み。本文検索では改正附則を含めるかを選べます。 |
| ブックマーク | 法令をフォルダ（多階層）に分類して保存。ドラッグ＆ドロップで並べ替え・移動。 |
| 表示 | 複数タブで法令を表示。タブは左右2画面に並べられます（タブバー右端のボタン、またはタブを右側へドラッグ）。アウトライン（折り畳み・本文へのジャンプ・区分や条ごとの表示/非表示。本文との境目をドラッグして幅を変更）、本文内検索（Ctrl+F）、未施行版への切り替え。改正附則は最初は非表示です。 |
| 履歴 | 閲覧した法令の履歴と、マーカー・メモを付けた法令の一覧。 |
| 設定 | 表示フォント（端末にインストールされている日本語フォントから選択。既定は Noto Sans JP）・文字サイズ・背景色（標準／ペーパー風／ダーク）・本文中のカッコ書きを薄く表示・算用数字表示（条番号、編・章・節などの番号、本文中の「第〇条」などの参照）。法令データの登録、バックアップと復元。 |

本文の文字を選択すると、**マーカー（5色）**や**メモ**を付けられます。表示画面のツールバーにある「マーカー・メモの一覧」ボタンから一覧を確認できます。

### キーボード操作

| キー | 動作 |
|---|---|
| Ctrl+1〜5 | メニュー切り替え（検索／ブックマーク／表示／履歴／設定） |
| Ctrl+F | 本文内検索（表示画面） |
| Ctrl+T / Ctrl+W | 新しいタブ／タブを閉じる |
| Ctrl+Tab | 次のタブ |

## 使い方

1. インストーラー `Lawcal_1.0.0_x64-setup.exe` を実行します。「現在のユーザー」（管理者権限不要）か「すべてのユーザー」を選べます。
2. 別の端末などで e-Gov法令検索の「法令データ一括ダウンロード」から **すべての法令データ（XMLのみ）** の Zip ファイルを入手します。
3. Lawcal を起動し、**設定 → 法令データの登録** で Zip ファイルを選択します（数秒〜数十秒で完了します）。
   - 再度登録すると、法令データは上書きされます（ブックマーク等は残ります）。

### 正規表現について

検索には Rust の [regex](https://docs.rs/regex/latest/regex/#syntax) 構文を使います（例：`第[一二三]条`、`損害(賠償|補償)`、`個人情報.{0,10}提供`）。`.` は段落をまたいで一致しません。本文内検索（Ctrl+F）の正規表現は JavaScript の構文です。

## データの保存場所

すべて **インストール先フォルダの `data` フォルダ** に保存されます（EXE 単体で起動した場合は EXE と同じ場所の `data`）。

```
data\
  lawdata\laws.zip       取り込んだ法令データ（Zip のまま保存）
  lawdata\laws.json      法令一覧
  lawdata\fulltext.txt   本文検索用のテキスト
  userdata.json          ブックマーク・マーカー・メモ・履歴・設定（単一の JSON ファイル）
```

- マーカー・メモの位置は、法令 XML の構造上の場所（例：`MainProvision[]/Article[113]/Paragraph[1]`）と、その中での文字数で記録しています。
- **アンインストールすると `data` フォルダを含め、保存したデータはすべて削除されます。** 必要に応じて、事前に「設定 → バックアップを保存」を行ってください。
- バージョンアップ時はデータは保持されます。インストール済みのものより新しくないインストーラーを実行した場合は、インストールを中止します。

## 開発者向け情報

### 必要な環境

- Node.js 20 以上
- Rust（stable、`x86_64-pc-windows-msvc`）と Visual Studio Build Tools（C++）

### ビルド

```powershell
npm install
npm run tauri build
```

- 実行ファイル：`src-tauri\target\release\lawcal.exe`
- インストーラー：`src-tauri\target\release\bundle\nsis\Lawcal_1.0.0_x64-setup.exe`

開発中の起動は `npm run tauri dev` です。Rust の単体テストは `cd src-tauri; cargo test` で実行できます。実データでの取込・検索の確認は、環境変数 `LAWCAL_ZIP` に Zip のパスを指定して `cargo test --release -- --ignored` で実行できます。

### 構成

```
index.html                 画面の土台
src\                       画面（TypeScript / CSS）
  main.ts                  左側メニューと画面の切り替え
  app.ts                   画面どうしの連携（法令を開く等）
  api.ts                   バックエンド呼び出し
  store.ts                 ユーザーデータ（設定・ブックマーク・マーカー・履歴）
  views\                   各メニューの画面（search / bookmarks / viewer / history / settings）
  law\render.ts            法令 XML → HTML 変換とアウトライン作成
  law\lawtab.ts            法令表示タブ（ツールバー・アウトライン・本文）
  law\outline.ts           アウトライン
  law\highlight.ts         マーカー・メモ
  law\findbar.ts           本文内検索
  law\textmap.ts           本文の文字位置と画面上の位置の変換
  lib\                     小さな共通部品（DOM 補助・アイコン・漢数字変換）
  styles\                  app.css（画面全体）/ law.css（法令本文）
src-tauri\                 バックエンド（Rust）
  src\main.rs              起動（WebView2 の確認）
  src\lib.rs               画面から呼ばれる処理の一覧
  src\import.rs            法令データの取り込み
  src\search.rs            検索
  src\storage.rs           保存場所とファイルの読み書き
  windows\hooks.nsh        インストーラーの追加処理（バージョン確認・権限設定・データ削除）
  tauri.conf.json          アプリ・インストーラーの設定
```

使用技術：Tauri 2 / TypeScript / HTML / CSS（UI フレームワークなし）/ Vite。デザインは[デジタル庁デザインシステム](https://design.digital.go.jp/dads/)のカラー（プライマリー：Blue）に準拠し、画面のフォントは Noto Sans JP（Windows 11 に標準搭載。無い場合は BIZ UDPゴシック等）を使います。日本語フォントの一覧は DirectWrite で取得しています。

## ライセンス

- 本アプリ：[MIT License](LICENSE)
- 利用している第三者ソフトウェア：[THIRD_PARTY_LICENSES.txt](THIRD_PARTY_LICENSES.txt)
- 法令データは同梱していません。出典：e-Gov法令検索（デジタル庁）。表示内容の正確性は保証されません。正式な法令は官報等でご確認ください。

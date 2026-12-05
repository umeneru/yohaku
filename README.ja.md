# Yohaku.

ミニマルなテキストエディタ。

[English](./README.md)

![サムネ](./assets/yohaku_samune.png)

![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20Linux-blue)
![License](https://img.shields.io/badge/license-MIT-green)

## 特徴

- 2カラムレイアウト（ファイルエクスプローラー + テキストエディタ）
- 自動保存（1秒デバウンス）
- ファイルを切り替えても、スクロール位置とカーソル位置を保持し、再起動後も復元
- テキスト検索と置換（Ctrl+F）
- `.md` / `.markdown` ファイルのリッチMarkdown編集
  - 書式ツールバー、GFMテーブル、タスクリスト
  - 画像貼り付け（ローカルの `assets/` ディレクトリに保存）
  - 未対応構文はデータ損失を防ぐため自動的にプレーンテキスト編集へ切り替え
- ディレクトリ内キーワード検索
- ディレクトリのワークスペース設定
- グローバルホットキー対応（設定可能）
- 見出しアウトラインサイドバー（クリックでジャンプ、見出し文字は設定で変更可能）
- サイドバーの左右入れ替え（エクスプローラー/アウトラインの配置を設定で変更可能）

## ダウンロード

[Releases](https://github.com/umeneru/yohaku/releases) から Windows (.exe) / Linux (.AppImage) をダウンロードできます。

## 開発

### 必要な環境

- Node.js 22+
- npm

### セットアップ

```bash
git clone https://github.com/umeneru/yohaku.git
cd yohaku
npm install
```

### 開発サーバー起動

```bash
npm run dev
```

### ビルド

```bash
npm run build          # プロダクションビルド
npm run dist           # 配布用パッケージ作成（全プラットフォーム）
npm run dist:win       # Windows用配布パッケージ作成
```

## 技術スタック

- **Electron** - デスクトップアプリケーションフレームワーク
- **React 19** - UIライブラリ
- **Tiptap** - Markdownリッチエディタ
- **electron-vite** - ホットリロード対応ビルドツール
- **CSS Modules** - スコープ付きスタイリング

## プロジェクト構成

```
src/
├── main/            # メインプロセス（ファイル操作、IPC、ウィンドウ管理）
├── preload/         # プリロードスクリプト（contextBridge API）
└── renderer/        # レンダラープロセス（React UI）
    └── src/
        ├── components/
        │   ├── FileExplorer/   # ファイルツリー、検索、コンテキストメニュー
        │   ├── TextEditor/     # プレーンテキスト/Markdownエディタ、ツールバー、検索バー
        │   ├── HeadingOutline/ # 見出しアウトラインサイドバー
        │   └── Resizer/        # カラムリサイズ
        ├── context/            # AppContext（useReducer + Context API）
        └── App.jsx
```

## ライセンス

[MIT](LICENSE)

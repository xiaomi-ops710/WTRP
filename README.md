<div align="center">

  <!-- ヘッダーバナー -->
  <a href="https://github.com/xiaomi-ops710/WTRP">
    <img src="./docs/screenshots/banner.png" alt="WTRP - Windows Terminal Recovery Project" width="100%" />
  </a>

  <br />

  <!-- タイピングアニメーション見出し（JetBrains Mono） -->
  <a href="https://github.com/xiaomi-ops710/WTRP/releases/latest">
    <img src="https://readme-typing-svg.demolab.com?font=JetBrains+Mono&weight=600&size=18&duration=2600&pause=1200&color=00A8F3&center=true&vCenter=true&width=640&lines=TWRP-inspired+ADB+%2F+Fastboot+Launcher+for+Windows;Swipe+to+Flash+%E2%80%A2+Auto+Setup+%E2%80%A2+Run+Queue;Built-in+Gemini+AI+Crash+Log+Troubleshooting" alt="Typing SVG" />
  </a>

  <br />

  <!-- ステータスバッジ -->
  <p>
    <a href="https://github.com/xiaomi-ops710/WTRP/releases/latest">
      <img src="https://img.shields.io/github/v/release/xiaomi-ops710/WTRP?style=for-the-badge&color=0091EA&labelColor=1E1E1E&logo=github" alt="Latest Release" />
    </a>
    <a href="https://github.com/xiaomi-ops710/WTRP/releases/latest">
      <img src="https://img.shields.io/badge/Windows-10%20%2F%2011%20(x64)-0078D4?style=for-the-badge&labelColor=1E1E1E&logo=windows11&logoColor=white" alt="Windows 10/11" />
    </a>
    <a href="./LICENSE">
      <img src="https://img.shields.io/github/license/xiaomi-ops710/WTRP?style=for-the-badge&color=26A69A&labelColor=1E1E1E" alt="MIT License" />
    </a>
    <a href="https://github.com/xiaomi-ops710/WTRP/issues">
      <img src="https://img.shields.io/github/issues/xiaomi-ops710/WTRP?style=for-the-badge&color=FFA000&labelColor=1E1E1E&logo=github" alt="Issues" />
    </a>
  </p>

  <!-- メインボタン -->
  <p>
    <a href="https://github.com/xiaomi-ops710/WTRP/releases/latest">
      <img src="https://img.shields.io/badge/%E2%AC%87%20DOWNLOAD%20LATEST-WTRP--Setup--0.2.0--x64.exe-0091EA?style=for-the-badge&labelColor=121212" alt="Download Installer" />
    </a>
    &nbsp;
    <a href="#-screenshots">
      <img src="https://img.shields.io/badge/%F0%9F%93%B8%20SCREENSHOTS-GALLERY-333333?style=for-the-badge&labelColor=121212" alt="Screenshots" />
    </a>
    &nbsp;
    <a href="#-build-from-source">
      <img src="https://img.shields.io/badge/%F0%9F%9B%A0%20BUILD-SOURCE-333333?style=for-the-badge&labelColor=121212" alt="Build from Source" />
    </a>
  </p>

  <!-- 技術スタック -->
  <p>
    <img src="https://img.shields.io/badge/Electron-47848F?style=flat-square&logo=electron&logoColor=white" alt="Electron" />
    <img src="https://img.shields.io/badge/React-20232A?style=flat-square&logo=react&logoColor=61DAFB" alt="React" />
    <img src="https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
    <img src="https://img.shields.io/badge/Tailwind%20CSS-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white" alt="Tailwind CSS" />
    <img src="https://img.shields.io/badge/Vite-646CFF?style=flat-square&logo=vite&logoColor=white" alt="Vite" />
    <img src="https://img.shields.io/badge/Gemini%20API-8E75B2?style=flat-square&logo=googlegemini&logoColor=white" alt="Gemini API" />
  </p>

  <!-- クイックナビ -->
  <p>
    <sub>
      <a href="#-wtrp-とは">概要</a> •
      <a href="#-screenshots">スクリーンショット</a> •
      <a href="#-features">機能</a> •
      <a href="#-installation">インストール</a> •
      <a href="#-security">セキュリティ</a> •
      <a href="#-build-from-source">ビルド</a> •
      <a href="#-disclaimer">免責事項</a>
    </sub>
  </p>

</div>

---

## ⚡ WTRP とは

**WTRP（Windows Terminal Recovery Project）** は、カスタムリカバリ「TWRP」の操作感とビジュアルを Windows デスクトップへ持ち込んだ **ADB / Fastboot 自動化ランチャー** です。

コマンドの打ち間違いや別端末への誤フラッシュを防ぎながら、**右スワイプ確認・実行前コマンドプレビュー・Platform-Tools 自動導入・連続実行キュー・Gemini AI エラー解析・アプリ内自動更新** までを 1 つのフレームレス UI で完結できます。

---

## 📸 Screenshots

<table>
  <tr>
    <td align="center" width="33%">
      <img src="./docs/screenshots/home.png" alt="WTRP Home" width="240" /><br />
      <sub><b>Home</b> — TWRP 風 2×4 タイル</sub>
    </td>
    <td align="center" width="33%">
      <img src="./docs/screenshots/install.png" alt="WTRP Install" width="240" /><br />
      <sub><b>Install</b> — .zip 一覧＆Sideload</sub>
    </td>
    <td align="center" width="33%">
      <img src="./docs/screenshots/flash.png" alt="WTRP Flash" width="240" /><br />
      <sub><b>Flash</b> — コマンドプレビュー＆スワイプ実行</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="33%">
      <img src="./docs/screenshots/wipe.png" alt="WTRP Wipe" width="240" /><br />
      <sub><b>Wipe</b> — Factory Reset / Format Data</sub>
    </td>
    <td align="center" width="33%">
      <img src="./docs/screenshots/confirm.png" alt="WTRP Confirm Dialog" width="240" /><br />
      <sub><b>Confirm Dialog</b> — 右スワイプ確認</sub>
    </td>
    <td align="center" width="33%">
      <img src="./docs/screenshots/ai.png" alt="WTRP AI Assistant" width="240" /><br />
      <sub><b>AI Assistant</b> — Gemini 原因解析＆提案</sub>
    </td>
  </tr>
</table>

---

## ✨ Features

| カテゴリ | 主な機能 |
| :--- | :--- |
| **🎨 TWRP 風 UI & 起動演出** | フレームレス `StatusBar`（ドラッグ移動・右上 `— □ ×`）、3 秒スプラッシュ画面、外枠スキャン発光プログレスバー、初回環境チェックウィザード、ライブステータス表示 |
| **🛡️ 誤爆防止・Fastboot 最新構文** | 単一端末接続時は `-s` を付けず、同一モードで 2 台以上接続かつ選択時のみ `-s <serial>` を自動付与。Slot A/B は `<partition>_a` / `<partition>_b`、`vbmeta` オプションは `flash` 前置、A→B 連続書き込み（A 失敗時は停止）、実行前プレビューと `SwipeSlider` 右スワイプ確認、`yes` 入力式 Format Data |
| **📦 Install / Flash / Wipe** | `.zip` 一覧ソート＆ADB Sideload、`boot` / `init_boot` / `vendor_boot` / `recovery` / `vbmeta` / `dtbo` 対応、ファイル名からの自動パーティション選択、`fastboot -w`・Advanced Wipe、各種エラーの日本語ヒント表示 |
| **🔁 Add to Queue & 確実な停止** | 複数操作＋再起動後のモード遷移待機を順次実行。`taskkill /T /F`＋ストリーム破棄でハング中のコマンド（`< waiting for any device >` 等）も即中断可能。ADB サーバー再起動ボタンも搭載 |
| **🧲 ドラッグ＆ドロップ** | `.zip` → Install、`.img` → Flash（自動選択）、`.apk` → 確認付き `adb install`、Terminal / コンソール欄へのドロップ時はクォート付きパスをカーソル位置へ直接挿入 |
| **⚙️ 自動セットアップ & ドライバ診断** | 未検出時に Google 公式 `platform-tools` を自動ダウンロード・安全展開・ユーザー `Path` 追記・`adb start-server` まで実施。`pnputil` ベースの高速ドライバ診断と Windows Update「オプションの更新プログラム」（Google, Inc. 等）の検出・設定画面直通ボタンを搭載 |
| **🤖 Gemini AI 連携** | 現行テキスト用 6 モデル（`gemini-helium` 既定推奨 / `gemini-4-neon` / `gemini-4-carbon` / `gemini-3.8-flash` / `gemini-3.6-flash` / `gemini-3.5-flash-lite`）に厳選。クラッシュログ等からの「AIに質問」では原因解析と「推定原因」を表示し、通常のコマンド質問では推定原因を出さず過去ログも自動添付しない設計 |
| **🔄 アプリ内自動更新** | `electron-updater` により GitHub Releases から更新を確認・ダウンロード・再起動適用（コマンド / Queue 実行中は誤停止防止のため更新をブロック） |
| **🇯🇵 日本語環境配慮** | アプリ内 `spawn` 実行（`shell: false`）、CP932 / UTF-8 自動復号、日本語・スペース入り `TEMP` / `TMP` / `TMPDIR` の自動退避、対話型 `adb shell` 向け外部 `cmd.exe` フォールバック |

<details>
<summary><b>🔌 対応する接続状態イラスト（全 8 状態）</b></summary>

<br />

`StatusBar` 左上の接続表示をタップすると、実機画面をイメージしたイラストと確認ガイドを表示します。

- `disconnected`（未接続）
- `unauthorized`（USB デバッグ未許可）
- `offline`（通信応答なし）
- `adb-system`（通常起動 Android）
- `adb-recovery`（リカバリ画面）
- `adb-sideload`（ADB Sideload・ライブ進捗表示）
- `fastboot`（ブートローダー Fastboot）
- `fastbootd`（ユーザー空間 Fastbootd）

</details>

---

## 🚀 Installation

### 動作環境

- **OS**: Windows 10 / 11 (x64)
- **必須ツール**: Android SDK Platform-Tools（`adb.exe` / `fastboot.exe`）※初回セットアップ画面または Settings から自動ダウンロード・`Path` 設定できます。
- **任意**: Google AI Studio の Gemini API キー（AI 機能を使う場合のみ）

### インストール手順

1. [**GitHub Releases**](https://github.com/xiaomi-ops710/WTRP/releases/latest) から **`WTRP-Setup-0.2.0-x64.exe`** をダウンロードします。
2. 実行すると、管理者権限不要のユーザー領域へ自動でインストールされ、完了後に WTRP が起動します（初回はスプラッシュ画面のあとに初回セットアップウィザードが表示されます）。

> [!WARNING]
> **Windows SmartScreen の警告が出た場合**
>
> 本インストーラーは個人開発の未署名バイナリのため、初回実行時に「Windows によって PC が保護されました」と表示されることがあります。下の **SHA-256 ハッシュ検証** で一致を確認したうえで、**「詳細情報」→「実行」** を押して続行してください。

<details>
<summary><b>🔍 SHA-256 ハッシュ検証</b></summary>

<br />

PowerShell で以下を実行し、[**GitHub Releases**](https://github.com/xiaomi-ops710/WTRP/releases/latest) の該当バージョン本文に記載されている SHA-256 と一致することを確認してください。

```powershell
Get-FileHash .\WTRP-Setup-0.2.0-x64.exe -Algorithm SHA256
```

</details>

---

## 🔒 Security

- **API キーの暗号化**: Gemini API キーは Electron の `safeStorage`（Windows DPAPI）で `%APPDATA%\WTRP\secrets.json` へローカル暗号化保存されます。平文保存はせず、レンダラープロセスへ生キーを返しません。
- **直接通信**: AI 機能利用時はユーザーの端末から `generativelanguage.googleapis.com` へ直接通信し、第三者の中継サーバーは経由しません。
- **ログの自動マスク & 検証**: AI 送信前に Windows ユーザー名入りパスや端末シリアル番号を `<USER_PATH>` / `<SERIAL>` へ自動置換します。提案コマンドは自動実行されず、シェル演算子ブロック・プレースホルダー判定・右スワイプ確認を経て実行されます。
- **データ保持**: アップデートや再インストール時に設定・お気に入り・暗号化キーを失わないよう、アンインストール時に `%APPDATA%\WTRP` は自動削除されません。

---

## 🛠️ Build from Source

<details>
<summary><b>ローカル開発・インストーラービルド手順</b></summary>

<br />

前提: **Node.js**（v20 以上推奨、v24 動作確認済み）と **npm**

```powershell
# 依存関係のインストール
npm install

# 開発モード起動
npm run dev

# プロダクションビルド（TypeScript 検証 + Electron + Vite）
npm run build

# ローカル起動
npm start

# Windows x64 NSIS oneClick インストーラー生成 (release/ へ出力・公開なし)
npm run dist:win

# 生成されたインストーラーの SHA-256 ハッシュ確認
npm run hash:win
```

</details>

---

## ⚠️ Disclaimer

- 本ツールは **TWRP（Team Win Recovery Project）非公式** のオマージュ・リスペクト作品です。
- ブートローダーアンロック、カスタムリカバリ・ROM の書き込み、データ消去は端末の破損・文鎮化・保証失効を伴う場合があります。**すべて自己責任でご利用ください。**

---

## 📄 License

This project is licensed under the [**MIT License**](./LICENSE).

<div align="center">
  <br />
  <a href="https://github.com/xiaomi-ops710/WTRP">
    <img src="https://img.shields.io/badge/Made%20with-Electron%20%2B%20React-0091EA?style=flat-square&labelColor=1E1E1E" alt="Made with Electron and React" />
  </a>
</div>
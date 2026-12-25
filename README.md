<div align="center">

  <!-- ヘッダーバナー（docs/banner.png に保存して表示） -->
  <a href="https://github.com/xiaomi-ops710/WTRP">
    <img src="./docs/banner.png" alt="WTRP - Windows Terminal Recovery Project" width="100%" />
  </a>

  <br />

  <!-- フォント変更＆タイピングアニメーション（外部サービス: readme-typing-svg） -->
  <a href="https://github.com/xiaomi-ops710/WTRP/releases/latest">
    <img src="https://readme-typing-svg.demolab.com?font=JetBrains+Mono&weight=600&size=18&duration=2600&pause=1200&color=00A8F3&center=true&vCenter=true&width=640&lines=TWRP-inspired+ADB+%2F+Fastboot+Launcher+for+Windows;Swipe+to+Flash+%E2%80%A2+Multi-Device+-s+%E2%80%A2+Run+Queue;Built-in+Gemini+AI+Crash+Log+Troubleshooting" alt="Typing SVG" />
  </a>

  <br />

  <!-- ステータス・ダウンロードボタン群 -->
  <p>
    <a href="https://github.com/xiaomi-ops710/WTRP/releases/latest">
      <img src="https://img.shields.io/github/v/release/xiaomi-ops710/WTRP?style=for-the-badge&color=0091EA&labelColor=1E1E1E&logo=github" alt="Latest Release" />
    </a>
    <a href="https://github.com/xiaomi-ops710/WTRP/releases/latest">
      <img src="https://img.shields.io/badge/Windows-10%20%2F%2011%20(x64)-0078D4?style=for-the-badge&labelColor=1E1E1E&logo=windows11&logoColor=white" alt="Windows 10/11" />
    </a>
    <a href="./LICENSE">
      <img src="https://img.shields.io/github/license/xiaomi-ops710/WTRP?style=for-the-badge&color=26A69A&labelColor=1E1E1E" alt="License" />
    </a>
    <a href="https://github.com/xiaomi-ops710/WTRP/issues">
      <img src="https://img.shields.io/github/issues/xiaomi-ops710/WTRP?style=for-the-badge&color=FFA000&labelColor=1E1E1E&logo=github" alt="Issues" />
    </a>
  </p>

  <!-- メインCTAボタン -->
  <p>
    <a href="https://github.com/xiaomi-ops710/WTRP/releases/latest">
      <img src="https://img.shields.io/badge/%E2%AC%87%20DOWNLOAD%20INSTALLER-WTRP--Setup--0.1.0--x64.exe-0091EA?style=for-the-badge&labelColor=121212" alt="Download Installer" />
    </a>
    &nbsp;
    <a href="#-screenshots">
      <img src="https://img.shields.io/badge/%F0%9F%93%B8%20SCREENSHOTS-PREVIEW-333333?style=for-the-badge&labelColor=121212" alt="Screenshots" />
    </a>
    &nbsp;
    <a href="#-build-from-source">
      <img src="https://img.shields.io/badge/%F0%9F%9B%A0%20BUILD-SOURCE-333333?style=for-the-badge&labelColor=121212" alt="Build from Source" />
    </a>
  </p>

  <!-- 技術スタックバッジ -->
  <p>
    <img src="https://img.shields.io/badge/Electron-47848F?style=flat-square&logo=electron&logoColor=white" alt="Electron" />
    <img src="https://img.shields.io/badge/React-20232A?style=flat-square&logo=react&logoColor=61DAFB" alt="React" />
    <img src="https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
    <img src="https://img.shields.io/badge/Vite-646CFF?style=flat-square&logo=vite&logoColor=white" alt="Vite" />
    <img src="https://img.shields.io/badge/Gemini%20API-8E75B2?style=flat-square&logo=googlegemini&logoColor=white" alt="Gemini API" />
  </p>

  <p>
    <sub>
      <a href="#-features">機能</a> •
      <a href="#-screenshots">スクリーンショット</a> •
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

コマンドの打ち間違いや別端末への誤フラッシュを防ぎながら、**スワイプ確認・実行前コマンドプレビュー・複数端末 `-s` 自動付与・連続実行キュー・Gemini AI エラー解析** までを 1 つのフレームレス UI で完結できます。

---

## 📸 Screenshots

> 各ファイル名は `docs/screenshots/` 内の画像名に合わせて変更してください。

<table>
  <tr>
    <td align="center" width="33%">
      <img src="./docs/screenshots/home.png" alt="WTRP Home" width="240" /><br />
      <sub><b>Home</b> — TWRP 風 2×4 タイル</sub>
    </td>
    <td align="center" width="33%">
      <img src="./docs/screenshots/flash.png" alt="WTRP Flash" width="240" /><br />
      <sub><b>Flash</b> — コマンドプレビュー＆スワイプ実行</sub>
    </td>
    <td align="center" width="33%">
      <img src="./docs/screenshots/status.png" alt="WTRP Status Illustration" width="240" /><br />
      <sub><b>Status</b> — 全 8 状態の接続イラスト</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="33%">
      <img src="./docs/screenshots/splash.png" alt="WTRP Splash" width="240" /><br />
      <sub><b>Splash</b> — 起動ロゴ（クリックで即スキップ）</sub>
    </td>
    <td align="center" width="33%">
      <img src="./docs/screenshots/setup.png" alt="WTRP Setup" width="240" /><br />
      <sub><b>Initial Setup</b> — 発光プログレスバー</sub>
    </td>
    <td align="center" width="33%">
      <img src="./docs/screenshots/terminal.png" alt="WTRP Terminal" width="240" /><br />
      <sub><b>Terminal & Queue</b> — D&D・お気に入り対応</sub>
    </td>
  </tr>
</table>

---

## ✨ Features

| カテゴリ | 主な機能 |
| :--- | :--- |
| **🎨 TWRP ライク UI** | フレームレス `StatusBar`（右上 `— □ ×`）、3 秒スプラッシュ、動画準拠の外枠発光プログレスバー、ライブステータス縦スライド、全操作の右スワイプ確認 (`ConfirmDialog`) |
| **🛡️ 誤爆防止・安全性** | 複数端末セレクターによる `-s <serial>` 自動付与（`devices` 等には非付与）、実行前のコマンド全文プレビュー、`Format Data` の `yes` 入力確認、破壊的操作前のスワイプ一時停止 |
| **📦 Install / Flash** | `adb sideload`、`.img` ファイル名からのパーティション自動推測（`vendor_boot` / `init_boot` / `recovery` / `vbmeta` / `dtbo` / `boot`）、`vbmeta` フラグ指定、A/B 両スロット連続書き込み |
| **🔁 Add to Queue** | `flash` / `sideload` / `wipe` / `reboot` / `wait` / 任意コマンドをキューに積んで順次実行。エラー時は即停止し AI 解析へ接続 |
| **🧲 ドラッグ＆ドロップ** | `.zip` → Install、`.img` → Flash（自動推測）、`.apk` → 確認付き `adb install`、Terminal 上ではクォート付きパスを自動入力 |
| **🖥️ 診断・Device Info** | 全 8 状態の接続イラスト表示、Android / USB ドライバ簡易診断（仮想ネット除外）、デバイスマネージャー導線、ADB / `getvar all` の詳細タブ表示 |
| **🤖 Gemini AI 解析** | Crash / Error ログ・`dmesg` のワンクリック抽出 → シリアル・ユーザー名入りパスを自動マスクして AI Assistant へ直行 |
| **🇯🇵 日本語環境配慮** | アプリ内 `spawn` 実行、CP932 / UTF-8 自動復号、日本語・スペース入り `TEMP` フォルダの自動退避、`platform-tools` 自動検出 |

<details>
<summary><b>🔌 対応する接続状態イラスト（全 8 状態）</b></summary>

<br />

`StatusBar` 左上の接続表示をタップすると、実機画面をイメージしたイラストと対処ガイドを表示します。

- `disconnected`（未接続）
- `unauthorized`（USB デバッグ未許可ダイアログ）
- `offline`（通信応答なし）
- `adb-system`（通常起動 Android）
- `adb-recovery`（リカバリ画面）
- `adb-sideload`（ADB Sideload・実 `%` 連動バー）
- `fastboot`（ブートローダー Fastboot）
- `fastbootd`（ユーザー空間 Fastbootd メニュー）

</details>

---

## 🚀 Installation

### 動作環境

- **OS**: Windows 10 / 11 (x64)
- **必須ツール**: Android SDK Platform-Tools（`adb.exe` / `fastboot.exe`）※本アプリには同梱していません
- **任意**: Gemini API キー（AI 解析機能を使う場合のみ）

### 導入手順

1. [**Releases ページ**](https://github.com/xiaomi-ops710/WTRP/releases/latest) から **`WTRP-Setup-0.1.0-x64.exe`** をダウンロードします。
2. 実行してインストールします（ユーザー領域への `oneClick` 導入のため、通常は管理者権限不要です）。
3. 完了後に自動起動し、初回セットアップ画面が立ち上がります。

> [!WARNING]
> **Windows SmartScreen の警告が出た場合**
>
> 本アプリは個人開発の未署名アプリのため、初回起動時に「Windows によって PC が保護されました」と表示されることがあります。問題なければ **「詳細情報」→「実行」** をクリックしてください。不安な方は下の SHA-256 ハッシュ検証またはソースからのビルドをご利用ください。

<details>
<summary><b>🔍 SHA-256 ハッシュ検証（v0.1.0）</b></summary>

<br />

PowerShell でダウンロードしたファイルを検証できます：

```powershell
Get-FileHash .\WTRP-Setup-0.1.0-x64.exe -Algorithm SHA256
```

**期待値 (`WTRP-Setup-0.1.0-x64.exe` / 132.88 MB):**

```text
6124BACF070D79B2876AA586C31736912E9C6217A23F0603C0949E618AF7FDAD
```

</details>

---

## 🔒 Security

- **API キー保護**: Gemini API キーは Electron の `safeStorage`（Windows DPAPI）でローカル暗号化保存されます。外部の中継サーバーへは送信されません。
- **ログマスク**: AI Assistant へ送る前に、シリアル番号やユーザー名を含むファイルパスをマスク処理できます。
- **データ保持**: アンインストールや上書き更新時も、設定・暗号化キー・お気に入り・履歴は消去しない構成です（`%APPDATA%\WTRP`）。

---

## 🛠️ Build from Source

<details>
<summary><b>ローカル開発・インストーラービルド手順を展開</b></summary>

<br />

前提: **Node.js**（LTS 推奨）と **npm**

```powershell
git clone [https://github.com/xiaomi-ops710/WTRP.git](https://github.com/xiaomi-ops710/WTRP.git)
cd WTRP
npm install

# 開発ビルド & 起動
npm run build
npm start

# Windows x64 NSIS インストーラー生成 (release/ へ出力)
npm run dist:win
```

</details>

---

## ⚠️ Disclaimer

- 本ツールは **TWRP（Team Win Recovery Project）非公式** のリスペクト・オマージュ作品です。
- ブートローダーアンロック、カスタムリカバリ・ROM の書き込み、データ消去は端末の破損・文鎮化・保証失効を伴う可能性があります。**すべて自己責任でご利用ください。**

---

## 📄 License

This project is licensed under the [**MIT License**](./LICENSE).

<div align="center">
  <br />
  <a href="https://github.com/xiaomi-ops710/WTRP">
    <img src="https://img.shields.io/badge/Made%20with-Electron%20%2B%20React-0091EA?style=flat-square&labelColor=1E1E1E" alt="Made with Electron and React" />
  </a>
</div>

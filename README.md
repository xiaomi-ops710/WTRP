<div align="center">

  <!-- ヘッダーバナー -->
  <a href="https://github.com/xiaomi-ops710/WTRP">
    <img src="./docs/screenshots/banner.png" alt="WTRP - Windows Terminal Recovery Project" width="100%" />
  </a>

  <br />

  <!-- タイピングアニメーション見出し（JetBrains Mono） -->
  <a href="https://github.com/xiaomi-ops710/WTRP/releases/latest">
    <img src="https://readme-typing-svg.demolab.com?font=JetBrains+Mono&weight=600&size=18&duration=2600&pause=1200&color=00A8F3&center=true&vCenter=true&width=640&lines=TWRP-inspired+ADB+%2F+Fastboot+Launcher+for+Windows;Swipe+to+Flash+%E2%80%A2+Multi-Device+-s+%E2%80%A2+Run+Queue;Built-in+Gemini+AI+Crash+Log+Troubleshooting" alt="Typing SVG" />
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
      <img src="https://img.shields.io/badge/%E2%AC%87%20DOWNLOAD%20INSTALLER-WTRP--Setup--0.1.0--x64.exe-0091EA?style=for-the-badge&labelColor=121212" alt="Download Installer" />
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

コマンドの打ち間違いや別端末への誤フラッシュを防ぎながら、**右スワイプ確認・実行前コマンドプレビュー・複数端末 `-s` 自動付与・連続実行キュー・Gemini AI エラー解析** までを 1 つのフレームレス UI で完結できます。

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
| **🎨 TWRP 風 UI & 起動演出** | フレームレス `StatusBar`（ドラッグ移動・右上 `— □ ×`）、3 秒スプラッシュ画面、動画準拠の外枠スキャン発光 TWRP プログレスバー、初回環境チェックウィザード、ライブステータス表示 |
| **🛡️ 誤爆防止・安全性** | 複数端末セレクターによる `-s <serial>` 自動付与（切断時の勝手な切替を防止）、全重要操作の実引数 100% 一致コマンドプレビュー、右スワイプ確認 (`SwipeSlider`)、`yes` 入力式 Format Data |
| **📦 Install / Flash / Wipe** | `.zip` 一覧ソート＆ADB Sideload、`boot` / `init_boot` / `vendor_boot` / `recovery` / `vbmeta`（`--disable-verity` / `--disable-verification`）/ `dtbo` 対応、ファイル名からの自動パーティション選択、A→B 両スロット連続書き込み（A 失敗時即停止）、`fastboot -w`・Advanced Wipe |
| **🔁 Add to Queue** | 複数操作＋再起動後のモード遷移待機をキューで順次実行。破壊的操作ごとのスワイプ確認・エラー時即停止に対応 |
| **🧲 ドラッグ＆ドロップ** | `.zip` → Install、`.img` → Flash（自動選択）、`.apk` → 確認付き `adb install`、Terminal / コンソール欄へのドロップ時はクォート付きパスをカーソル位置へ直接挿入 |
| **🖥️ 診断・Device Info** | 全 8 状態の接続イラスト表示＆確認ガイド、接続モード別コマンド自動フィルタ、ADB / Fastboot 詳細情報（4 タブ）、コマンドお気に入り＆履歴、Windows Android / USB ドライバ簡易診断（仮想ネット除外済み） |
| **🤖 Gemini AI 連携** | クラッシュログ（`logcat -b crash` / `*:E` / `dmesg`）を引き継いで原因分析・コマンド提案を取得。提案コマンドは自動実行されず、検証＋右スワイプ確認後に実行 |
| **🇯🇵 日本語環境配慮** | アプリ内完結 `spawn` 実行（`shell: false`）、CP932 / UTF-8 自動復号、日本語・スペース入り `TEMP` / `TMP` / `TMPDIR` の自動退避、`platform-tools` 自動検出、対話型 `adb shell` 向け外部 `cmd.exe` フォールバック |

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
- **必須ツール**: Android SDK Platform-Tools（`adb.exe` / `fastboot.exe`）※本アプリには同梱していません。初回セットアップまたは Settings の「自動検出」／「参照」から指定してください。
- **任意**: Google AI Studio の Gemini API キー（AI 機能を使う場合のみ）

### インストール手順

1. [**GitHub Releases**](https://github.com/xiaomi-ops710/WTRP/releases/latest) から **`WTRP-Setup-0.1.0-x64.exe`** をダウンロードします。
2. 実行すると、管理者権限不要のユーザー領域へ自動でインストールされ、完了後に WTRP が起動します（初回はスプラッシュ画面のあとに初回セットアップウィザードが表示されます）。

> [!WARNING]
> **Windows SmartScreen の警告が出た場合**
>
> 本インストーラーは個人開発の未署名バイナリのため、初回実行時に「Windows によって PC が保護されました」と表示されることがあります。下の **SHA-256 ハッシュ検証** で一致を確認したうえで、**「詳細情報」→「実行」** を押して続行してください。

<details>
<summary><b>🔍 SHA-256 ハッシュ検証（v0.1.0）</b></summary>

<br />

PowerShell で以下を実行し、GitHub Releases に記載のハッシュと一致するか確認してください。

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

- **API キーの暗号化**: Gemini API キーは Electron の `safeStorage`（Windows DPAPI）で `%APPDATA%\WTRP\secrets.json` へローカル暗号化保存されます。平文保存はせず、レンダラープロセスへ生キーを返しません。
- **直接通信**: AI 機能利用時はユーザーの端末から `generativelanguage.googleapis.com` へ直接通信し、第三者の中継サーバーは経由しません。
- **ログの自動マスク**: デフォルト ON の設定により、AI 送信前に Windows ユーザー名入りパスや端末シリアル番号を `<USER_PATH>` / `<SERIAL>` へ自動置換します。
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

# Windows x64 NSIS oneClick インストーラー生成 (release/ へ出力)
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

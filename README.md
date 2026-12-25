# WTRP (Windows Terminal Recovery Project)

Windows 10 / 11 向けの TWRP 風 **ADB / Fastboot 自動化ランチャー**（Electron + React + TypeScript + Tailwind CSS）。  
カスタムリカバリ（TWRP）の操作感をそのままデスクトップへ持ち込み、安全確認（右スワイプ確認・事前コマンドプレビュー・複数端末 `-s` 自動指定）とアプリ内完結のログ実行・Gemini AI トラブルシューティングを統合しています。

---

## 主な機能

- **TWRP 風 UI & 初回セットアップ**
  - フレームレスステータスバー（ドラッグ移動・右上 `— □ ×`）、3 秒起動画面、動画準拠の外枠スキャン発光 TWRP プログレスバー、初回環境チェックウィザードを搭載。
  - 左上ステータスをタップすると、全 8 状態（未接続 / 未許可 / Offline / ADB System / ADB Recovery / ADB Sideload / Fastboot / Fastbootd）の接続図と確認ガイドを表示。
- **アプリ内完結コマンド実行 (`spawn`, `shell: false`)**
  - 日本語・全角スペース・記号を含むパスを安全に扱い、CP932 / UTF-8 の自動フォールバック復号に対応。
  - `TEMP` / `TMP` / `TMPDIR` に日本語やスペースが含まれる場合は、子プロセスのみ英数字一時フォルダへ自動退避し、`fastboot -w`（`make_f2fs` 等）の互換性を確保。
  - 対話型 `adb shell` 向けの外部 `cmd.exe` フォールバックも維持。
- **Install / Wipe / Flash / Reboot / Queue**
  - **Install**: `.zip` ファイル一覧ソート、ADB Sideload 実行＆ライブ進捗表示。
  - **Flash**: `boot` / `init_boot` / `vendor_boot` / `recovery` / `vbmeta`（`--disable-verity` / `--disable-verification`）/ `dtbo` 対応、ファイル名からの自動パーティション選択、A→B 両スロット連続書き込み（A 失敗時即停止）。
  - **Wipe**: `fastboot -w`、Advanced Wipe、本家 TWRP 準拠の `yes` 入力式 Format Data。
  - **Queue（Add to Queue）**: 複数操作＋再起動後のモード遷移待機を順次実行（破壊的操作ごとのスワイプ確認・エラー時即停止）。
  - **誤爆防止**: すべての重要操作で実引数 100% 一致のコマンドプレビューを表示し、右スワイプ確認（`SwipeSlider`）を必須化。
- **複数端末セレクター & D&D**
  - 複数端末接続時は対象端末を明示選択して `-s <serial>` を自動付与（切断時は別端末へ勝手に切り替えず警告）。
  - `.zip` / `.img` / `.apk` のドラッグ＆ドロップ自動振り分けに加え、Terminal / ログコンソールへのドロップ時はクォート付きパスをカーソル位置へ直接挿入。
- **Device Info / Terminal / ドライバ診断**
  - 接続モードに応じたコマンド自動フィルタ、ADB / Fastboot 詳細端末情報（4 タブ）、コマンドお気に入り＆履歴、Windows Android / USB ドライバ簡易診断（仮想ネットワークアダプター除外済み）。
- **AI Assistant（Gemini API 連携）**
  - ログエラーやクラッシュログ（`logcat -b crash` / `*:E` / `dmesg`）を引き継いで原因分析・コマンド提案を受けられます。
  - 提案コマンドは自動実行されず、必ず検証＋右スワイプ確認を経て実行されます。

---

## 動作環境

- **OS**: Windows 10 / 11 (x64)
- **必須ツール**: Android SDK Platform-Tools（`adb.exe` / `fastboot.exe`）を別途ご用意ください。  
  ※本アプリに `platform-tools` は同梱されていません。初回セットアップまたは Settings の「自動検出」／「参照」からフォルダを指定してください。
- **任意**: Gemini AI 機能を使用する場合は Google AI Studio の Gemini API キー。

---

## インストール手順（Windows 向けインストーラー）

1. GitHub Releases から `WTRP-Setup-<version>-x64.exe` をダウンロードします。
2. ダウンロードした `.exe` をダブルクリックすると、管理者権限不要のユーザー領域へ自動でインストールされ、完了後に WTRP が起動します（初回起動時はスプラッシュ画面の後に初回セットアップ画面が表示されます）。

### Windows SmartScreen の警告が表示された場合

本インストーラーは個人開発の未署名バイナリのため、初回実行時に **「Windows によって PC が保護されました」**（Microsoft Defender SmartScreen）の警告画面が表示される場合があります。

1. 配布元の公式 GitHub Releases から取得したファイルであることを確認し、下記の **SHA-256 ハッシュ検証** を行ってください。
2. 警告ダイアログの **「詳細情報」** をクリックし、表示された **「実行」** を押して続行してください。

### SHA-256 ハッシュ検証方法

PowerShell で以下を実行し、GitHub Releases に記載の SHA-256 ハッシュと一致することを確認してください。

```powershell
Get-FileHash .\WTRP-Setup-0.1.0-x64.exe -Algorithm SHA256
```

---

## セキュリティとプライバシー

- **Gemini API キーの保護**: API キーは Electron の `safeStorage`（Windows ユーザー単位の DPAPI 暗号化）を用いてローカルの `%APPDATA%\WTRP\secrets.json` へ暗号化保存されます。平文保存は行わず、レンダラープロセスへ生キーを返しません。
- **直接通信**: AI 機能利用時はユーザーの端末から Google Gemini REST API（`generativelanguage.googleapis.com`）へ直接通信します。第三者の中継サーバーへは送信されません。
- **ログの自動マスク**: デフォルト ON の設定により、AI 送信前に Windows ユーザー名入りパスや端末シリアル番号を伏せ字（`<USER_PATH>` / `<SERIAL>`）へ自動置換します。
- **アンインストール時のデータ保持**: アップデートや再インストール時に設定・お気に入り・暗号化キーが消えないよう、`%APPDATA%\WTRP` はアンインストール時に自動削除されません。

---

## ソースからのビルド手順

Node.js (v20 以上推奨、v24 動作確認済み) と npm が必要です。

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

---

## ライセンス

ライセンスは現時点で未指定です。パブリック公開前にプロジェクト方針に合った `LICENSE` ファイルを追加してください。

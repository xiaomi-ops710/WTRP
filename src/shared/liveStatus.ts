export type LiveStatusTone = 'running' | 'success' | 'error' | 'aborted';

export type LiveStatusState = {
  text: string;
  tone: LiveStatusTone;
} | null;

export function formatPartitionJa(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/^['"`]|['"`]$/g, '')
    .replace(/_[ab]$/, '');

  switch (cleaned) {
    case 'recovery':
      return 'リカバリー';
    case 'userdata':
      return 'データ';
    case 'cache':
      return 'キャッシュ';
    case 'metadata':
      return 'メタデータ';
    default:
      return cleaned || 'イメージ';
  }
}

export function deriveInitialLiveStatus(
  commandDisplay: string,
  tool: 'adb' | 'fastboot' | 'mixed',
  title?: string
): string {
  const cmd = `${commandDisplay}`.trim();
  const lower = cmd.toLowerCase();
  const lowerTitle = (title ?? '').toLowerCase();

  // fastboot flash <partition>
  const flashMatch = lower.match(/\bflash\s+([a-z0-9_-]+)/);
  if (flashMatch) {
    return `${formatPartitionJa(flashMatch[1])}を送信中`;
  }

  // fastboot boot <img...>
  if (/^fastboot\b.*\bboot\s+/.test(lower)) {
    return 'イメージを一時起動中';
  }

  // adb / fastboot reboot (check before sideload so `adb reboot sideload` maps cleanly)
  if (/\breboot\b/.test(lower)) {
    if (/\breboot\s+recovery\b/.test(lower)) return 'リカバリーへ再起動中';
    if (/\breboot\s+bootloader\b/.test(lower)) return 'ブートローダーへ再起動中';
    if (/\breboot\s+fastboot\b/.test(lower)) return 'Fastbootdへ再起動中';
    if (/\breboot\s+sideload\b/.test(lower)) return 'Sideloadへ再起動中';
    return 'システムへ再起動中';
  }

  // adb sideload
  if (/\bsideload\b/.test(lower) || lowerTitle.includes('sideload')) {
    return 'ROMを送信中';
  }

  // fastboot -w
  if (/^fastboot\b/.test(lower) && /(?:^|\s)-w(?:\s|$)/.test(lower)) {
    return 'データを初期化中';
  }

  // fastboot erase <partition>
  const eraseMatch = lower.match(/\berase\s+([a-z0-9_-]+)/);
  if (eraseMatch) {
    return `${formatPartitionJa(eraseMatch[1])}を消去中`;
  }

  // adb install
  if (/^adb\b.*\binstall\b/.test(lower)) {
    return 'APKをインストール中';
  }

  // logcat / dmesg
  if (/\b(?:logcat|dmesg)\b/.test(lower)) {
    return 'ログを取得中';
  }

  // getvar / getprop / devices / version
  if (/\b(?:getvar|getprop|devices|--version|version)\b/.test(lower)) {
    return 'デバイス情報を取得中';
  }

  // adb push / pull
  if (/^adb\b.*\bpush\b/.test(lower)) {
    return 'ファイルを送信中';
  }
  if (/^adb\b.*\bpull\b/.test(lower)) {
    return 'ファイルを取得中';
  }

  return `${tool === 'mixed' ? 'ツール' : tool.toUpperCase()}を実行中`;
}

export function deriveLiveStatusFromLogLine(
  line: string,
  commandDisplay: string
): string | null {
  const trimmed = line.trim();
  if (!trimmed) return null;

  const lowerCmd = commandDisplay.toLowerCase();

  // Waiting for device / sideload (frequently hangs if cable/driver missing)
  if (/waiting for (?:any )?device|waiting for sideload/i.test(trimmed)) {
    return '端末の応答を待機中…';
  }

  // fastboot: Sending 'recovery' (65536 KB)
  const sendingMatch = trimmed.match(/\bSending\s+(?:sparse\s+)?'([^']+)'/i);
  if (sendingMatch) {
    return `${formatPartitionJa(sendingMatch[1])}を送信中`;
  }

  // fastboot: Writing 'recovery'
  const writingMatch = trimmed.match(/\bWriting\s+'([^']+)'/i);
  if (writingMatch) {
    return `${formatPartitionJa(writingMatch[1])}を書き込み中`;
  }

  // fastboot: Erasing 'userdata'
  const erasingMatch = trimmed.match(/\bErasing\s+'([^']+)'/i);
  if (erasingMatch) {
    const part = erasingMatch[1].toLowerCase();
    if (/(?:^|\s)-w(?:\s|$)/.test(lowerCmd) && part.startsWith('userdata')) {
      return 'データを初期化中';
    }
    return `${formatPartitionJa(part)}を消去中`;
  }

  // filesystem creation
  if (/\b(?:Creating filesystem|mke2fs|mkfs\.f2fs)\b/i.test(trimmed)) {
    return 'ファイルシステムを作成中';
  }

  // adb sideload transfer & write phases
  if (/\bserving:/i.test(trimmed)) {
    return 'ROMを送信中';
  }
  if (
    lowerCmd.includes('sideload') &&
    /\b(?:Total xfer|verifying update|patching|installing update|flashing)\b/i.test(trimmed)
  ) {
    return 'ROMを書き込み中';
  }

  // adb install
  if (/Performing Streamed Install/i.test(trimmed)) {
    return 'APKをインストール中';
  }

  return null;
}

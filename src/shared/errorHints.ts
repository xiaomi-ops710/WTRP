/**
 * Map common ADB / Fastboot error outputs to concise, actionable Japanese hints.
 */
export function deriveFriendlyCommandErrorHint(
  outputText: string,
  displayCommand?: string
): string | null {
  const text = `${outputText ?? ''}`;
  const lowerCmd = (displayCommand ?? '').toLowerCase();

  if (
    /no such partition|partition does not exist|cannot find partition|partition table doesn't exist/i.test(
      text
    )
  ) {
    if (/_[ab]\b/.test(lowerCmd)) {
      return 'この端末にスロット別パーティション（_a / _b）が存在しない、または Fastbootd モードでの実行が必要な可能性があります。Slot を「自動」に変更するか、boot / vendor_boot / init_boot を確認してください。';
    }
    return '指定したパーティションが存在しない、または Fastbootd モード（fastboot reboot fastboot）での実行が必要な可能性があります。パーティション名と接続モードを確認してください。';
  }

  if (
    /not allowed in locked state|flashing is not allowed in lock state|device is locked|remote:\s*'?locked'?/i.test(
      text
    )
  ) {
    return 'ブートローダーがロックされているため書き込みできません。開発者向けオプションの OEM ロック解除とブートローダーアンロックが必要です。';
  }

  if (
    /status read failed|too many links|write to device failed|command write failed|failed\s*\(command write failed/i.test(
      text
    )
  ) {
    return 'USB 通信が中断されました。PC 本体の USB 2.0 ポートへ直挿しし、データ通信対応ケーブルに変更して再試行してください。';
  }

  if (/make_f2fs failed|cannot generate image for userdata/i.test(text)) {
    return 'make_f2fs によるデータ領域作成に失敗しました。platform-tools を C:\\platform-tools 等の英数字パスへ移動するか、リカバリの Format Data を利用してください。';
  }

  if (/more than one device/i.test(text)) {
    return '複数の端末が接続されています。上部ステータスバーから対象端末を選択してください。';
  }

  if (/device unauthorized|unauthorized/i.test(text)) {
    return 'USB デバッグが未許可です。端末画面の「USB デバッグを許可しますか？」を承認してください。';
  }

  if (/device offline/i.test(text)) {
    return '端末が offline 状態です。USB ケーブルを抜き差しするか、「ADB サーバー再起動」を試してください。';
  }

  if (/cannot load\b|failed to open\b|no such file or directory/i.test(text)) {
    return '指定されたファイルを開けませんでした。パスが存在するか、不要な引用符やアクセス制限がないか確認してください。';
  }

  if (/waiting for any device|waiting for device/i.test(text)) {
    return '端末からの応答が検出できませんでした。USB 接続・ドライバ状態（デバイスマネージャー / オプションの更新プログラム）を確認してください。';
  }

  return null;
}

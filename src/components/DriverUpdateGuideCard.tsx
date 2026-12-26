import { useEffect, useRef, useState } from 'react';
import { WindowsUpdateDriverCheckResult } from '../shared/types';
import { useToast } from '../hooks/useToast';
import { Icon } from './Icon';

interface DriverUpdateGuideCardProps {
  compact?: boolean;
  initialUpdateResult?: WindowsUpdateDriverCheckResult | null;
  onRefreshDevice?: () => void;
}

/**
 * Shared Windows Update Optional Updates (Google, Inc. Android / Bootloader Driver)
 * check + 5-step manual guide + explicit user-click UAC auto-install helper.
 */
export function DriverUpdateGuideCard({
  compact = false,
  initialUpdateResult = null,
  onRefreshDevice,
}: DriverUpdateGuideCardProps) {
  const { showToast } = useToast();
  const [checkingWu, setCheckingWu] = useState(false);
  const [installingWu, setInstallingWu] = useState(false);
  const [wuResult, setWuResult] = useState<WindowsUpdateDriverCheckResult | null>(
    initialUpdateResult
  );
  const [guideOpen, setGuideOpen] = useState(!compact);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (initialUpdateResult) {
      setWuResult(initialUpdateResult);
    }
  }, [initialUpdateResult]);

  const handleOpenOptionalUpdates = async () => {
    const res = await window.electronAPI?.openWindowsUpdateOptionalUpdates?.();
    if (res && !res.ok) {
      showToast({
        tone: 'error',
        message: res.message ?? 'Windows Update 設定を開けませんでした。',
      });
    }
  };

  const handleOpenDeviceManager = async () => {
    const res = await window.electronAPI?.openDeviceManager?.();
    if (res && !res.ok) {
      showToast({
        tone: 'error',
        message: res.message ?? 'デバイスマネージャーを開けませんでした。',
      });
    }
  };

  const handleCheckWuDrivers = async () => {
    const api = window.electronAPI;
    if (!api?.checkWindowsUpdateDrivers || checkingWu) return;
    setCheckingWu(true);
    try {
      const res = await api.checkWindowsUpdateDrivers();
      if (!mountedRef.current) return;
      setWuResult(res);
      showToast({
        tone: !res.ok ? 'warning' : res.updates.length > 0 ? 'success' : 'info',
        title: 'Windows Update ドライバ確認',
        message: res.message,
      });
    } catch (err) {
      if (mountedRef.current) {
        showToast({
          tone: 'error',
          message: err instanceof Error ? err.message : 'ドライバ更新の確認に失敗しました。',
        });
      }
    } finally {
      if (mountedRef.current) {
        setCheckingWu(false);
      }
    }
  };

  const handleAutoInstallDrivers = async () => {
    const api = window.electronAPI;
    const ids = wuResult?.updates.map((u) => u.updateId).filter(Boolean) ?? [];
    if (!api?.installWindowsUpdateDrivers || ids.length === 0 || installingWu) return;

    setInstallingWu(true);
    try {
      const res = await api.installWindowsUpdateDrivers(ids);
      if (!mountedRef.current) return;
      showToast({
        tone: res.ok ? 'success' : res.canceled ? 'info' : 'warning',
        title: res.ok ? 'ドライバ導入完了' : '自動インストール結果',
        message: res.message,
      });
      if (res.ok) {
        onRefreshDevice?.();
        void handleCheckWuDrivers();
      }
    } finally {
      if (mountedRef.current) {
        setInstallingWu(false);
      }
    }
  };

  const matchedUpdates = wuResult?.updates ?? [];

  return (
    <div className="border border-[#383838] bg-[#161616] p-2.5 flex flex-col gap-2 text-[11px] min-w-0 w-full">
      <div className="flex items-center justify-between gap-2 min-w-0">
        <span className="inline-flex items-center gap-1.5 font-semibold text-[#40C4FF] min-w-0">
          <Icon name="system_update" size={15} className="shrink-0" />
          <span className="truncate">Google / Android ドライバ (Windows Update)</span>
        </span>
        {compact && (
          <button
            type="button"
            onClick={() => setGuideOpen((v) => !v)}
            className="text-[10.5px] text-[#80D8FF] hover:underline shrink-0 cursor-pointer"
          >
            {guideOpen ? '手順を閉じる' : '手順を見る'}
          </button>
        )}
      </div>

      {/* Action buttons */}
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => void handleOpenOptionalUpdates()}
          className="twrp-chamfer-sm inline-flex items-center gap-1 bg-[#0091EA] px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-[#039BE5] cursor-pointer"
        >
          <Icon name="open_in_new" size={13} />
          オプションの更新プログラムを開く
        </button>

        <button
          type="button"
          onClick={() => void handleCheckWuDrivers()}
          disabled={checkingWu || installingWu}
          className="twrp-chamfer-sm inline-flex items-center gap-1 bg-[#4F4F4F] px-2.5 py-1.5 text-[11px] text-white hover:bg-[#616161] disabled:opacity-50 cursor-pointer"
        >
          <Icon
            name={checkingWu ? 'progress_activity' : 'manage_search'}
            size={13}
            className={checkingWu ? 'animate-spin' : ''}
          />
          {checkingWu ? '検索中...' : '未導入ドライバを検索'}
        </button>

        <button
          type="button"
          onClick={() => void handleOpenDeviceManager()}
          className="twrp-chamfer-sm inline-flex items-center gap-1 bg-[#3D3D3D] px-2.5 py-1.5 text-[11px] text-neutral-100 hover:bg-[#505050] cursor-pointer"
        >
          <Icon name="usb" size={13} />
          デバイスマネージャー
        </button>
      </div>

      {/* Detected Windows Update driver list + explicit-click-only UAC install */}
      {wuResult && (
        <div className="flex flex-col gap-1.5 min-w-0">
          <p
            className={`text-[10.5px] leading-snug break-words ${
              matchedUpdates.length > 0
                ? 'text-emerald-300'
                : wuResult.ok
                  ? 'text-neutral-300'
                  : 'text-amber-200'
            }`}
          >
            {wuResult.message}
          </p>

          {matchedUpdates.length > 0 && (
            <>
              <ul className="flex flex-col gap-1 max-h-28 overflow-y-auto twrp-scroll">
                {matchedUpdates.map((u) => (
                  <li
                    key={u.updateId || u.title}
                    className="border border-emerald-500/40 bg-emerald-950/25 px-2 py-1 text-[10.5px] text-emerald-100 break-words"
                  >
                    <div className="font-medium">{u.title}</div>
                    {(u.manufacturer || u.date) && (
                      <div className="text-[10px] text-emerald-300/80 font-mono">
                        {[u.manufacturer, u.date].filter(Boolean).join(' · ')}
                      </div>
                    )}
                  </li>
                ))}
              </ul>

              <div>
                <button
                  type="button"
                  disabled={installingWu}
                  onClick={() => void handleAutoInstallDrivers()}
                  className="twrp-chamfer-sm inline-flex items-center gap-1.5 bg-emerald-700 hover:bg-emerald-600 px-3 py-1.5 text-[11px] font-semibold text-white disabled:opacity-50 cursor-pointer"
                >
                  <Icon
                    name={installingWu ? 'progress_activity' : 'admin_panel_settings'}
                    size={14}
                    className={installingWu ? 'animate-spin' : ''}
                  />
                  {installingWu
                    ? 'インストール中...'
                    : '自動インストールを試す（管理者許可が必要）'}
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {/* 5-step manual Windows Update guide + USB checklist */}
      {guideOpen && (
        <div className="border-t border-[#2C2C2C] pt-2 flex flex-col gap-1.5 text-[10.5px] text-neutral-300 leading-relaxed">
          <p className="font-semibold text-neutral-100">手動導入手順（Google, Inc. ドライバ）:</p>
          <ol className="list-decimal pl-4 space-y-0.5">
            <li>「オプションの更新プログラムを開く」（開かない場合は「詳細オプション」→「オプションの更新プログラム」）</li>
            <li>「ドライバー更新プログラム」を展開</li>
            <li>
              <code className="font-mono text-[#80D8FF]">Google, Inc.</code>（Android / ADB / Bootloader 等）にチェック
            </li>
            <li>「ダウンロードとインストール」を実行</li>
            <li>完了したら WTRP に戻り「再検出」を押す</li>
          </ol>

          <div className="bg-[#111111] border border-[#2B2B2B] px-2 py-1.5 text-[10px] text-neutral-400">
            USB 確認: データ通信対応ケーブル使用 / 端末側の「USB デバッグ許可」承認 / 接続モードを「ファイル転送」へ切替
          </div>
        </div>
      )}
    </div>
  );
}

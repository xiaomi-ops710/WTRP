import { ConnectionMode, QueueItem, RebootTarget } from './types';

export function getSuggestedWaitModeForReboot(target: RebootTarget): ConnectionMode {
  switch (target) {
    case 'system':
      return 'adb-system';
    case 'recovery':
      return 'adb-recovery';
    case 'bootloader':
      return 'fastboot';
    case 'fastbootd':
      return 'fastbootd';
    case 'sideload':
      return 'adb-sideload';
  }
}

export function getQueueModeLabel(mode: ConnectionMode | 'any'): string {
  switch (mode) {
    case 'any':
      return '任意';
    case 'adb-system':
      return 'ADB System';
    case 'adb-recovery':
      return 'ADB Recovery';
    case 'adb-sideload':
      return 'Sideload';
    case 'fastboot':
      return 'Fastboot';
    case 'fastbootd':
      return 'Fastbootd';
    case 'unauthorized':
      return '未許可';
    case 'offline':
      return 'Offline';
    case 'disconnected':
    default:
      return '未接続';
  }
}

export function createWaitQueueItem(mode: ConnectionMode, timeoutSec = 75): QueueItem {
  return {
    id: `q-wait-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    kind: 'wait',
    title: `待機: ${getQueueModeLabel(mode)}`,
    summary: `Wait for ${mode} (${timeoutSec}s)`,
    targetMode: mode,
    destructive: false,
    status: 'pending',
    waitForMode: mode,
    timeoutSec,
  };
}

export function isModeCompatibleWithQueueStep(
  step: QueueItem,
  currentMode: ConnectionMode
): boolean {
  if (step.kind === 'wait') return true;
  if (step.targetMode === 'any') return true;

  if (step.kind === 'flash' || step.kind === 'wipe') {
    return currentMode === 'fastboot' || currentMode === 'fastbootd';
  }

  if (step.kind === 'sideload') {
    return currentMode === 'adb-sideload';
  }

  if (step.kind === 'reboot') {
    if (step.action?.type === 'reboot') {
      if (step.action.transport === 'fastboot') {
        return currentMode === 'fastboot' || currentMode === 'fastbootd';
      }
      return currentMode === 'adb-system' || currentMode === 'adb-recovery';
    }
    return currentMode === step.targetMode;
  }

  // `command`: check tool compatibility when possible
  if (step.action?.type === 'custom') {
    const sub = (step.action.args[0] ?? '').toLowerCase();
    if (sub === 'devices' || sub === 'version' || sub === '--version') return true;
    if (step.action.tool === 'fastboot') {
      if (sub === 'boot') return currentMode === 'fastboot';
      return currentMode === 'fastboot' || currentMode === 'fastbootd';
    }
    if (sub === 'sideload') return currentMode === 'adb-sideload';
    return currentMode === 'adb-system' || currentMode === 'adb-recovery';
  }

  return currentMode === step.targetMode;
}

export interface QueueExecutionCallbacks {
  getDeviceState: () => Promise<{ mode: ConnectionMode; serial: string | null }>;
  confirmDestructiveStep: (step: QueueItem) => Promise<boolean>;
  runActionStep: (
    step: QueueItem,
    expectedSerial: string | null
  ) => Promise<{ ok: boolean; exitCode: number | null; error?: string; cancelled?: boolean }>;
  onStepStatus: (stepId: string, status: QueueItem['status'], error?: string | null) => void;
  onWaitStart?: (step: QueueItem) => void;
  isCancelled: () => boolean;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  pollIntervalMs?: number;
  postRebootDelayMs?: number;
}

export interface QueueExecutionResult {
  ok: boolean;
  aborted: boolean;
  failedStep: QueueItem | null;
  errorMessage: string | null;
  completedCount: number;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export async function executeQueueSequentially(
  items: QueueItem[],
  options: {
    confirmBeforeEachDestructive: boolean;
    expectedSerial: string | null;
  },
  cb: QueueExecutionCallbacks
): Promise<QueueExecutionResult> {
  const sleep = cb.sleep ?? defaultSleep;
  const now = cb.now ?? Date.now;
  const pollIntervalMs = cb.pollIntervalMs ?? 800;
  const postRebootDelayMs = cb.postRebootDelayMs ?? 1200;

  let completedCount = 0;
  let lastStepWasReboot = false;

  const abortRemaining = (fromIndex: number) => {
    for (let j = fromIndex; j < items.length; j++) {
      cb.onStepStatus(items[j].id, 'aborted', null);
    }
  };

  for (let i = 0; i < items.length; i++) {
    const step = items[i];

    if (cb.isCancelled()) {
      abortRemaining(i);
      return {
        ok: false,
        aborted: true,
        failedStep: step,
        errorMessage: 'キュー実行が中断されました。',
        completedCount,
      };
    }

    cb.onStepStatus(step.id, 'running', null);

    // 1. Wait step
    if (step.kind === 'wait' && step.waitForMode) {
      cb.onWaitStart?.(step);
      if (lastStepWasReboot && postRebootDelayMs > 0) {
        await sleep(postRebootDelayMs);
        lastStepWasReboot = false;
        if (cb.isCancelled()) {
          cb.onStepStatus(step.id, 'aborted', '中断');
          abortRemaining(i + 1);
          return {
            ok: false,
            aborted: true,
            failedStep: step,
            errorMessage: '待機中にキュー実行が中断されました。',
            completedCount,
          };
        }
      }
      const deadline = now() + (step.timeoutSec ?? 75) * 1000;
      let matched = false;
      while (now() <= deadline) {
        if (cb.isCancelled()) {
          cb.onStepStatus(step.id, 'aborted', '中断');
          abortRemaining(i + 1);
          return {
            ok: false,
            aborted: true,
            failedStep: step,
            errorMessage: '待機中にキュー実行が中断されました。',
            completedCount,
          };
        }
        const state = await cb.getDeviceState();
        if (state.mode === step.waitForMode) {
          if (!options.expectedSerial || !state.serial || state.serial === options.expectedSerial) {
            matched = true;
            break;
          }
        }
        await sleep(pollIntervalMs);
      }

      if (!matched) {
        const msg = `${getQueueModeLabel(step.waitForMode)} への遷移がタイムアウトしました (${step.timeoutSec ?? 75}秒)。`;
        cb.onStepStatus(step.id, 'failed', msg);
        abortRemaining(i + 1);
        return {
          ok: false,
          aborted: false,
          failedStep: step,
          errorMessage: msg,
          completedCount,
        };
      }

      cb.onStepStatus(step.id, 'done', null);
      completedCount += 1;
      continue;
    }

    // 2. Check target serial consistency & mode compatibility
    const current = await cb.getDeviceState();
    if (
      options.expectedSerial &&
      current.serial &&
      current.serial !== options.expectedSerial
    ) {
      const msg = `対象端末シリアルが一致しません (期待: ${options.expectedSerial} / 現在: ${current.serial})。`;
      cb.onStepStatus(step.id, 'failed', msg);
      abortRemaining(i + 1);
      return {
        ok: false,
        aborted: false,
        failedStep: step,
        errorMessage: msg,
        completedCount,
      };
    }

    if (!isModeCompatibleWithQueueStep(step, current.mode)) {
      const msg = `モード不一致: 現在 ${getQueueModeLabel(current.mode)}（必要: ${getQueueModeLabel(step.targetMode)}）。`;
      cb.onStepStatus(step.id, 'failed', msg);
      abortRemaining(i + 1);
      return {
        ok: false,
        aborted: false,
        failedStep: step,
        errorMessage: msg,
        completedCount,
      };
    }

    // 3. Per-step swipe confirmation gate for destructive operations
    if (step.destructive && options.confirmBeforeEachDestructive) {
      const approved = await cb.confirmDestructiveStep(step);
      if (!approved || cb.isCancelled()) {
        cb.onStepStatus(step.id, 'aborted', 'キャンセル');
        abortRemaining(i + 1);
        return {
          ok: false,
          aborted: true,
          failedStep: step,
          errorMessage: '確認キャンセルによりキューを停止しました。',
          completedCount,
        };
      }
    }

    // 4. Execute action step
    const res = await cb.runActionStep(step, options.expectedSerial);
    if (res.cancelled || cb.isCancelled()) {
      cb.onStepStatus(step.id, 'aborted', '中断');
      abortRemaining(i + 1);
      return {
        ok: false,
        aborted: true,
        failedStep: step,
        errorMessage: 'ステップ実行中に中断されました。',
        completedCount,
      };
    }

    if (!res.ok || (res.exitCode !== null && res.exitCode !== 0)) {
      const msg = res.error ?? `終了コード ${res.exitCode ?? 'unknown'} で失敗しました。`;
      cb.onStepStatus(step.id, 'failed', msg);
      abortRemaining(i + 1);
      return {
        ok: false,
        aborted: false,
        failedStep: step,
        errorMessage: msg,
        completedCount,
      };
    }

    cb.onStepStatus(step.id, 'done', null);
    completedCount += 1;
    lastStepWasReboot = step.kind === 'reboot';
  }

  return {
    ok: true,
    aborted: false,
    failedStep: null,
    errorMessage: null,
    completedCount,
  };
}

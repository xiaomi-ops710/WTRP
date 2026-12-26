import React from 'react';
import { Icon } from './Icon';
import { WtrpLogo } from './WtrpLogo';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  errorStack: string;
  copied: boolean;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
      errorStack: '',
      copied: false,
    };
  }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return {
      hasError: true,
      errorMessage: error?.message || String(error) || '予期しない表示エラーが発生しました。',
      errorStack: error?.stack || '',
      copied: false,
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    // Keep stack details available for user copy / troubleshooting
    const combinedStack = [error?.stack ?? '', info?.componentStack ?? ''].filter(Boolean).join('\n');
    if (combinedStack && combinedStack !== this.state.errorStack) {
      this.setState({ errorStack: combinedStack });
    }
  }

  handleResetHome = () => {
    this.setState({
      hasError: false,
      errorMessage: '',
      errorStack: '',
      copied: false,
    });
  };

  handleCopyError = async () => {
    const payload = `WTRP Renderer Error\nMessage: ${this.state.errorMessage}\n\n${this.state.errorStack}`;
    try {
      await navigator.clipboard.writeText(payload);
      this.setState({ copied: true });
    } catch {
      // Ignore clipboard unavailability
    }
  };

  handleReload = () => {
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="flex h-screen w-screen flex-col bg-[#1A1A1A] text-[#F3F3F3] overflow-hidden">
        <div className="twrp-drag h-7 bg-[#000000] flex items-center justify-between px-2.5 text-[11px] shrink-0">
          <span className="text-red-400 font-medium">WTRP Recovery Fallback</span>
          <button
            type="button"
            onClick={() => void window.electronAPI?.closeWindow?.()}
            aria-label="閉じる"
            className="twrp-no-drag w-9 h-full inline-flex items-center justify-center text-neutral-300 hover:bg-[#E81123] hover:text-white cursor-pointer"
          >
            <Icon name="close" size={14} />
          </button>
        </div>

        <header className="bg-[#C62828] px-3.5 py-2.5 text-white flex items-center gap-2.5 shrink-0">
          <WtrpLogo size={32} className="shrink-0" />
          <div className="min-w-0">
            <h1 className="text-base font-semibold leading-tight">表示エラーが発生しました</h1>
            <p className="text-[11px] text-white/90">画面を復旧するか再読み込みしてください</p>
          </div>
        </header>

        <div className="flex-1 min-h-0 overflow-y-auto twrp-scroll p-4 flex flex-col gap-3">
          <div className="border border-red-500/50 bg-red-950/30 p-3 text-xs text-red-100 break-words">
            {this.state.errorMessage}
          </div>

          {this.state.errorStack && (
            <pre className="max-h-48 overflow-y-auto twrp-scroll bg-[#0E0E0E] border border-[#333333] p-2.5 text-[10.5px] font-mono text-neutral-300 whitespace-pre-wrap break-all">
              <code>{this.state.errorStack}</code>
            </pre>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={this.handleResetHome}
              className="twrp-chamfer-sm inline-flex items-center gap-1.5 bg-[#0091EA] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#039BE5] cursor-pointer"
            >
              <Icon name="home" size={16} />
              ホームへ戻る
            </button>

            <button
              type="button"
              onClick={() => void this.handleCopyError()}
              className="twrp-chamfer-sm inline-flex items-center gap-1.5 bg-[#555555] px-3.5 py-2 text-xs text-white hover:bg-[#686868] cursor-pointer"
            >
              <Icon name="content_copy" size={15} />
              {this.state.copied ? 'コピー済み' : 'ログをコピー'}
            </button>

            <button
              type="button"
              onClick={this.handleReload}
              className="twrp-chamfer-sm inline-flex items-center gap-1.5 bg-[#444444] px-3.5 py-2 text-xs text-white hover:bg-[#585858] cursor-pointer"
            >
              <Icon name="refresh" size={15} />
              再読み込み
            </button>
          </div>
        </div>
      </div>
    );
  }
}

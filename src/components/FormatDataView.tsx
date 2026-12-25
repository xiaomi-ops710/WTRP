import React, { useId, useState } from 'react';
import { isFormatDataConfirmed } from '../utils/swipeMath';
import { Icon } from './Icon';

interface FormatDataViewProps {
  defaultShowKeyboard: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

const KEY_ROWS = [
  ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
  ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l'],
  ['z', 'x', 'c', 'v', 'b', 'n', 'm'],
];

/**
 * Authentic TWRP Format Data confirmation view requiring exact "yes" input.
 */
export function FormatDataView({
  defaultShowKeyboard,
  onConfirm,
  onCancel,
}: FormatDataViewProps) {
  const [text, setText] = useState('');
  const [showKeyboard, setShowKeyboard] = useState(defaultShowKeyboard);
  const inputId = useId();
  const confirmed = isFormatDataConfirmed(text);

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!confirmed) return;
    onConfirm();
  };

  return (
    <div className="flex flex-col h-full min-h-0 justify-between">
      <div className="flex flex-col items-center text-center gap-4 px-5 pt-6">
        <p className="text-[13px] font-medium leading-relaxed text-[#EF5350] max-w-[340px]">
          Format Data はアプリ、バックアップ、写真、動画、メディアをすべて消去し、内部ストレージの暗号化を解除します。
        </p>

        <p className="text-[13px] text-neutral-100">この操作は元に戻せません。</p>

        <p className="text-[13px] text-neutral-200 leading-relaxed">
          続行するには <strong className="font-mono text-white">yes</strong> と入力してください。
          <br />
          キャンセルするには戻るを押してください。
        </p>

        <form onSubmit={handleSubmit} className="w-full max-w-[340px] mt-4 flex flex-col gap-3">
          <label htmlFor={inputId} className="visually-hidden">
            Format Data 確認入力（yes と入力）
          </label>
          <input
            id={inputId}
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            autoFocus
            autoComplete="off"
            spellCheck={false}
            placeholder="yes"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && e.nativeEvent.isComposing) {
                e.preventDefault();
              }
            }}
            className="w-full bg-transparent border-0 border-b-2 border-[#0091EA] pb-2 text-2xl font-mono text-center text-white placeholder:text-neutral-600 focus:outline-none focus:border-[#40C4FF]"
          />

          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              onClick={() => setShowKeyboard((v) => !v)}
              className="inline-flex items-center gap-1 text-[11px] text-neutral-400 hover:text-neutral-200 cursor-pointer"
            >
              <Icon name="keyboard" size={16} />
              画面キーボード {showKeyboard ? '非表示' : '表示'}
            </button>

            <button
              type="button"
              onClick={onCancel}
              className="text-[11px] text-neutral-400 hover:text-white cursor-pointer"
            >
              キャンセル
            </button>
          </div>
        </form>
      </div>

      {/* Bottom TWRP cyan check submit button + optional QWERTY keypad */}
      <div className="mt-auto flex flex-col bg-[#141414] border-t border-neutral-800">
        {showKeyboard && (
          <div className="flex flex-col gap-1.5 p-2 select-none">
            {KEY_ROWS.map((row, rowIdx) => (
              <div key={rowIdx} className="flex justify-center gap-1">
                {row.map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setText((prev) => prev + key)}
                    className="flex-1 max-w-[38px] h-9 bg-[#2A2A2A] text-white text-sm font-mono hover:bg-[#3A3A3A] active:bg-[#0091EA] cursor-pointer"
                  >
                    {key}
                  </button>
                ))}
                {rowIdx === 2 && (
                  <button
                    type="button"
                    aria-label="1文字削除"
                    onClick={() => setText((prev) => prev.slice(0, -1))}
                    className="px-2.5 h-9 bg-[#3A3A3A] text-white hover:bg-[#4A4A4A] cursor-pointer flex items-center justify-center"
                  >
                    <Icon name="backspace" size={18} />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        <div className="flex items-center justify-between gap-2 px-3 py-2.5 bg-[#191919]">
          <span className="text-[11px] text-neutral-400">
            {confirmed ? 'OK' : 'yes と入力'}
          </span>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={!confirmed}
            aria-label="Format Data を実行"
            className="inline-flex h-11 w-14 items-center justify-center bg-[#0091EA] text-white twrp-chamfer-sm hover:bg-[#039BE5] disabled:bg-neutral-700 disabled:text-neutral-500 disabled:cursor-not-allowed cursor-pointer shrink-0"
          >
            <Icon name="check" size={26} />
          </button>
        </div>
      </div>
    </div>
  );
}

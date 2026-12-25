export type ParsedCommandTool = 'adb' | 'fastboot';
export type CommandDefaultTool = 'auto' | ParsedCommandTool;

export type ParsedCommandErrorCode = 'EMPTY' | 'UNCLOSED_QUOTE' | 'UNSUPPORTED_TOOL' | 'MISSING_ARGS';

export type ParsedCommandResult =
  | {
      ok: true;
      tool: ParsedCommandTool;
      args: string[];
      displayCommand: string;
    }
  | {
      ok: false;
      code: ParsedCommandErrorCode;
      error: string;
    };

export type TokenizeResult =
  | { ok: true; tokens: string[] }
  | { ok: false; code: 'UNCLOSED_QUOTE'; error: string };

export interface DangerousCommandCheck {
  dangerous: boolean;
  reason?: string;
  matchedRule?: string;
}

/**
 * Tokenize a Windows CLI command string without treating backslashes as generic escape characters.
 * - Outside quotes: ASCII whitespace splits tokens; backslashes are preserved verbatim.
 * - Single quotes ('...'): every character including backslashes is literal until closing '.
 * - Double quotes ("..."): backslashes are preserved verbatim for Windows paths except \" (literal quote)
 *   and \\" immediately before a closing quote (preserves trailing backslash and closes quote).
 */
export function tokenizeWindowsArgs(input: string): TokenizeResult {
  const tokens: string[] = [];
  let current = '';
  let inToken = false;
  let quote: '"' | "'" | null = null;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];

    if (quote === "'") {
      if (ch === "'") {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }

    if (quote === '"') {
      if (ch === '\\') {
        // Count consecutive backslashes only to handle escaped quotes cleanly
        let slashCount = 0;
        let j = i;
        while (j < input.length && input[j] === '\\') {
          slashCount++;
          j++;
        }
        if (j < input.length && input[j] === '"') {
          // Emit half as many backslashes (integer division)
          current += '\\'.repeat(Math.floor(slashCount / 2));
          if (slashCount % 2 === 1) {
            // Odd number of backslashes escapes the double quote
            current += '"';
          } else {
            // Even number of backslashes closes the quoted segment
            quote = null;
          }
          i = j;
        } else {
          // Not followed by a quote: preserve every backslash verbatim (Windows paths)
          current += '\\'.repeat(slashCount);
          i = j - 1;
        }
        continue;
      }

      if (ch === '"') {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }

    // Outside quotes
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
      if (inToken) {
        tokens.push(current);
        current = '';
        inToken = false;
      }
      continue;
    }

    if (ch === '"' || ch === "'") {
      quote = ch;
      inToken = true;
      continue;
    }

    current += ch;
    inToken = true;
  }

  if (quote !== null) {
    return {
      ok: false,
      code: 'UNCLOSED_QUOTE',
      error: `引用符（" または '）が閉じられていません。入力内容を確認してください。`,
    };
  }

  if (inToken) {
    tokens.push(current);
  }

  return { ok: true, tokens };
}

function quoteDisplayArg(arg: string): string {
  if (arg === '') return '""';
  if (/[\s\u3000"&|<>^()%]/.test(arg)) {
    return `"${arg}"`;
  }
  return arg;
}

export function formatArgsForDisplay(tool: ParsedCommandTool, args: string[]): string {
  if (args.length === 0) return tool;
  return [tool, ...args.map(quoteDisplayArg)].join(' ');
}

function detectExplicitTool(token: string): ParsedCommandTool | null {
  const normalized = token.trim().toLowerCase();
  if (normalized === 'adb' || normalized === 'adb.exe') return 'adb';
  if (normalized === 'fastboot' || normalized === 'fastboot.exe') return 'fastboot';
  return null;
}

export function parseCommandInput(
  raw: string,
  defaultTool: CommandDefaultTool = 'auto'
): ParsedCommandResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return {
      ok: false,
      code: 'EMPTY',
      error: 'コマンドを入力してください。',
    };
  }

  const tokenized = tokenizeWindowsArgs(trimmed);
  if (!tokenized.ok) {
    return {
      ok: false,
      code: tokenized.code,
      error: tokenized.error,
    };
  }

  const { tokens } = tokenized;
  if (tokens.length === 0) {
    return {
      ok: false,
      code: 'EMPTY',
      error: 'コマンドを入力してください。',
    };
  }

  const explicitTool = detectExplicitTool(tokens[0]);
  let tool: ParsedCommandTool;
  let args: string[];

  if (explicitTool) {
    tool = explicitTool;
    args = tokens.slice(1);
  } else if (defaultTool === 'adb' || defaultTool === 'fastboot') {
    tool = defaultTool;
    args = tokens;
  } else {
    return {
      ok: false,
      code: 'UNSUPPORTED_TOOL',
      error: '先頭は "adb" または "fastboot" で始まるコマンドを入力してください。',
    };
  }

  if (args.length === 0) {
    return {
      ok: false,
      code: 'MISSING_ARGS',
      error: `${tool} の後にサブコマンド（例: devices, getvar all など）を指定してください。`,
    };
  }

  return {
    ok: true,
    tool,
    args,
    displayCommand: formatArgsForDisplay(tool, args),
  };
}

/**
 * Check whether an adb/fastboot command is destructive or high-risk
 * and must pass through ConfirmDialog before execution.
 */
export function detectDangerousCommand(
  tool: ParsedCommandTool,
  args: string[]
): DangerousCommandCheck {
  const lowerArgs = args.map((a) => a.toLowerCase());
  const joined = lowerArgs.join(' ');

  if (tool === 'fastboot') {
    if (lowerArgs.includes('-w')) {
      return {
        dangerous: true,
        matchedRule: '-w',
        reason: 'ユーザーデータとキャッシュを一括消去する破壊的オプション (-w) が含まれています。',
      };
    }

    // Check subcommands even when preceded by flags like --slot=a or -s <serial>
    for (let i = 0; i < lowerArgs.length; i++) {
      const tok = lowerArgs[i];
      const next = lowerArgs[i + 1] ?? '';

      if (tok === 'erase') {
        return {
          dangerous: true,
          matchedRule: 'erase',
          reason: `パーティション消去 (erase${next ? ` ${args[i + 1]}` : ''}) はデータを完全に失う可能性があります。`,
        };
      }
      if (tok === 'format' || tok.startsWith('format:')) {
        return {
          dangerous: true,
          matchedRule: 'format',
          reason: `パーティションフォーマット (${args[i]}) はデータを完全に消去します。`,
        };
      }
      if (tok === 'flash' || tok === 'flashall') {
        return {
          dangerous: true,
          matchedRule: tok,
          reason: `パーティション書き込み (${tok}) は誤った指定により起動不能（ブートループ）になる恐れがあります。`,
        };
      }
      if (tok === 'update') {
        return {
          dangerous: true,
          matchedRule: 'update',
          reason: 'fastboot update は複数パーティションを書き換えます。対象ファイルを確認してください。',
        };
      }
      if (tok === 'flashing' && (next === 'lock' || next === 'lock_critical' || next === 'unlock')) {
        return {
          dangerous: true,
          matchedRule: `flashing ${next}`,
          reason: `Bootloader のロック状態変更 (flashing ${next}) はデータ消去や起動不能の原因になる可能性があります。`,
        };
      }
      if (tok === 'oem' && (next === 'lock' || next === 'unlock')) {
        return {
          dangerous: true,
          matchedRule: `oem ${next}`,
          reason: `OEM ロック状態変更 (oem ${next}) はデータ消去や起動不能の原因になる可能性があります。`,
        };
      }
    }
  }

  if (tool === 'adb') {
    const first = lowerArgs[0] ?? '';
    if (first === 'sideload') {
      return {
        dangerous: true,
        matchedRule: 'sideload',
        reason: 'ADB Sideload は端末のシステム／カスタムROMを書き換えます。対象パッケージを確認してください。',
      };
    }

    // Inspect shell payloads and general adb arguments for destructive commands
    const shellText = first === 'shell' ? lowerArgs.slice(1).join(' ') : joined;

    if (/\brm\s+-[a-z]*(?:r[a-z]*f|f[a-z]*r)\b/i.test(shellText)) {
      return {
        dangerous: true,
        matchedRule: 'rm -rf',
        reason: '再帰的強制削除 (rm -rf) が含まれています。誤ったパスは端末を破壊します。',
      };
    }
    if (/\bdd\b/i.test(shellText)) {
      return {
        dangerous: true,
        matchedRule: 'dd',
        reason: '低レベルブロック書き込み (dd) が含まれています。誤った指定は回復不能な破損を招きます。',
      };
    }
    if (/\bmkfs(?:\.[a-z0-9]+)?\b/i.test(shellText)) {
      return {
        dangerous: true,
        matchedRule: 'mkfs',
        reason: 'ファイルシステム作成／フォーマット (mkfs) が含まれています。データは完全に消去されます。',
      };
    }
    if (/\b(?:erase|format)\b/i.test(shellText) && first !== 'getprop') {
      return {
        dangerous: true,
        matchedRule: 'erase/format',
        reason: '消去／フォーマット操作 (erase / format) を含むコマンドです。実行内容を確認してください。',
      };
    }
  }

  return { dangerous: false };
}

const ALLOWED_PLACEHOLDER_PATTERNS: readonly string[] = [
  '<USER_PATH>',
  '<USER>',
  '<USERNAME>',
  '<SERIAL>',
  '<DEVICE_SERIAL>',
  '<FILE>',
  '<FILE_PATH>',
  '<IMAGE>',
  '<IMAGE_PATH>',
  '<IMG_PATH>',
  '<ZIP_PATH>',
  '<ROM_ZIP>',
  '<APK_PATH>',
  '<PATH>',
  '<PARTITION>',
  '<SLOT>',
  '<REDACTED_API_KEY>',
];

const PLACEHOLDER_REGEX = new RegExp(
  ALLOWED_PLACEHOLDER_PATTERNS.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'),
  'gi'
);

const SHELL_CHAIN_OPERATORS = ['&&', '||', '|', '>', '<', ';'];

export interface PlaceholderInspection {
  sanitizedForOperatorCheck: string;
  placeholders: string[];
  hasPlaceholders: boolean;
}

/**
 * Extract and neutralize approved mask/placeholder tokens (e.g. <USER_PATH>, <SERIAL>)
 * BEFORE scanning for dangerous shell operators (<, >, |, &&, ||, ;, `).
 */
export function inspectCommandPlaceholders(command: string): PlaceholderInspection {
  const found: string[] = [];
  const seen = new Set<string>();

  const sanitizedForOperatorCheck = command.replace(PLACEHOLDER_REGEX, (match) => {
    const upper = match.toUpperCase();
    if (!seen.has(upper)) {
      seen.add(upper);
      found.push(upper);
    }
    return '__WTRP_PLACEHOLDER__';
  });

  return {
    sanitizedForOperatorCheck,
    placeholders: found,
    hasPlaceholders: found.length > 0,
  };
}

/**
 * Check whether a command contains real shell chaining / redirection operators
 * outside quotes, ignoring approved mask placeholders such as <USER_PATH> / <SERIAL>.
 */
export function hasRealShellOperatorOutsideQuotes(command: string): boolean {
  if (/[\r\n]/.test(command)) return true;

  const { sanitizedForOperatorCheck } = inspectCommandPlaceholders(command);
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < sanitizedForOperatorCheck.length; i++) {
    const ch = sanitizedForOperatorCheck[i];
    if (quote) {
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    for (const op of SHELL_CHAIN_OPERATORS) {
      if (sanitizedForOperatorCheck.startsWith(op, i)) {
        return true;
      }
    }
    if (ch === '`') return true;
    if (ch === '$' && sanitizedForOperatorCheck[i + 1] === '(') return true;
  }
  return false;
}

/**
 * PSExpansion — Expandable string engine for PowerShell double-quoted strings.
 *
 * Handles:
 *   - $variableName  and  ${braced}  variable insertion
 *   - $env:VAR  scope-qualified variables
 *   - Backtick escape sequences: `n `t `r `" `` `$ `0 `a `b `f `v
 *   - $(subexpr)  — recursive sub-expression evaluation (via callback)
 */

import { OffsetDate } from '@/network/core/time/OffsetDate';
import { PSRuntimeError } from './PSRuntimeError';
import type { PSEnvironment, PSValue } from './PSEnvironment';
import { formatDotNetDate } from './dotnetDateFormat';
import { formatDouble } from './dotnetNumber';
import { PSChar, PSNumber, formatNumeric } from './semantics/PSNumber';
import { formatTimeSpan, isTimeSpan } from './dotnetTimeSpan';

/** Callback type for evaluating a $(…) sub-expression string. */
export type SubExprEvaluator = (code: string) => PSValue;

/**
 * Optional variable resolver. Receives the raw token (e.g. "env:COMPUTERNAME"
 * or "x") and returns its value. When omitted, the built-in resolver looks
 * the name up directly in `env` (with limited scope handling).
 */
export type VariableResolver = (token: string, env: PSEnvironment) => PSValue;

// ─── Backtick escape table ────────────────────────────────────────────────────

const BACKTICK: Record<string, string> = {
  n:  '\n',
  t:  '\t',
  r:  '\r',
  '"': '"',
  "'": "'",
  '`': '`',
  '$': '$',
  '0': '\0',
  a:  '\x07',
  b:  '\x08',
  f:  '\x0C',
  v:  '\x0B',
};

// ─── Main expand function ─────────────────────────────────────────────────────

/**
 * Expands a raw double-quoted string value (without surrounding quotes) into
 * the final string by substituting variables and processing backtick escapes.
 *
 * @param raw   The content between the double-quote delimiters.
 * @param env   Variable scope used for $name lookups.
 * @param evalSubExpr  Optional callback for $(…) sub-expression evaluation.
 */
export function expandString(
  raw: string,
  env: PSEnvironment,
  evalSubExpr?: SubExprEvaluator,
  resolver: VariableResolver = resolveVar,
): string {
  let result = '';
  let i = 0;

  while (i < raw.length) {
    const ch = raw[i];

    // ── Backtick escape ──────────────────────────────────────────────────
    if (ch === '`' && i + 1 < raw.length) {
      const next = raw[i + 1];
      if (next === 'u' && raw[i + 2] === '{') {
        const close = raw.indexOf('}', i + 3);
        const digits = close > 0 ? raw.slice(i + 3, close) : '';
        if (/^[0-9a-fA-F]{1,6}$/.test(digits) && parseInt(digits, 16) <= 0x10FFFF) {
          result += String.fromCodePoint(parseInt(digits, 16));
          i = close + 1;
          continue;
        }
      }
      result += (next === 'e' ? '\x1b' : BACKTICK[next]) ?? next;
      i += 2;
      continue;
    }

    // ── Variable / sub-expression ────────────────────────────────────────
    if (ch === '$') {
      i++; // consume '$'

      if (i >= raw.length) {
        result += '$';
        continue;
      }

      const next = raw[i];

      // $( subexpression )
      if (next === '(' && evalSubExpr) {
        const [inner, end] = readBalancedParens(raw, i + 1);
        result += psValueToString(evalSubExpr(inner));
        i = end + 1;
        continue;
      }

      // ${braced} or ${env:VAR}
      if (next === '{') {
        const close = raw.indexOf('}', i + 1);
        if (close !== -1) {
          const name = raw.slice(i + 1, close);
          result += psValueToString(resolver(name, env));
          i = close + 1;
          continue;
        }
        result += '$';
        continue;
      }

      // $scope:name  or  $name
      if (isIdentStart(next)) {
        let j = i;
        while (j < raw.length && isIdentChar(raw[j])) j++;
        const part = raw.slice(i, j);

        // Check for scope qualifier: $env:VAR, $global:X, etc.
        if (j < raw.length && raw[j] === ':' && j + 1 < raw.length && isIdentChar(raw[j + 1])) {
          let k = j + 1;
          while (k < raw.length && isIdentChar(raw[k])) k++;
          const scopedName = raw.slice(i, k);
          result += psValueToString(resolver(scopedName, env));
          i = k;
        } else {
          if (j < raw.length && raw[j] === ':' && raw[j + 1] !== ':') {
            throw new PSRuntimeError(
              "Variable reference is not valid. ':' was not followed by a valid variable name character. Consider using ${} to delimit the name.",
              'System.Management.Automation.ParseException');
          }
          result += psValueToString(resolver(part, env));
          i = j;
        }
        continue;
      }

      // Literal '$' (not followed by identifier)
      result += '$';
      continue;
    }

    result += ch;
    i++;
  }

  return result;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function isIdentStart(ch: string): boolean {
  return /[A-Za-z_?]/.test(ch);
}

function isIdentChar(ch: string): boolean {
  return /[A-Za-z0-9_?]/.test(ch);
}

/**
 * Resolves a variable name (possibly scope-qualified) against the environment.
 * Handles: name, env:NAME, global:name, script:name, local:name
 */
function resolveVar(name: string, env: PSEnvironment): PSValue {
  const lower = name.toLowerCase();
  const colonIdx = lower.indexOf(':');
  if (colonIdx !== -1) {
    const scope = lower.slice(0, colonIdx);
    const varName = name.slice(colonIdx + 1);
    if (scope === 'global') return env.getGlobal(varName);
    // `env:` must be resolved by the host-supplied resolver, which is
    // backed by the simulated device. The default resolver has no device
    // handle, so it reports the variable as unset rather than leaking the
    // real Node.js process environment.
    if (scope === 'env') return null;
    // local:, script: — treat as plain local read
    return env.get(varName);
  }
  return env.get(name);
}

const displayFormatters = new Map<string, (record: Record<string, PSValue>) => string>();

export function registerPSDisplayFormatter(type: string, format: (record: Record<string, PSValue>) => string): void {
  displayFormatters.set(type, format);
}

export function withTypeName(fields: Record<string, PSValue>, typeName: string): Record<string, PSValue> {
  return Object.defineProperty({ ...fields }, '__type', { value: typeName, enumerable: false });
}

export function declaredAs(record: Record<string, PSValue>, typeName: string): Record<string, PSValue> {
  return Object.defineProperty(record, '__type__', { value: typeName, enumerable: false, configurable: true });
}

export function registeredDisplay(value: unknown): string | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
  const rec = value as Record<string, PSValue>;
  const typeName = rec.__type ?? rec.__type__;
  const formatter = typeof typeName === 'string' ? displayFormatters.get(typeName) : undefined;
  return formatter ? formatter(rec) : null;
}

export function displayedDate(date: Date): string {
  return formatDotNetDate(date, 'F');
}

export function toCultureString(value: PSValue): string {
  if (value instanceof OffsetDate) return `${formatDotNetDate(value, 'G')} ${value.offsetText()}`;
  return value instanceof Date ? formatDotNetDate(value, 'G') : psValueToString(value);
}

/** Converts a PSValue to string (matching PowerShell's default formatting). */
export function psValueToString(value: PSValue): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'boolean') return value ? 'True' : 'False';
  if (typeof value === 'number') return formatDouble(value);
  if (typeof value === 'string') return value;
  if (value instanceof PSNumber) return value.toString();
  if (value instanceof PSChar) return value.toString();
  if (value instanceof OffsetDate) return `${formatDotNetDate(value, 'MM/dd/yyyy HH:mm:ss')} ${value.offsetText()}`;
  if (value instanceof Date) {
    return formatDotNetDate(value, 'MM/dd/yyyy HH:mm:ss');
  }
  if (Array.isArray(value)) return value.map(psValueToString).join(' ');
  if (value instanceof Error) return value.message;
  if (typeof value === 'function') return '';
  if (typeof value === 'object') {
    const rec = value as Record<string, PSValue>;
    if (rec.type === 'ScriptBlock' && typeof rec.sourceText === 'string') return rec.sourceText;
    const registered = registeredDisplay(rec);
    if (registered !== null) return registered;
    if (isTimeSpan(rec)) return formatTimeSpan(rec.TotalMilliseconds as number);
    if (typeof rec.Message === 'string' && 'Exception' in rec && 'CategoryInfo' in rec) {
      return String(rec.Message);
    }
    if (typeof (rec as { toString?: unknown }).toString === 'function'
        && rec.toString !== Object.prototype.toString) {
      try { return String((rec as { toString: () => string }).toString()); } catch { /* fall through */ }
    }
    const entries = Object.entries(rec).filter(([, v]) => typeof v !== 'function');
    if (entries.length === 0) return '';
    return entries.map(([k, v]) => `${k}=${psValueToString(v)}`).join('; ');
  }
  return String(value);
}

/**
 * Reads the inner content of balanced parentheses starting at `start`
 * (the index of the char AFTER the opening paren).
 * Returns [innerContent, indexOfClosingParen].
 */
function readBalancedParens(src: string, start: number): [string, number] {
  let depth = 1;
  let i = start;
  while (i < src.length) {
    if (src[i] === '(') depth++;
    else if (src[i] === ')') {
      depth--;
      if (depth === 0) return [src.slice(start, i), i];
    }
    i++;
  }
  return [src.slice(start), src.length - 1];
}

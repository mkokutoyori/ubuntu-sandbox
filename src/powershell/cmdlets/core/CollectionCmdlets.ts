/**
 * CollectionCmdlets — Pipeline collection operators.
 *
 * Where-Object, ForEach-Object, Select-Object, Sort-Object,
 * Measure-Object, Group-Object, Get-Unique, Tee-Object, Compare-Object,
 * Select-String, Format-Table, Format-List, Get-Member.
 *
 * None require system providers.
 */

import { INPUT_STREAM, isMatchInfo, matchInfoRecord, searchedFromOf } from '@/powershell/runtime/matchInfo';
import type { ICmdlet } from '../ICmdlet';
import type { CmdletContext } from '../CmdletContext';
import type { PSValue } from '@/powershell/runtime/PSEnvironment';
import { isScriptBlockValue, type PSScriptBlock } from '@/powershell/parser/PSASTNode';
import { psValueToString, withTypeName } from '@/powershell/runtime/PSExpansion';
import { asHashtable } from '@/powershell/runtime/PSHashtable';
import { PSRuntimeError } from '@/powershell/runtime/PSRuntimeError';
import { languageEquals } from '@/powershell/runtime/semantics/PSCompare';
import { describeScalarType } from '@/powershell/runtime/semantics/PSTypes';
import { hasWildcard, wildcardMatches, wildcardToRegex } from '@/powershell/runtime/PSWildcard';
import { GROUP_INFO_NO_ELEMENT_TYPE, GROUP_INFO_TYPE, formatTable as renderTable, formatList as renderList, type PSObject } from '@/network/devices/windows/PSPipeline';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';
import { parentPathOf } from '@/network/devices/windows/windowsPath';

const GROUP_KEY_DELIMITER = '\u0000';

// ─── Helpers ───────────────────────────────────────────────────────────────

function toArray(val: PSValue): PSValue[] {
  if (val === null || val === undefined) return [];
  return Array.isArray(val) ? val : [val];
}

/**
 * Flatten a list of positional arguments into a flat list of property
 * specifications. `Select-Object Name, Status` reaches the cmdlet with
 * positional[0] = ['Name','Status'] (one array arg) — without flattening
 * the cmdlet would treat the whole array as a single non-string property
 * and silently produce empty result objects.
 */
function flattenProps(items: PSValue[]): PSValue[] {
  const out: PSValue[] = [];
  for (const it of items) {
    if (Array.isArray(it)) out.push(...flattenProps(it as PSValue[]));
    else if (it !== null && it !== undefined) out.push(it);
  }
  return out;
}

/** A resolved display column: a header name + a per-item value getter. */
type ColSpec = { name: string; get: (item: PSValue) => PSValue };

function pickProp(item: PSValue, name: string): PSValue {
  if (item !== null && typeof item === 'object' && !Array.isArray(item)) {
    const rec = item as Record<string, PSValue>;
    const k = Object.keys(rec).find(x => x.toLowerCase() === name.toLowerCase());
    return k !== undefined ? (rec[k] ?? '') : '';
  }
  return name.toLowerCase() === 'value' ? item : '';
}

/**
 * Resolve Format-* / Select-style column args into ordered ColSpecs.
 * Handles plain names, `*` (expand to the sample's keys) and calculated
 * properties `@{ Name/N/Label/L = …; Expression/E = {scriptblock|name} }`.
 */
function resolveColumns(raw: PSValue[], sample: PSValue, ctx: CmdletContext): ColSpec[] {
  const sampleKeys = sample !== null && typeof sample === 'object' && !Array.isArray(sample)
    ? Object.keys(sample as Record<string, PSValue>)
    : [];
  const cols: ColSpec[] = [];
  for (const p of raw) {
    if (typeof p === 'string' || typeof p === 'number') {
      const s = String(p);
      if (hasWildcard(s)) {
        const pattern = wildcardToRegex(s);
        for (const k of sampleKeys.filter(key => pattern.test(key))) cols.push({ name: k, get: it => pickProp(it, k) });
      } else {
        cols.push({ name: s, get: it => pickProp(it, s) });
      }
    } else if (p !== null && typeof p === 'object' && !Array.isArray(p)) {
      const h = p as Record<string, PSValue>;
      const name = psValueToString(
        h['Name'] ?? h['name'] ?? h['N'] ?? h['n'] ??
        h['Label'] ?? h['label'] ?? h['L'] ?? h['l'] ?? '');
      const expr = h['Expression'] ?? h['expression'] ?? h['E'] ?? h['e'];
      if (!name) continue;
      if (isScriptBlockValue(expr)) {
        cols.push({ name, get: it => ctx.invokeBlock(expr as PSScriptBlock, it) });
      } else {
        const pn = psValueToString(expr);
        cols.push({ name, get: it => pickProp(it, pn) });
      }
    }
  }
  return cols;
}

function stringArgs(pos: PSValue[], named: Record<string, PSValue>, key: string): string[] {
  const src = named[key] ?? (pos.length > 0 ? pos : null);
  if (!src) return [];
  const flat: PSValue[] = [];
  const walk = (v: PSValue) => {
    if (Array.isArray(v)) for (const e of v) walk(e);
    else if (v !== null && v !== undefined) flat.push(v);
  };
  walk(src as PSValue);
  return flat.map(v => psValueToString(v));
}

// ─── Where-Object ──────────────────────────────────────────────────────────

const COMPARISONS = ['eq', 'ne', 'gt', 'ge', 'lt', 'le', 'like', 'notlike', 'match', 'notmatch', 'contains', 'notcontains', 'in', 'notin'] as const;
const WHERE_OPERATORS: readonly string[] = [
  ...COMPARISONS, ...COMPARISONS.map(name => `i${name}`), ...COMPARISONS.map(name => `c${name}`), 'is', 'isnot',
];

export class WhereObjectCmdlet implements ICmdlet {
  readonly name = 'where-object';
  readonly parameters = ['FilterScript', 'InputObject', 'Property', 'Value', 'EQ', 'NE', 'GT', 'GE', 'LT', 'LE', 'Like', 'NotLike', 'Match', 'NotMatch', 'Contains', 'NotContains', 'In', 'NotIn', 'Is', 'IsNot', 'Not',
    'CEQ', 'CNE', 'CGT', 'CGE', 'CLT', 'CLE', 'CLike', 'CNotLike', 'CMatch', 'CNotMatch', 'CContains', 'CNotContains', 'CIn', 'CNotIn'] as const;
  readonly aliases = ['where', '?'] as const;

  execute(ctx: CmdletContext): PSValue {
    const input = toArray(ctx.pipeInput);

    // Form 1 — scriptblock: `Where-Object { $_.X -gt 3 }` /
    // `Where-Object -FilterScript { ... }`.
    const sb = (ctx.named['filterscript'] ?? ctx.positional[0]) as PSValue;
    if (isScriptBlockValue(sb)) {
      return input.filter(item => isTruthy(ctx.invokeBlock(sb as PSScriptBlock, item)));
    }

    // Form 2 — comparison parameters:
    //   `Where-Object Status -EQ Running`
    //   `Where-Object -Property WS -GT 0`
    //   `Where-Object Name -Like "*o*"`   /   `Where-Object Enabled` (-Not)
    // `-EQ`/`-GT`/… are in PS_OPERATOR_PARAMS so the parser treats them
    // as VALUELESS operator params and pushes the comparison value into
    // the positional list. Layout:
    //   `Where-Object Status -EQ Running`   → pos = [Status, Running]
    //   `Where-Object -Property WS -GT 0`   → named.property=WS, pos=[0]
    const propNamed = ctx.named['property'] !== undefined;
    const prop = psValueToString(
      propNamed ? ctx.named['property'] : (ctx.positional[0] ?? ''));
    if (!prop) return input;

    let op: string | null = null;
    let rhs: PSValue = undefined;
    for (const o of WHERE_OPERATORS) {
      if (ctx.named[o] === undefined) continue;
      op = o;
      const v = ctx.named[o];
      // If the parser actually attached a value, use it; otherwise the
      // value is the first positional that isn't the property name.
      rhs = (v === true || v === null || v === undefined)
        ? (propNamed ? ctx.positional[0] : ctx.positional[1])
        : v;
      break;
    }
    // `-Not` switch, or a bare property name → truthiness test.
    const notSwitch = ctx.named['not'] === true;

    if (!op) return input.filter(item => isTruthy(ctx.memberOf(item, prop)) !== notSwitch);
    return input.filter(item => isTruthy(ctx.applyOperator(`-${op}`, ctx.memberOf(item, prop), rhs ?? null)));
  }
}

function isTruthy(val: PSValue): boolean {
  if (val === null || val === undefined) return false;
  if (typeof val === 'boolean') return val;
  if (typeof val === 'number')  return val !== 0;
  if (typeof val === 'string')  return val.length > 0;
  if (Array.isArray(val))       return val.length > 0;
  return true;
}

// ─── ForEach-Object ────────────────────────────────────────────────────────

export class ForEachObjectCmdlet implements ICmdlet {
  readonly name = 'foreach-object';
  readonly parameters = ['Process', 'InputObject', 'Begin', 'End', 'MemberName', 'ArgumentList', 'Parallel', 'ThrottleLimit'] as const;
  readonly aliases = ['foreach', '%'] as const;

  execute(ctx: CmdletContext): PSValue {
    const input = toArray(ctx.pipeInput);
    const memberName = ctx.named['membername'];
    const firstPos = ctx.positional[0];
    const out: PSValue[] = [];
    const collect = (val: PSValue) => {
      if (val === null || val === undefined) return;
      if (Array.isArray(val)) out.push(...val);
      else out.push(val);
    };

    const memberNameValue = memberName !== undefined && memberName !== null
      ? psValueToString(memberName)
      : (typeof firstPos === 'string' ? firstPos : null);
    const isScriptBlock = firstPos !== undefined && firstPos !== null
      && typeof firstPos === 'object' && (firstPos as { type?: string }).type === 'ScriptBlock';
    const namedProcess = ctx.named['process'];

    if (!namedProcess && !isScriptBlock && memberNameValue) {
      const memberArgs = toArray(ctx.named['argumentlist'] ?? ctx.positional.slice(1));
      for (const item of input) {
        const v = (item as Record<string, PSValue> | null)?.[memberNameValue];
        if (typeof v === 'function') {
          try { collect((v as (...a: PSValue[]) => PSValue)(...memberArgs)); }
          catch { collect(null); }
        } else if (v !== undefined) {
          collect(v as PSValue);
        } else if (typeof item === 'string') {
          const m = (item as unknown as Record<string, unknown>)[memberNameValue];
          if (typeof m === 'function') collect((m as (...a: unknown[]) => PSValue)(...memberArgs));
          else collect(this.callStringMember(item, memberNameValue, memberArgs));
        }
      }
      if (out.length === 0) return null;
      return out.length === 1 ? out[0] : out;
    }

    const script = (ctx.named['parallel'] ?? namedProcess ?? firstPos) as PSScriptBlock;
    const begin  = ctx.named['begin']  as PSScriptBlock | undefined;
    const end    = ctx.named['end']    as PSScriptBlock | undefined;
    const scope  = ctx.runtime.makeChildScope(ctx.env);
    if (begin)  collect(ctx.runtime.invokeBlockInScope(begin,  scope, null));
    if (script) {
      for (const item of input) collect(ctx.runtime.invokeBlockInScope(script, scope, item));
    }
    if (end)    collect(ctx.runtime.invokeBlockInScope(end,    scope, null));

    if (out.length === 0) return null;
    return out.length === 1 ? out[0] : out;
  }

  private callStringMember(s: string, name: string, args: PSValue[]): PSValue {
    const lower = name.toLowerCase();
    switch (lower) {
      case 'toupper': return s.toUpperCase();
      case 'tolower': return s.toLowerCase();
      case 'trim':    return s.trim();
      case 'length':  return s.length;
      case 'substring': {
        const start = Number(args[0] ?? 0);
        return args[1] !== undefined ? s.substring(start, start + Number(args[1])) : s.substring(start);
      }
      case 'split':   return s.split(String(args[0] ?? ''));
      case 'replace': return s.split(String(args[0] ?? '')).join(String(args[1] ?? ''));
      case 'startswith': return s.startsWith(String(args[0] ?? ''));
      case 'endswith':   return s.endsWith(String(args[0] ?? ''));
      case 'contains':   return s.includes(String(args[0] ?? ''));
      case 'indexof':    return s.indexOf(String(args[0] ?? ''));
      default:           return s;
    }
  }
}

// ─── Select-Object ────────────────────────────────────────────────────────

export class SelectObjectCmdlet implements ICmdlet {
  readonly name = 'select-object';
  readonly parameters = ['Property', 'ExcludeProperty', 'ExpandProperty', 'InputObject', 'First', 'Last', 'Skip', 'SkipLast', 'Index', 'Unique', 'Wait'] as const;
  readonly aliases = ['select'] as const;

  execute(ctx: CmdletContext): PSValue {
    const input      = toArray(ctx.pipeInput);
    const rawProps   = flattenProps(ctx.named['property'] !== undefined
      ? toArray(ctx.named['property'])
      : ctx.positional);
    const first      = ctx.named['first']  !== undefined ? Number(ctx.named['first'])  : undefined;
    const last       = ctx.named['last']   !== undefined ? Number(ctx.named['last'])   : undefined;
    const skip       = ctx.named['skip']   !== undefined ? Number(ctx.named['skip'])   : 0;
    const skipLast   = ctx.named['skiplast'] !== undefined ? Number(ctx.named['skiplast']) : 0;
    const unique     = ctx.named['unique'] === true;
    const indexRaw   = ctx.named['index'];
    const expandProp = ctx.named['expandproperty'] !== undefined
      ? psValueToString(ctx.named['expandproperty']) : null;

    let items: PSValue[];
    if (indexRaw !== undefined && indexRaw !== null) {
      // -Index selects ONLY the elements at the given positions, in the
      // order requested, ignoring out-of-range indices (and -First/-Last).
      const idxs = (Array.isArray(indexRaw) ? indexRaw : [indexRaw]).map(Number);
      items = idxs
        .filter(i => Number.isInteger(i) && i >= 0 && i < input.length)
        .map(i => input[i]);
    } else {
      items = input.slice(skip);
      if (skipLast > 0) items = items.slice(0, Math.max(0, items.length - skipLast));
      if (first !== undefined) items = items.slice(0, Math.max(0, first));
      if (last  !== undefined) items = last <= 0 ? [] : items.slice(-last);
    }

    if (unique) {
      const seen = new Set<string>();
      items = items.filter(item => {
        const key = JSON.stringify(item);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    }

    if (expandProp) {
      // Real PowerShell's output stream enumerates a collection-valued
      // property automatically — `Select -ExpandProperty ArrayProp` on a
      // single input object emits each array element as its own pipeline
      // object (not one object wrapping the whole array), so a further
      // `| Select-Object ...` stage downstream sees the individual items.
      const expanded = items.flatMap(item => {
        const src = item as Record<string, PSValue>;
        const key = Object.keys(src).find(k => k.toLowerCase() === expandProp.toLowerCase()) ?? expandProp;
        const val = src[key] ?? null;
        return Array.isArray(val) ? val : [val];
      });
      // A pipeline that ends up with exactly one object on it is that one
      // object, not a 1-element collection (same convention already
      // applied to other single-result pipeline/output paths in
      // PSRuntime.ts) — otherwise `$x = ... | Select -ExpandProperty Foo`
      // followed by `$x -eq "bar"` compares an array to a string and
      // always reports false, even though `$x` prints as "bar".
      return expanded.length === 1 ? expanded[0] : expanded;
    }

    const excluded = flattenProps(toArray(ctx.named['excludeproperty'] ?? [])).map(psValueToString);
    if (rawProps.length === 0 && excluded.length === 0) return items;
    if (rawProps.length === 0) rawProps.push('*');

    // Build a column plan in the ORDER the user listed them — string
    // props and calculated props interleaved (real PowerShell keeps
    // `Select-Object @{...}, Status` as Svc-then-Status, not regrouped).
    type Col =
      | { kind: 'prop'; name: string }
      | { kind: 'calc'; name: string; expr: PSScriptBlock };
    const sampleKeys = items[0] !== null && typeof items[0] === 'object' && !Array.isArray(items[0])
      ? Object.keys(items[0] as Record<string, PSValue>)
      : [];
    const cols: Col[] = [];
    for (const p of rawProps) {
      if (typeof p === 'string') {
        if (hasWildcard(p)) {
          const matching = sampleKeys.filter((key) => wildcardToRegex(p).test(key) && !cols.some(({ name }) => name === key));
          for (const name of matching) cols.push({ kind: 'prop', name });
        } else {
          cols.push({ kind: 'prop', name: p });
        }
      } else if (p && typeof p === 'object' && !Array.isArray(p)) {
        const h = p as Record<string, PSValue>;
        const name = psValueToString(h['Name'] ?? h['name'] ?? h['N'] ?? h['n'] ?? '');
        const expr = (h['Expression'] ?? h['expression'] ?? h['E'] ?? h['e']) as PSScriptBlock;
        if (name && expr) cols.push({ kind: 'calc', name, expr });
      }
    }

    const kept = cols.filter(({ name }) => !excluded.some((pattern) => wildcardMatches(pattern, name)));
    return items.map(item => {
      const src = item as Record<string, PSValue>;
      const out: Record<string, PSValue> = {};
      for (const col of kept) {
        if (col.kind === 'prop') {
          const key = Object.keys(src).find(k => k.toLowerCase() === col.name.toLowerCase()) ?? col.name;
          out[key] = src[key] ?? null;
        } else {
          out[col.name] = ctx.invokeBlock(col.expr, item);
        }
      }
      return out;
    });
  }
}

// ─── Sort-Object ──────────────────────────────────────────────────────────

function keyOfItem(ctx: CmdletContext, item: PSValue, keyArg: PSValue): PSValue {
  if (keyArg === null || keyArg === undefined) return item;
  if (typeof keyArg === 'object' && (keyArg as Record<string, unknown>).type === 'ScriptBlock') {
    return ctx.invokeBlock(keyArg as PSScriptBlock, item);
  }
  const prop = psValueToString(keyArg);
  if (item !== null && typeof item === 'object' && !Array.isArray(item)) {
    const rec = item as Record<string, PSValue>;
    const k = Object.keys(rec).find(x => x.toLowerCase() === prop.toLowerCase());
    return k !== undefined ? rec[k] : null;
  }
  if (typeof item === 'string' && prop.toLowerCase() === 'length') return item.length;
  if (Array.isArray(item) && (prop.toLowerCase() === 'length' || prop.toLowerCase() === 'count')) return (item as PSValue[]).length;
  return item;
}

function compareKeys(first: PSValue, second: PSValue, ignoreCase: boolean): number {
  const a = Number(first), b = Number(second);
  const numeric = !isNaN(a) && !isNaN(b) && first !== null && first !== '' && second !== null && second !== '';
  if (numeric) return a - b;
  const left = String(first ?? ''), right = String(second ?? '');
  return ignoreCase ? left.toLowerCase().localeCompare(right.toLowerCase()) : left.localeCompare(right);
}

export class SortObjectCmdlet implements ICmdlet {
  readonly name = 'sort-object';
  readonly parameters = ['Property', 'InputObject', 'Descending', 'Unique', 'CaseSensitive', 'Culture', 'Stable', 'Top', 'Bottom'] as const;
  readonly aliases = ['sort'] as const;

  execute(ctx: CmdletContext): PSValue {
    const input   = toArray(ctx.pipeInput);
    const desc    = isTruthy(ctx.named['descending'] ?? false);
    const uniq    = isTruthy(ctx.named['unique'] ?? false);
    const ci      = !isTruthy(ctx.named['casesensitive'] ?? false);
    const top     = ctx.named['top']    !== undefined ? Number(ctx.named['top'])    : undefined;
    const bottom  = ctx.named['bottom'] !== undefined ? Number(ctx.named['bottom']) : undefined;

    // Support multi-property sort: `Sort-Object Status, Name`.
    const keysRaw = ctx.named['property'] !== undefined
      ? toArray(ctx.named['property'])
      : (ctx.positional.length ? flattenProps(ctx.positional) : []);
    const keyArgs: PSValue[] = keysRaw.length ? keysRaw : [null];

    const keyVal = (item: PSValue, keyArg: PSValue): PSValue => keyOfItem(ctx, item, keyArg);
    const cmp1 = (av: PSValue, bv: PSValue): number => compareKeys(av, bv, ci);

    // Stable multi-key sort (PowerShell's Sort-Object is stable).
    const sorted = input
      .map((v, i) => [v, i] as [PSValue, number])
      .sort(([a, ia], [b, ib]) => {
        for (const ka of keyArgs) {
          const c = cmp1(keyVal(a, ka), keyVal(b, ka));
          if (c !== 0) return desc ? -c : c;
        }
        return ia - ib; // stable
      })
      .map(([v]) => v);

    let result: PSValue[] = sorted;
    if (uniq) {
      const seen = new Set<string>();
      result = sorted.filter(item => {
        const joined = keyArgs.map(k => psValueToString(keyVal(item, k))).join(GROUP_KEY_DELIMITER);
        const key = ci ? joined.toLowerCase() : joined;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    }
    if (top    !== undefined) return result.slice(0, Math.max(0, top));
    if (bottom !== undefined) return bottom <= 0 ? [] : result.slice(-bottom);
    return result;
  }
}

// ─── Measure-Object ───────────────────────────────────────────────────────

export class MeasureObjectCmdlet implements ICmdlet {
  readonly name = 'measure-object';
  readonly parameters = ['Property', 'InputObject', 'Sum', 'Average', 'Maximum', 'Minimum', 'StandardDeviation', 'Line', 'Word', 'Character', 'AllStats'] as const;
  readonly aliases = ['measure'] as const;

  execute(ctx: CmdletContext): PSValue {
    const input = toArray(ctx.pipeInput);
    const props = stringArgs(ctx.positional, ctx.named, 'property');
    // Numeric values for Sum/Average/Min/Max (a property, or the item
    // itself when no -Property given). Count, below, is the number of
    // input objects — NOT just the numeric ones — so
    // `Get-Command | Measure-Object` reports every command.
    const rawValues = input.map(item =>
      props.length ? (item as Record<string, PSValue>)[props[0]] : item,
    );
    const nums = rawValues.map(v => Number(v)).filter(n => !isNaN(n));

    const wantSum  = isTruthy(ctx.named['sum']     ?? false);
    const wantAvg  = isTruthy(ctx.named['average'] ?? false);
    const wantMin  = isTruthy(ctx.named['minimum'] ?? ctx.named['min'] ?? false);
    const wantMax  = isTruthy(ctx.named['maximum'] ?? ctx.named['max'] ?? false);
    const wantLine = isTruthy(ctx.named['line']      ?? false);
    const wantWord = isTruthy(ctx.named['word']      ?? false);
    const wantChar = isTruthy(ctx.named['character'] ?? false);

    const result: Record<string, PSValue> = { Count: input.length };
    result['Sum']     = wantSum  ? nums.reduce((a, b) => a + b, 0) : null;
    result['Average'] = wantAvg  ? (nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null) : null;
    result['Minimum'] = wantMin  ? (nums.length ? Math.min(...nums) : null) : null;
    result['Maximum'] = wantMax  ? (nums.length ? Math.max(...nums) : null) : null;

    if (wantLine || wantWord || wantChar) {
      const strs = input.map(v => psValueToString(v));
      if (wantLine) result['Lines'] = strs.reduce((a, s) => a + s.split(/\r?\n/).length, 0);
      if (wantWord) result['Words'] = strs.reduce((a, s) => a + s.split(/\s+/).filter(Boolean).length, 0);
      if (wantChar) result['Characters'] = strs.reduce((a, s) => a + s.length, 0);
    }
    result['Property'] = props[0] ?? null;

    return result;
  }
}

// ─── Group-Object ─────────────────────────────────────────────────────────

interface KeyedGroup {
  readonly keys: readonly PSValue[];
  readonly members: PSValue[];
}

function keyType(value: PSValue): string | null {
  return value === null || value === undefined ? null : describeScalarType(value)?.fullName ?? typeof value;
}

function haveOneTypePerKey(groups: readonly KeyedGroup[]): boolean {
  return (groups[0]?.keys ?? []).every((_, index) => {
    const types = new Set(groups.map(group => keyType(group.keys[index])).filter(type => type !== null));
    return types.size <= 1;
  });
}

export class GroupObjectCmdlet implements ICmdlet {
  readonly name = 'group-object';
  readonly displayName = 'Group-Object';
  readonly parameters = ['Property', 'InputObject', 'NoElement', 'AsHashTable', 'AsString', 'CaseSensitive', 'Culture'] as const;
  readonly aliases = ['group'] as const;

  execute(ctx: CmdletContext): PSValue {
    const input = toArray(ctx.pipeInput ?? ctx.named['inputobject']).filter(item => item !== null && item !== undefined);
    const keyArgs = flattenProps(ctx.named['property'] !== undefined ? toArray(ctx.named['property']) : ctx.positional);
    const asHashtableWanted = isTruthy(ctx.named['ashashtable'] ?? false);
    const asString = isTruthy(ctx.named['asstring'] ?? false);
    if (input.length === 0) return [];
    if (asString && !asHashtableWanted) {
      throw new PSRuntimeError('The command cannot be run because the AsString parameter requires that you specify the AsHashtable parameter.', 'System.ArgumentException');
    }
    if (asHashtableWanted && !asString && keyArgs.length > 1) {
      throw new PSRuntimeError('The command cannot be run because using the AsHashTable parameter with more than one property requires adding the AsString parameter.', 'System.ArgumentException');
    }

    const groups = this.grouped(ctx, input, keyArgs.length === 0 ? [null] : keyArgs, !isTruthy(ctx.named['casesensitive'] ?? false));
    const nameOf = (group: KeyedGroup): string => group.keys.map(psValueToString).join(', ');
    if (asHashtableWanted) return asHashtable(Object.fromEntries(groups.map(group => [nameOf(group), group.members]))) as PSValue;

    const noElement = isTruthy(ctx.named['noelement'] ?? false);
    return groups.map(group => withTypeName({
      Values: [...group.keys], Count: group.members.length, Group: noElement ? [] : group.members, Name: nameOf(group),
    }, noElement ? GROUP_INFO_NO_ELEMENT_TYPE : GROUP_INFO_TYPE));
  }

  private grouped(ctx: CmdletContext, input: readonly PSValue[], keyArgs: readonly PSValue[], ignoreCase: boolean): KeyedGroup[] {
    const compare = (a: KeyedGroup, b: KeyedGroup): number => {
      for (let index = 0; index < a.keys.length; index++) {
        const order = compareKeys(a.keys[index], b.keys[index], ignoreCase);
        if (order !== 0) return order;
      }
      return 0;
    };
    const groups: KeyedGroup[] = [];
    const byText = new Map<string, KeyedGroup>();
    for (const item of input) {
      const keys = keyArgs.map(keyArg => keyOfItem(ctx, item, keyArg));
      const joined = keys.map(psValueToString).join(GROUP_KEY_DELIMITER);
      const text = ignoreCase ? joined.toLowerCase() : joined;
      const known = byText.get(text);
      if (known !== undefined) {
        known.members.push(item);
        continue;
      }
      const group: KeyedGroup = { keys, members: [item] };
      groups.push(group);
      byText.set(text, group);
    }
    return haveOneTypePerKey(groups) ? groups.sort(compare) : groups;
  }
}

// ─── Get-Unique ───────────────────────────────────────────────────────────

export class GetUniqueCmdlet implements ICmdlet {
  readonly name = 'get-unique';
  readonly aliases = ['gu'] as const;

  execute(ctx: CmdletContext): PSValue {
    const arr = toArray(ctx.pipeInput);
    const out: PSValue[] = [];
    let prev: string | null = null;
    for (const v of arr) {
      const key = psValueToString(v);
      if (key !== prev) { out.push(v); prev = key; }
    }
    return out;
  }
}

// ─── Tee-Object ───────────────────────────────────────────────────────────

export class TeeObjectCmdlet implements ICmdlet {
  readonly name = 'tee-object';
  readonly parameters = ['FilePath', 'LiteralPath', 'InputObject', 'Append', 'Variable'] as const;
  readonly parameterValues = { FilePath: 'path', LiteralPath: 'path' } as const;
  readonly aliases = ['tee'] as const;

  execute(ctx: CmdletContext): PSValue {
    const vname = psValueToString(ctx.named['variable'] ?? ctx.positional[0] ?? '');
    if (vname) ctx.env.set(vname, ctx.pipeInput ?? null);
    return ctx.pipeInput ?? null;
  }
}

// ─── Compare-Object ───────────────────────────────────────────────────────

function flattenPropertyNames(raw: PSValue): string[] {
  return toArray(raw).map(v => psValueToString(v)).filter(n => n.length > 0);
}

interface CompareEntry {
  readonly value: PSValue;
  readonly keys: PSValue[];
}

const COMPARE_CONTEXT = { toDate: () => null };

function sameKey(first: PSValue, second: PSValue, caseSensitive: boolean): boolean {
  try {
    return languageEquals(first, second, !caseSensitive, COMPARE_CONTEXT);
  } catch {
    return psValueToString(first) === psValueToString(second);
  }
}

export class CompareObjectCmdlet implements ICmdlet {
  readonly name = 'compare-object';
  readonly parameters = ['ReferenceObject', 'DifferenceObject', 'SyncWindow', 'Property', 'ExcludeDifferent', 'IncludeEqual', 'PassThru', 'Culture', 'CaseSensitive'] as const;
  readonly aliases = ['diff', 'compare'] as const;

  execute(ctx: CmdletContext): PSValue {
    const positional = [...ctx.positional];
    const reference = toArray(ctx.named['referenceobject'] ?? positional.shift());
    const difference = toArray(ctx.named['differenceobject'] ?? positional.shift() ?? ctx.pipeInput);
    const excludeDifferent = isTruthy(ctx.named['excludedifferent'] ?? false);
    const explicitEqual = ctx.named['includeequal'];
    const includeEqual = explicitEqual !== undefined ? isTruthy(explicitEqual) : excludeDifferent;
    const passThru = isTruthy(ctx.named['passthru'] ?? false);
    const caseSensitive = isTruthy(ctx.named['casesensitive'] ?? false);
    const syncWindow = ctx.named['syncwindow'] !== undefined ? Number(ctx.named['syncwindow']) : Number.MAX_SAFE_INTEGER;
    const props = ctx.named['property'] !== undefined ? flattenPropertyNames(ctx.named['property']) : [];

    const entryOf = (value: PSValue): CompareEntry => {
      if (props.length === 0) return { value, keys: [value] };
      const source = (value ?? {}) as Record<string, PSValue>;
      return {
        value,
        keys: props.map(name => source[Object.keys(source).find(k => k.toLowerCase() === name.toLowerCase()) ?? name] ?? null),
      };
    };
    const matches = (first: CompareEntry, second: CompareEntry): boolean =>
      first.keys.every((key, index) => sameKey(key, second.keys[index], caseSensitive));

    const out: Record<string, PSValue>[] = [];
    const emit = (entry: CompareEntry, side: string): void => {
      if (passThru) {
        const base = entry.value !== null && typeof entry.value === 'object' && !Array.isArray(entry.value)
          ? { ...(entry.value as Record<string, PSValue>) } : { InputObject: entry.value };
        out.push({ ...base, SideIndicator: side });
      } else if (props.length === 0) {
        out.push({ InputObject: entry.value, SideIndicator: side });
      } else {
        const projected: Record<string, PSValue> = {};
        props.forEach((name, index) => { projected[name] = entry.keys[index]; });
        out.push({ ...projected, SideIndicator: side });
      }
    };
    const emitMatch = (entry: CompareEntry): void => { if (includeEqual) emit(entry, '=='); };
    const emitDifferenceOnly = (entry: CompareEntry): void => { if (!excludeDifferent) emit(entry, '=>'); };
    const emitReferenceOnly = (entry: CompareEntry): void => { if (!excludeDifferent) emit(entry, '<='); };

    const referenceEntries = reference.map(entryOf);
    const differenceEntries = difference.map(entryOf);
    if (referenceEntries.length === 0) {
      differenceEntries.forEach(emitDifferenceOnly);
      return out;
    }

    const referenceBacklog: CompareEntry[] = [];
    const differenceBacklog: CompareEntry[] = [];
    let referenceIndex = 0;
    const removeMatch = (target: CompareEntry | null, list: CompareEntry[]): CompareEntry | null => {
      if (target === null) return null;
      const at = list.findIndex(candidate => matches(target, candidate));
      return at < 0 ? null : list.splice(at, 1)[0];
    };
    const process = (incoming: CompareEntry | null): void => {
      let referenceEntry: CompareEntry | null = referenceIndex < referenceEntries.length ? referenceEntries[referenceIndex++] : null;
      let differenceEntry = incoming;
      if (referenceEntry !== null && differenceEntry !== null && matches(referenceEntry, differenceEntry)) {
        emitMatch(referenceEntry);
        return;
      }
      const referenceMatch = removeMatch(differenceEntry, referenceBacklog);
      if (referenceMatch !== null) {
        emitMatch(referenceMatch);
        differenceEntry = null;
      }
      const differenceMatch = removeMatch(referenceEntry, differenceBacklog);
      if (differenceMatch !== null && referenceEntry !== null) {
        emitMatch(referenceEntry);
        referenceEntry = null;
      }
      if (differenceEntry !== null) {
        if (syncWindow > 0) {
          while (differenceBacklog.length >= syncWindow) emitDifferenceOnly(differenceBacklog.shift() as CompareEntry);
          differenceBacklog.push(differenceEntry);
        } else {
          emitDifferenceOnly(differenceEntry);
        }
      }
      if (referenceEntry !== null) {
        if (syncWindow > 0) {
          while (referenceBacklog.length >= syncWindow) emitReferenceOnly(referenceBacklog.shift() as CompareEntry);
          referenceBacklog.push(referenceEntry);
        } else {
          emitReferenceOnly(referenceEntry);
        }
      }
    };

    if (differenceEntries.length === 0) {
      process(null);
    } else {
      differenceEntries.forEach(process);
    }
    while (referenceIndex < referenceEntries.length) process(null);
    differenceBacklog.forEach(emitDifferenceOnly);
    referenceBacklog.forEach(emitReferenceOnly);
    return out;
  }
}

// ─── Select-String ────────────────────────────────────────────────────────

interface MatchSource {
  readonly path: string;
  readonly lines: readonly string[];
  readonly filtered?: readonly (Record<string, PSValue> | undefined)[];
}

function patternList(value: PSValue): string[] {
  return (Array.isArray(value) ? value : [value])
    .filter(item => item !== null && item !== undefined)
    .map(item => psValueToString(item));
}

function contextWindow(value: PSValue): { before: number; after: number } {
  const [before, after] = (Array.isArray(value) ? value : [value]).map(item => Math.max(0, Number(item) || 0));
  return { before: before ?? 0, after: after ?? before ?? 0 };
}

function fileSources(ctx: CmdletContext, paths: readonly string[]): MatchSource[] {
  const files = ctx.providers.filesystem;
  if (!files) return [];
  const sources: MatchSource[] = [];
  for (const given of paths) {
    const absolute = files.normalizePath(given, files.getCwd());
    const separator = absolute.lastIndexOf('\\');
    const directory = parentPathOf(absolute);
    const pattern = absolute.slice(separator + 1);
    const matched = hasWildcard(pattern)
      ? files.listDir(directory).filter(entry => !entry.isDirectory && wildcardMatches(pattern, entry.name))
        .map(entry => `${directory.replace(/\\+$/, '')}\\${entry.name}`)
      : [absolute];
    for (const path of matched) {
      if (!files.exists(path)) {
        ctx.emitError(`Select-String : The file ${path} cannot be read: Could not find file '${path}'.`);
        continue;
      }
      const text = files.readFile(path);
      const lines = text.split(/\r?\n/);
      if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
      sources.push({ path, lines });
    }
  }
  return sources;
}

function pipelineSources(ctx: CmdletContext, input: readonly PSValue[]): MatchSource[] {
  const lines: string[] = [];
  const filtered: (Record<string, PSValue> | undefined)[] = [];
  const sources: MatchSource[] = [];
  const flush = (): void => {
    if (lines.length > 0) sources.push({ path: INPUT_STREAM, lines: [...lines], filtered: [...filtered] });
    lines.length = 0;
    filtered.length = 0;
  };
  for (const item of input) {
    const fullName = item !== null && typeof item === 'object' && !Array.isArray(item)
      ? (item as Record<string, PSValue>)['FullName'] : undefined;
    if (typeof fullName === 'string') {
      flush();
      sources.push(...fileSources(ctx, [fullName]));
    } else {
      const match = isMatchInfo(item) ? item : undefined;
      lines.push(match === undefined ? psValueToString(item) : psValueToString(match.Line));
      filtered.push(match);
    }
  }
  flush();
  return sources;
}

export class SelectStringCmdlet implements ICmdlet {
  readonly name = 'select-string';
  readonly parameters = ['Pattern', 'Path', 'LiteralPath', 'InputObject', 'SimpleMatch', 'CaseSensitive', 'Quiet', 'List', 'NotMatch', 'AllMatches', 'Context', 'Raw', 'NoEmphasis'] as const;
  readonly parameterValues = { Path: 'path', LiteralPath: 'path' } as const;
  readonly aliases = ['sls'] as const;

  execute(ctx: CmdletContext): PSValue {
    const patternNamed = ctx.named['pattern'] !== undefined;
    const patterns = patternList(patternNamed ? ctx.named['pattern'] : (ctx.positional[0] ?? ''));
    const pathValue = ctx.named['path'] ?? ctx.named['literalpath'] ?? ctx.positional[patternNamed ? 0 : 1];
    const simple = isTruthy(ctx.named['simplematch'] ?? false);
    const notMatch = isTruthy(ctx.named['notmatch'] ?? false);
    const caseSensitive = isTruthy(ctx.named['casesensitive'] ?? false);
    const allMatches = isTruthy(ctx.named['allmatches'] ?? false);
    const firstOnly = isTruthy(ctx.named['list'] ?? false);
    const quiet = isTruthy(ctx.named['quiet'] ?? false);
    const raw = isTruthy(ctx.named['raw'] ?? false);
    const searchedFrom = ctx.providers.filesystem?.getCwd() ?? '';
    const context = contextWindow(ctx.named['context'] ?? 0);

    const flags = caseSensitive ? 'g' : 'gi';
    const expressions = patterns.map(pattern => new RegExp(
      simple ? pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : pattern, flags));

    const literal = ctx.named['literalpath'] !== undefined;
    const sources = pathValue !== undefined && pathValue !== null
      ? fileSources(ctx, patternList(pathValue).map(path => literal ? path.replace(/[*?]/g, '') : path))
      : pipelineSources(ctx, toArray(ctx.named['inputobject'] ?? ctx.pipeInput));

    const results: Record<string, PSValue>[] = [];
    for (const source of sources) {
      let sourceMatched = false;
      source.lines.forEach((line, index) => {
        if (firstOnly && sourceMatched) return;
        const found: Array<{ Value: string; Index: number; Length: number }> = [];
        let hit = false;
        for (const expression of expressions) {
          expression.lastIndex = 0;
          let match: RegExpExecArray | null;
          while ((match = expression.exec(line)) !== null) {
            hit = true;
            found.push({ Value: match[0], Index: match.index, Length: match[0].length });
            if (!allMatches || match[0] === '') break;
          }
          if (hit && !allMatches) break;
        }
        if (hit === notMatch) return;
        sourceMatched = true;
        const earlier = source.filtered?.[index];
        if (earlier !== undefined) {
          results.push(matchInfoRecord({
            ...earlier, IgnoreCase: !caseSensitive, Pattern: patterns.join(','), Matches: notMatch ? [] : found,
          }, searchedFromOf(earlier)));
          return;
        }
        results.push(matchInfoRecord({
          IgnoreCase: !caseSensitive,
          LineNumber: index + 1,
          Line: line,
          Filename: source.path === INPUT_STREAM ? INPUT_STREAM : source.path.slice(source.path.lastIndexOf('\\') + 1),
          Path: source.path,
          Pattern: patterns.join(','),
          Context: context.before > 0 || context.after > 0
            ? {
              PreContext: source.lines.slice(Math.max(0, index - context.before), index),
              PostContext: source.lines.slice(index + 1, index + 1 + context.after),
            }
            : null,
          Matches: notMatch ? [] : found,
        }, searchedFrom));
      });
    }
    if (quiet) return results.length > 0;
    return raw ? results.map(match => match.Line) : results;
  }
}

// ─── Format-Table / Format-List / Format-Wide / Format-Custom ────────────

export class FormatTableCmdlet implements ICmdlet {
  readonly name = 'format-table';
  readonly parameters = ['Property', 'AutoSize', 'Wrap', 'GroupBy', 'HideTableHeaders', 'InputObject', 'Force', 'RepeatHeader'] as const;
  readonly aliases = ['ft'] as const;

  /**
   * Format-Table delegates to the canonical renderer in PSPipeline. Column
   * widths are computed from actual content (not a hard-coded 15) so output
   * matches what a real PowerShell session prints.
   */
  execute(ctx: CmdletContext): PSValue {
    const items = toArray(ctx.pipeInput);
    if (items.length === 0) return '';
    const sample = items[0];
    const rawProps = flattenProps(ctx.named['property'] !== undefined
      ? toArray(ctx.named['property'])
      : ctx.positional);
    const cols = resolveColumns(rawProps, sample, ctx);
    // Project through the resolved columns (covers calculated properties and
    // `*`), then hand plain records to the canonical renderer.
    const objects = cols.length > 0
      ? items.map(item => {
          const rec: Record<string, PSValue> = {};
          for (const c of cols) rec[c.name] = c.get(item) ?? '';
          return rec;
        })
      : items.map(it =>
          it && typeof it === 'object' && !Array.isArray(it)
            ? it as Record<string, PSValue>
            : { Value: it } as Record<string, PSValue>);
    const autoSize = ctx.named['autosize'] === true || ctx.named['autosize'] === 'true';
    const hide = ctx.named['hidetableheaders'] === true;
    return renderTable(objects as unknown as PSObject[], [autoSize ? '-AutoSize' : '', hide ? '-HideTableHeaders' : ''].join(' ').trim());
  }
}

export class FormatListCmdlet implements ICmdlet {
  readonly name = 'format-list';
  readonly parameters = ['Property', 'GroupBy', 'InputObject', 'Force', 'Expand'] as const;
  readonly aliases = ['fl'] as const;

  /**
   * Format-List delegates to the canonical renderer in PSPipeline so the
   * `Key : Value` rows are right-padded to the longest key name (real PS
   * alignment) instead of a single literal space before the colon.
   */
  execute(ctx: CmdletContext): PSValue {
    const items = toArray(ctx.pipeInput);
    if (items.length === 0) return '';
    const rawProps = flattenProps(ctx.named['property'] !== undefined
      ? toArray(ctx.named['property'])
      : ctx.positional);
    const scalars = items.filter(it => it === null || typeof it !== 'object' || Array.isArray(it));
    if (scalars.length === items.length) return items.map(psValueToString).join('\n');
    // Project through resolveColumns (covers calculated properties and `*`),
    // then delegate to the canonical renderer for real `Key : Value` padding.
    const objects = items
      .filter(it => it !== null && typeof it === 'object' && !Array.isArray(it))
      .map(item => {
        const cols = resolveColumns(rawProps, item, ctx);
        if (cols.length === 0) return item as Record<string, PSValue>;
        const rec: Record<string, PSValue> = {};
        for (const c of cols) rec[c.name] = c.get(item) ?? '';
        return rec;
      });
    return renderList(objects as unknown as PSObject[], '');
  }
}

export class FormatWideCmdlet implements ICmdlet {
  readonly name = 'format-wide';
  readonly aliases = ['fw'] as const;
  readonly parameters = ['Column'] as const;

  execute(ctx: CmdletContext): PSValue {
    const items = toArray(ctx.pipeInput);
    const cols  = Number(ctx.named['column'] ?? ctx.named['columns'] ?? 4) || 4;
    // -Property (positional or named): the single column to display.
    // Default for objects is the canonical display prop (Name) or first
    // key — NOT the whole "Key=Value;" object dump.
    const propArg = stringArgs(ctx.positional, ctx.named, 'property');
    const prop = propArg.length ? propArg[0] : null;

    const cellOf = (v: PSValue): string => {
      if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
        const rec = v as Record<string, PSValue>;
        if (prop) {
          const k = Object.keys(rec).find(x => x.toLowerCase() === prop.toLowerCase());
          return psValueToString(k !== undefined ? rec[k] : '');
        }
        const nameK = Object.keys(rec).find(x => x.toLowerCase() === 'name');
        return psValueToString(nameK !== undefined ? rec[nameK] : (Object.values(rec)[0] ?? ''));
      }
      return psValueToString(v);
    };

    const cells = items.map(cellOf);
    const width = Math.max(1, ...cells.map(c => c.length)) + 2;
    const lines: string[] = [];
    for (let i = 0; i < cells.length; i += cols) {
      lines.push(cells.slice(i, i + cols).map(c => padToWidth(c, width)).join('').replace(/\s+$/, ''));
    }
    return lines.join('\n');
  }
}

export class FormatCustomCmdlet implements ICmdlet {
  readonly name = 'format-custom';
  readonly aliases = [] as const;

  execute(ctx: CmdletContext): PSValue {
    return toArray(ctx.pipeInput).map(v => psValueToString(v)).join('\n');
  }
}


// ─── Get-Member ───────────────────────────────────────────────────────────

function memberTypeAlias(value: PSValue): string {
  if (value === null || value === undefined) return 'System.Object';
  const described = describeScalarType(value);
  if (described === null) {
    if (value instanceof Date) return 'datetime';
    if (Array.isArray(value)) return 'System.Object[]';
    if (typeof value === 'object' && (value as Record<string, unknown>).__pscustomobject__ === true) return 'System.Management.Automation.PSCustomObject';
    return 'hashtable';
  }
  const aliases: Record<string, string> = {
    'System.Int32': 'int', 'System.Int64': 'long', 'System.Double': 'double', 'System.String': 'string',
    'System.Boolean': 'bool', 'System.Decimal': 'decimal', 'System.Byte': 'byte', 'System.Char': 'char',
    'System.Single': 'float', 'System.Int16': 'short', 'System.UInt32': 'uint32', 'System.UInt64': 'uint64',
  };
  return aliases[described.fullName] ?? described.fullName;
}

const OBJECT_METHODS: ReadonlyArray<readonly [string, string]> = [
  ['Equals', 'bool Equals(System.Object obj)'],
  ['GetHashCode', 'int GetHashCode()'],
  ['GetType', 'type GetType()'],
  ['ToString', 'string ToString()'],
];

export class GetMemberCmdlet implements ICmdlet {
  readonly name = 'get-member';
  readonly parameters = ['Name', 'InputObject', 'MemberType', 'Static', 'Force', 'View'] as const;
  readonly aliases = ['gm'] as const;

  execute(ctx: CmdletContext): PSValue {
    const input = toArray(ctx.named['inputobject'] ?? ctx.pipeInput);
    if (input.length === 0) {
      ctx.emitError('Get-Member : You must specify an object for the Get-Member cmdlet.');
      return null;
    }
    const filter = ctx.named['membertype'] ? psValueToString(ctx.named['membertype']).toLowerCase() : null;
    const nameFilter = ctx.named['name'] ? toArray(ctx.named['name']).map(n => psValueToString(n)) : [];

    type Mem = { Name: string; MemberType: string; Definition: string };
    const shown = new Set<string>();
    const out: PSValue[] = [];
    for (const sample of input) {
      const described = sample === null || sample === undefined ? null : describeScalarType(sample);
      const typeName = described !== null ? described.fullName
        : sample instanceof Date ? 'System.DateTime'
        : Array.isArray(sample) ? 'System.Object[]'
        : sample !== null && typeof sample === 'object' && (sample as Record<string, unknown>).__pscustomobject__ === true
          ? 'System.Management.Automation.PSCustomObject'
          : sample !== null && typeof sample === 'object' && typeof (sample as Record<string, unknown>).__type__ === 'string'
            ? String((sample as Record<string, unknown>).__type__)
            : 'System.Collections.Hashtable';
      if (shown.has(typeName)) continue;
      shown.add(typeName);

      let members: Mem[];
      if (typeof sample === 'string') {
        members = [
          { Name: 'Length', MemberType: 'Property', Definition: 'int Length {get;}' },
          ...['Contains', 'EndsWith', 'IndexOf', 'Insert', 'PadLeft', 'PadRight',
              'Remove', 'Replace', 'Split', 'StartsWith', 'Substring', 'ToCharArray',
              'ToLower', 'ToUpper', 'Trim', 'TrimEnd', 'TrimStart']
            .map(m => ({ Name: m, MemberType: 'Method', Definition: `string ${m}()` })),
          ...OBJECT_METHODS.map(([n, d]) => ({ Name: n, MemberType: 'Method', Definition: d })),
        ];
      } else if (sample !== null && typeof sample === 'object' && !Array.isArray(sample) && !(sample instanceof Date) && described === null) {
        const rec = sample as Record<string, PSValue>;
        const custom = (rec as Record<string, unknown>).__pscustomobject__ === true;
        members = [
          ...OBJECT_METHODS.map(([n, d]) => ({ Name: n, MemberType: 'Method', Definition: d })),
          ...Object.keys(rec)
            .filter(k => !k.startsWith('__'))
            .map(k => typeof rec[k] === 'function'
              ? { Name: k, MemberType: 'Method', Definition: `System.Object ${k}()` }
              : { Name: k, MemberType: custom ? 'NoteProperty' : 'Property', Definition: `${memberTypeAlias(rec[k])} ${k}=${psValueToString(rec[k])}` }),
        ];
      } else {
        members = OBJECT_METHODS.map(([n, d]) => ({ Name: n, MemberType: 'Method', Definition: d }));
      }

      const matchesType = (mt: string): boolean => !filter || mt.toLowerCase() === filter || (filter === 'properties' && /property$/i.test(mt)) || filter === 'all';
      const matchesName = (name: string): boolean => nameFilter.length === 0 || nameFilter.some(p => wildcardMatches(p, name));
      members
        .filter(m => matchesType(m.MemberType) && matchesName(m.Name))
        .sort((a, b) => a.MemberType.toLowerCase() < b.MemberType.toLowerCase() ? -1
          : a.MemberType.toLowerCase() > b.MemberType.toLowerCase() ? 1
          : a.Name.toLowerCase() < b.Name.toLowerCase() ? -1 : a.Name.toLowerCase() > b.Name.toLowerCase() ? 1 : 0)
        .forEach(m => {
          const entry: Record<string, PSValue> = { ...m };
          Object.defineProperty(entry, '__memberOf__', { value: typeName, enumerable: false });
          out.push(entry);
        });
    }
    return out;
  }
}

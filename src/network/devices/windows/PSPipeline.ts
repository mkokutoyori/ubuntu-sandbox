/**
 * PSPipeline — Object-based PowerShell pipeline engine.
 *
 * Real PowerShell passes typed objects between pipeline stages, not strings.
 * This module provides:
 *   - PSObject: lightweight property bag representing a .NET-like object
 *   - Pipeline stages: Where-Object, Select-Object, Sort-Object,
 *     Measure-Object, Select-String, Format-Table, Format-List
 *   - Script block condition parser for Where-Object
 *   - Table parser to extract PSObjects from pre-formatted string output
 *
 * Design:
 *   Cmdlets can return PSObject[] for structured pipeline processing.
 *   When piped, stages transform the array. The final stage (or default
 *   formatter) converts back to a display string.
 */

import { PSEnumValue } from '@/powershell/runtime/semantics/PSEnum';
import { SERVICE_CONTROLLER } from '@/powershell/cmdlets/core/serviceControllerType';
import { SECURE_STRING_TYPE_NAME, isSecureStringValue } from '@/powershell/credential/PSCredential';
import { isMatchInfo, matchInfoText, searchedFromOf } from '@/powershell/runtime/matchInfo';
import { renderTable, type TableColumn, padToWidth } from '../shells/cli/TextTable';
import { testConnectionView } from './TestConnectionViews';
import { aclListView, aclTableView } from './AclView';
import { commandInfoView } from './CommandInfoView';
import { moduleInfoView } from './ModuleInfoView';
import { fileSystemChildrenTable } from './FileSystemView';
import { appendComputerName, remotingView, showsComputerName, typeOf } from './RemotingViews';
import { processView } from './ProcessView';
import { registryKeyView } from './RegistryView';
import { websiteView } from './server/iis/WebsiteView';
import { bitLockerVolumeView } from './bitlocker/BitLockerView';
import { isSelectedObject } from '@/powershell/runtime/PSSelectedObject';
import { isHashtable } from '@/powershell/runtime/PSHashtable';
import { JOB_TYPE } from '@/powershell/providers/JobTable';
import { psValueToString, registeredDisplay, toCultureString } from '@/powershell/runtime/PSExpansion';
import { eventDefaultView } from './eventlog/EventViews';
import { formatDouble } from '@/powershell/runtime/dotnetNumber';
import { PSChar, PSNumber } from '@/powershell/runtime/semantics/PSNumber';
import { formatTimeSpan, isTimeSpan } from '@/powershell/runtime/dotnetTimeSpan';

// ─── Core types ──────────────────────────────────────────────────

export type PSValue = string | number | boolean | null | Date;

export interface PSObject {
  [key: string]: PSValue;
}

// ─── Table parsing (string → PSObject[]) ─────────────────────────

/**
 * Parse a pre-formatted table string (with header + dashes separator)
 * into PSObject[].
 *
 * Handles tables like:
 *   Name        Value
 *   ----        -----
 *   foo         42
 *   bar         hello
 *
 * Column boundaries are detected from the dash-separator line.
 */
export function parseTable(text: string): PSObject[] | null {
  const lines = text.split('\n').filter(l => l.trim() !== '');
  if (lines.length < 2) return null;

  // Find the header + separator pair
  let headerIdx = -1;
  for (let i = 0; i < lines.length - 1; i++) {
    if (/^[\s-]+$/.test(lines[i + 1]) && lines[i + 1].includes('-')) {
      headerIdx = i;
      break;
    }
  }
  if (headerIdx < 0) return null;

  const headerLine = lines[headerIdx];
  const sepLine = lines[headerIdx + 1];

  // Detect column boundaries from separator dashes
  const columns: Array<{ name: string; start: number; end: number }> = [];
  const dashRegex = /(-+)/g;
  let match: RegExpExecArray | null;
  while ((match = dashRegex.exec(sepLine)) !== null) {
    const start = match.index;
    const end = start + match[1].length;
    const name = headerLine.substring(start, end).trim();
    if (name) {
      columns.push({ name, start, end });
    }
  }
  if (columns.length === 0) return null;

  // Parse data rows
  const objects: PSObject[] = [];
  for (let i = headerIdx + 2; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) continue;
    const obj: PSObject = {};
    for (let c = 0; c < columns.length; c++) {
      const col = columns[c];
      const isLast = c === columns.length - 1;
      const raw = isLast
        ? line.substring(col.start).trim()
        : line.substring(col.start, columns[c + 1].start).trim();
      obj[col.name] = coerceValue(raw);
    }
    objects.push(obj);
  }

  return objects.length > 0 ? objects : null;
}

/**
 * Parse key-value formatted output (Format-List style) into PSObject[].
 *
 * Handles blocks like:
 *   Name  : foo
 *   Value : 42
 *
 *   Name  : bar
 *   Value : hello
 */
export function parseKeyValueBlocks(text: string): PSObject[] | null {
  const blocks = text.split(/\n\s*\n/).filter(b => b.trim());
  if (blocks.length === 0) return null;

  const objects: PSObject[] = [];
  for (const block of blocks) {
    const obj: PSObject = {};
    let hasProps = false;
    for (const line of block.split('\n')) {
      const match = line.match(/^(\S.*?)\s*:\s*(.*)$/);
      if (match) {
        obj[match[1].trim()] = coerceValue(match[2].trim());
        hasProps = true;
      }
    }
    if (hasProps) objects.push(obj);
  }

  return objects.length > 0 ? objects : null;
}

function coerceValue(raw: string): PSValue {
  if (raw === '' || raw === 'null' || raw === '$null') return null;
  if (raw === 'True' || raw === 'true' || raw === '$true') return true;
  if (raw === 'False' || raw === 'false' || raw === '$false') return false;
  const num = Number(raw);
  if (!isNaN(num) && raw.trim() !== '') return num;
  return raw;
}

// ─── Where-Object condition parser ───────────────────────────────

/**
 * Parse a Where-Object script block or simplified syntax.
 *
 * Supported forms:
 *   { $_.Property -eq 'value' }
 *   { $_.Property -ne value }
 *   { $_.Property -like '*pattern*' }
 *   { $_.Property -notlike '*pattern*' }
 *   { $_.Property -match 'regex' }
 *   { $_.Property -notmatch 'regex' }
 *   { $_.Property -gt number }
 *   { $_.Property -ge number }
 *   { $_.Property -lt number }
 *   { $_.Property -le number }
 *   { $_.Property -contains value }
 *   { $_.Property }                  (truthy check)
 *
 * Also simplified syntax:
 *   -Property Name -eq 'value'
 *   Where-Object Property -eq 'value'
 */
export type WhereCondition = (obj: PSObject) => boolean;

export function parseWhereCondition(filterArgs: string): WhereCondition {
  // Remove surrounding braces if present
  let expr = filterArgs.trim();
  if (expr.startsWith('{') && expr.endsWith('}')) {
    expr = expr.slice(1, -1).trim();
  }

  // Parse: $_.Property -operator value
  const condMatch = expr.match(
    /^\$_\.(\w+)\s+(-eq|-ne|-like|-notlike|-match|-notmatch|-gt|-ge|-lt|-le|-contains|-notcontains)\s+(.+)$/i
  );
  if (condMatch) {
    const prop = condMatch[1];
    const op = condMatch[2].toLowerCase();
    let val = condMatch[3].trim().replace(/^['"]|['"]$/g, '');

    return (obj: PSObject) => {
      const objVal = obj[prop];
      return evaluateCondition(objVal, op, val);
    };
  }

  // Parse: $_.Property (truthy check)
  const truthyMatch = expr.match(/^\$_\.(\w+)$/);
  if (truthyMatch) {
    const prop = truthyMatch[1];
    return (obj: PSObject) => {
      const v = obj[prop];
      return v !== null && v !== false && v !== '' && v !== 0;
    };
  }

  // Simplified syntax: -Property Prop -operator value
  const simplifiedMatch = expr.match(
    /^(?:-Property\s+)?(\w+)\s+(-eq|-ne|-like|-notlike|-match|-notmatch|-gt|-ge|-lt|-le|-contains|-notcontains)\s+(.+)$/i
  );
  if (simplifiedMatch) {
    const prop = simplifiedMatch[1];
    const op = simplifiedMatch[2].toLowerCase();
    let val = simplifiedMatch[3].trim().replace(/^['"]|['"]$/g, '');

    return (obj: PSObject) => {
      const objVal = obj[prop];
      return evaluateCondition(objVal, op, val);
    };
  }

  // Fallback: always true (unknown condition)
  return () => true;
}

function evaluateCondition(objVal: PSValue, op: string, val: string): boolean {
  const strVal = String(objVal ?? '');
  const numObj = typeof objVal === 'number' ? objVal : parseFloat(strVal);
  const numVal = parseFloat(val);

  switch (op) {
    case '-eq':
      return strVal.toLowerCase() === val.toLowerCase();
    case '-ne':
      return strVal.toLowerCase() !== val.toLowerCase();
    case '-like':
      return wildcardMatch(strVal, val);
    case '-notlike':
      return !wildcardMatch(strVal, val);
    case '-match':
      try { return new RegExp(val, 'i').test(strVal); } catch { return false; }
    case '-notmatch':
      try { return !new RegExp(val, 'i').test(strVal); } catch { return true; }
    case '-gt':
      return !isNaN(numObj) && !isNaN(numVal) && numObj > numVal;
    case '-ge':
      return !isNaN(numObj) && !isNaN(numVal) && numObj >= numVal;
    case '-lt':
      return !isNaN(numObj) && !isNaN(numVal) && numObj < numVal;
    case '-le':
      return !isNaN(numObj) && !isNaN(numVal) && numObj <= numVal;
    case '-contains':
      return strVal.toLowerCase().includes(val.toLowerCase());
    case '-notcontains':
      return !strVal.toLowerCase().includes(val.toLowerCase());
    default:
      return true;
  }
}

function wildcardMatch(str: string, pattern: string): boolean {
  // Convert PS wildcard to regex: * → .*, ? → .
  const regex = pattern
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*')
    .replace(/\?/g, '.');
  return new RegExp(`^${regex}$`, 'i').test(str);
}

// ─── Pipeline stages ─────────────────────────────────────────────

/** Where-Object: filter objects by condition. */
export function whereObject(objects: PSObject[], args: string): PSObject[] {
  const condition = parseWhereCondition(args);
  return objects.filter(condition);
}

/**
 * Select-Object: project properties or limit count.
 *
 * Supports:
 *   -Property Name, Id        (select specific properties)
 *   -First N                  (take first N)
 *   -Last N                   (take last N)
 *   -Skip N                   (skip first N)
 *   -ExpandProperty Name      (extract single property values)
 *   -Unique                   (deduplicate)
 */
export function selectObject(objects: PSObject[], args: string): PSObject[] {
  const tokens = tokenizeArgs(args);
  let properties: string[] | null = null;
  let first = -1, last = -1, skip = 0;
  let expandProp: string | null = null;
  let unique = false;

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i].toLowerCase();
    if (t === '-property' && tokens[i + 1]) {
      // Collect comma-separated property names
      properties = [];
      i++;
      while (i < tokens.length && !tokens[i].startsWith('-')) {
        const names = tokens[i].split(',').map(s => s.trim()).filter(Boolean);
        properties.push(...names);
        i++;
      }
      i--; // back up for outer loop
    } else if (t === '-first' && tokens[i + 1]) {
      first = parseInt(tokens[++i], 10);
    } else if (t === '-last' && tokens[i + 1]) {
      last = parseInt(tokens[++i], 10);
    } else if (t === '-skip' && tokens[i + 1]) {
      skip = parseInt(tokens[++i], 10);
    } else if (t === '-expandproperty' && tokens[i + 1]) {
      expandProp = tokens[++i];
    } else if (t === '-unique') {
      unique = true;
    } else if (!t.startsWith('-')) {
      // Bare property names — accumulate across multiple tokens (e.g. "Name, Id, Type")
      if (!properties) properties = [];
      properties.push(...tokens[i].split(',').map(s => s.trim()).filter(Boolean));
    }
  }

  let result = objects;

  // Skip
  if (skip > 0) result = result.slice(skip);

  // First / Last
  if (first >= 0) result = result.slice(0, first);
  else if (last >= 0) result = result.slice(-last);

  // Expand property
  if (expandProp) {
    return result.map(obj => ({ [expandProp!]: obj[expandProp!] ?? null }));
  }

  // Property projection
  if (properties && properties.length > 0) {
    result = result.map(obj => {
      const projected: PSObject = {};
      for (const p of properties!) {
        // Case-insensitive property lookup
        const key = Object.keys(obj).find(k => k.toLowerCase() === p.toLowerCase()) || p;
        projected[p] = obj[key] ?? null;
      }
      return projected;
    });
  }

  // Unique
  if (unique) {
    const seen = new Set<string>();
    result = result.filter(obj => {
      const key = JSON.stringify(obj);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  return result;
}

/**
 * Sort-Object: sort by one or more properties.
 *
 * Supports:
 *   -Property Name, Id
 *   -Descending
 */
export function sortObject(objects: PSObject[], args: string): PSObject[] {
  const tokens = tokenizeArgs(args);
  let properties: string[] = [];
  let descending = false;

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i].toLowerCase();
    if (t === '-property' && tokens[i + 1]) {
      i++;
      while (i < tokens.length && !tokens[i].startsWith('-')) {
        properties.push(...tokens[i].split(',').map(s => s.trim()).filter(Boolean));
        i++;
      }
      i--;
    } else if (t === '-descending') {
      descending = true;
    } else if (!t.startsWith('-')) {
      properties.push(...tokens[i].split(',').map(s => s.trim()).filter(Boolean));
    }
  }

  const sorted = [...objects];

  if (properties.length === 0) {
    // Sort by string representation
    sorted.sort((a, b) => {
      const aStr = Object.values(a).join(' ');
      const bStr = Object.values(b).join(' ');
      return aStr.localeCompare(bStr);
    });
  } else {
    sorted.sort((a, b) => {
      for (const prop of properties) {
        const aKey = Object.keys(a).find(k => k.toLowerCase() === prop.toLowerCase()) || prop;
        const bKey = Object.keys(b).find(k => k.toLowerCase() === prop.toLowerCase()) || prop;
        const aVal = a[aKey];
        const bVal = b[bKey];
        const cmp = compareValues(aVal, bVal);
        if (cmp !== 0) return cmp;
      }
      return 0;
    });
  }

  if (descending) sorted.reverse();
  return sorted;
}

function compareValues(a: PSValue, b: PSValue): number {
  if (a === b) return 0;
  if (a === null) return -1;
  if (b === null) return 1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a).localeCompare(String(b));
}

/**
 * Measure-Object: calculate statistics on numeric properties.
 *
 * Supports:
 *   -Property Name
 *   -Sum
 *   -Average
 *   -Minimum
 *   -Maximum
 *
 * When no flags given, only Count is returned.
 * When no property given, counts objects (or lines for string input).
 */
export function measureObject(objects: PSObject[], args: string): string {
  const tokens = tokenizeArgs(args);
  let property: string | null = null;
  let wantSum = false, wantAvg = false, wantMin = false, wantMax = false;

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i].toLowerCase();
    if (t === '-property' && tokens[i + 1]) { property = tokens[++i]; }
    else if (t === '-sum') wantSum = true;
    else if (t === '-average') wantAvg = true;
    else if (t === '-minimum') wantMin = true;
    else if (t === '-maximum') wantMax = true;
    else if (!t.startsWith('-') && !property) property = tokens[i];
  }

  const count = objects.length;

  // If no property, just count
  if (!property) {
    const lines: string[] = [];
    lines.push(`Count    : ${count}`);
    if (wantAvg) lines.push('Average  : ');
    if (wantSum) lines.push('Sum      : ');
    if (wantMax) lines.push('Maximum  : ');
    if (wantMin) lines.push('Minimum  : ');
    lines.push('Property : ');
    return lines.join('\n');
  }

  // Extract numeric values for the property
  const values: number[] = [];
  for (const obj of objects) {
    const key = Object.keys(obj).find(k => k.toLowerCase() === property!.toLowerCase()) || property!;
    const val = obj[key];
    const num = typeof val === 'number' ? val : parseFloat(String(val ?? ''));
    if (!isNaN(num)) values.push(num);
  }

  const sum = values.reduce((a, b) => a + b, 0);
  const avg = values.length > 0 ? sum / values.length : 0;
  const min = values.length > 0 ? Math.min(...values) : 0;
  const max = values.length > 0 ? Math.max(...values) : 0;

  const lines: string[] = [];
  lines.push(`Count    : ${count}`);
  if (wantAvg) lines.push(`Average  : ${avg}`);
  if (wantSum) lines.push(`Sum      : ${sum}`);
  if (wantMax) lines.push(`Maximum  : ${max}`);
  if (wantMin) lines.push(`Minimum  : ${min}`);
  lines.push(`Property : ${property}`);

  // If no specific flags, show all
  if (!wantSum && !wantAvg && !wantMin && !wantMax) {
    return [
      `Count    : ${count}`,
      `Average  : ${avg}`,
      `Sum      : ${sum}`,
      `Maximum  : ${max}`,
      `Minimum  : ${min}`,
      `Property : ${property}`,
    ].join('\n');
  }

  return lines.join('\n');
}

/**
 * Select-String: regex/substring filtering on text lines or object properties.
 *
 * Supports:
 *   -Pattern 'regex'
 *   -SimpleMatch (literal substring, no regex)
 *   -CaseSensitive
 *   -NotMatch (invert match)
 */
export function selectString(objects: PSObject[], args: string): PSObject[] {
  const tokens = tokenizeArgs(args);
  let pattern = '';
  let simpleMatch = false;
  let caseSensitive = false;
  let notMatch = false;

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i].toLowerCase();
    if (t === '-pattern' && tokens[i + 1]) {
      pattern = tokens[++i].replace(/^['"]|['"]$/g, '');
    } else if (t === '-simplematch') {
      simpleMatch = true;
    } else if (t === '-casesensitive') {
      caseSensitive = true;
    } else if (t === '-notmatch') {
      notMatch = true;
    } else if (!t.startsWith('-') && !pattern) {
      pattern = tokens[i].replace(/^['"]|['"]$/g, '');
    }
  }

  if (!pattern) return objects;

  return objects.filter(obj => {
    // Search across all property values
    const text = Object.values(obj).map(v => String(v ?? '')).join(' ');
    let matches: boolean;

    if (simpleMatch) {
      matches = caseSensitive
        ? text.includes(pattern)
        : text.toLowerCase().includes(pattern.toLowerCase());
    } else {
      try {
        const flags = caseSensitive ? '' : 'i';
        matches = new RegExp(pattern, flags).test(text);
      } catch {
        matches = text.toLowerCase().includes(pattern.toLowerCase());
      }
    }

    return notMatch ? !matches : matches;
  });
}

// ─── Formatters ──────────────────────────────────────────────────

/**
 * Render a single property value the way real PowerShell does for the
 * default `Out-Default` / `Format-Table` / `Format-List` pipeline:
 *   - Date  → en-US general date, e.g. "5/15/2026 11:10:12 AM" (FileSystem rows drop the seconds)
 *   - bool  → "True" / "False"
 *   - null / undefined → "" (empty cell)
 *   - everything else → String(value)
 */
function isFileSystemRow(obj: PSObject): boolean {
  const keys = new Set(Object.keys(obj).map((key) => key.toLowerCase()));
  return keys.has('mode') && keys.has('lastwritetime') && keys.has('name');
}

function isRightAlignedScalar(value: unknown): boolean {
  return typeof value === 'number' || typeof value === 'bigint' || typeof value === 'boolean' || value instanceof PSNumber || value instanceof PSChar || isSecureStringValue(value);
}

export function renderPSCellValue(value: unknown, shortDates = false): string {
  if (value === null || value === undefined) return '';
  if (value === true) return 'True';
  if (value === false) return 'False';
  // Arrays render as PowerShell's `{item1, item2, ...}` collection literal so
  // table cells holding things like an ACL's Access array don't degenerate to
  // "[object Object]". Nested objects use their canonical string form.
  if (Array.isArray(value)) {
    const inner = value.map(v => renderObjectShort(v)).join(', ');
    return `{${inner}}`;
  }
  if (value instanceof Date) {
    const m   = value.getMonth() + 1;
    const d   = value.getDate();
    const y   = value.getFullYear();
    const h24 = value.getHours();
    const min = value.getMinutes();
    const tt  = h24 >= 12 ? 'PM' : 'AM';
    const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
    const clock = `${h12}:${String(min).padStart(2, '0')}${shortDates ? '' : `:${String(value.getSeconds()).padStart(2, '0')}`}`;
    return `${m}/${d}/${y} ${clock} ${tt}`;
  }
  // A `New-TimeSpan`/`Get-Date` subtraction result — render with real
  // .NET `TimeSpan.ToString()` formatting (`d.hh:mm:ss`) rather than the
  // generic `Key=Value; ...` fallback below.
  if (isTimeSpan(value)) return formatTimeSpan((value as Record<string, number>).TotalMilliseconds);
  if (value instanceof PSNumber) return psValueToString(value as never);
  // Plain objects in a cell render as `Key=Value; ...` so users see the
  // shape rather than `[object Object]`. Real PowerShell shows the type
  // name (e.g. `MSFT_NetAdapter`); without ETS metadata we fall back to
  // the hashtable form which preserves all field information.
  if (typeof value === 'object') {
    return registeredDisplay(value) ?? renderObjectShort(value);
  }
  if (typeof value === 'number') return formatDouble(value);
  return String(value);
}

/** Render any value compact enough to fit in one table/list cell. */
function renderObjectShort(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (Array.isArray(value)) return `{${value.map(v => renderObjectShort(v)).join(', ')}}`;
  if (value instanceof PSNumber) return renderPSCellValue(value);
  if (isTimeSpan(value)) return formatTimeSpan((value as Record<string, number>).TotalMilliseconds);
  const registered = registeredDisplay(value);
  if (registered !== null) return registered;
  if (isSecureStringValue(value)) return SECURE_STRING_TYPE_NAME;
  if (Object.prototype.hasOwnProperty.call(value, 'toString')) return String(value);
  if (typeof value === 'object' && !(value instanceof Date)) {
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length === 0) return '';
    return entries.map(([k, w]) => `${k}=${renderPSCellValue(w)}`).join('; ');
  }
  return renderPSCellValue(value);
}

/**
 * Format-Table: format PSObject[] as an aligned table with headers.
 *
 * Supports:
 *   -Property Name, Id     (select/reorder columns)
 *   -AutoSize              (minimize column widths)
 */
function isNumberOfAView(value: unknown): boolean {
  return typeof value === 'number' || typeof value === 'bigint' || (value instanceof PSNumber && !(value instanceof PSEnumValue));
}

export function formatTable(objects: PSObject[], args: string, isAlignedRight: (firstValue: unknown) => boolean = isRightAlignedScalar): string {
  if (objects.length === 0) return '';

  const tokens = tokenizeArgs(args);
  let properties: string[] | null = null;
  let hideHeaders = false;

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i].toLowerCase();
    if (t === '-property' && tokens[i + 1]) {
      properties = [];
      i++;
      while (i < tokens.length && !tokens[i].startsWith('-')) {
        properties.push(...tokens[i].split(',').map(s => s.trim()).filter(Boolean));
        i++;
      }
      i--;
    } else if (t === '-autosize') {
      // AutoSize is the default behavior
    } else if (t === '-hidetableheaders') {
      hideHeaders = true;
    } else if (!t.startsWith('-')) {
      // Bare property names accumulate across multiple tokens
      // (e.g. `Format-Table Name, Description` → ["Name,", "Description"]).
      if (!properties) properties = [];
      properties.push(...tokens[i].split(',').map(s => s.trim()).filter(Boolean));
    }
  }

  if (properties === null && !hideHeaders) {
    const view = fileSystemChildrenView(objects) ?? processView(objects) ?? aclTableView(objects);
    if (view !== null) return view;
  }

  // Determine columns
  const columns = properties || Object.keys(objects[0]);

  // Cell-render helper that suppresses Length on directory rows
  // (matches PS native FormatPS1XML behaviour for FileSystem).
  const cellValue = (obj: PSObject, col: string): { raw: unknown; text: string } => {
    const key = Object.keys(obj).find(k => k.toLowerCase() === col.toLowerCase()) || col;
    const raw = obj[key];
    if (col.toLowerCase() === 'length') {
      const modeKey = Object.keys(obj).find(k => k.toLowerCase() === 'mode');
      const mode = modeKey ? String(obj[modeKey] ?? '') : '';
      if (mode.startsWith('d')) return { raw: null, text: '' };
    }
    return { raw, text: renderPSCellValue(raw, isFileSystemRow(obj)) };
  };

  const cells = objects.map(obj => columns.map(col => cellValue(obj, col)));
  const tableColumns: Array<TableColumn<number>> = columns.map((col, index) => ({
    header: col,
    align: isAlignedRight(cells[0][index].raw) ? 'right' : 'left',
    value: (rowIndex) => cells[rowIndex][index].text,
  }));
  const body = renderTable(
    objects.map((_, rowIndex) => rowIndex), tableColumns,
    hideHeaders ? { gap: 1, rule: false, header: false, padTrailing: true } : { gap: 1, rule: true, ruleFitsHeader: true, padTrailing: true },
  );
  return ['', ...body, ''].join('\n');
}

/**
 * Format-List: format PSObject[] as key-value pairs.
 *
 * Supports:
 *   -Property Name, Id     (select properties)
 */
export function formatList(objects: PSObject[], args: string): string {
  if (objects.length === 0) return '';

  const tokens = tokenizeArgs(args);
  let properties: string[] | null = null;

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i].toLowerCase();
    if (t === '-property' && tokens[i + 1]) {
      properties = [];
      i++;
      while (i < tokens.length && !tokens[i].startsWith('-')) {
        properties.push(...tokens[i].split(',').map(s => s.trim()).filter(Boolean));
        i++;
      }
      i--;
    } else if (!t.startsWith('-')) {
      if (!properties) properties = [];
      properties.push(...tokens[i].split(',').map(s => s.trim()).filter(Boolean));
    }
  }

  const accessControl = properties === null ? aclListView(objects) : null;
  if (accessControl !== null) return accessControl;

  const blocks: string[] = [];
  for (const obj of objects) {
    const keys = properties || Object.keys(obj).filter(k => typeof obj[k] !== 'function');
    const maxKeyLen = Math.max(...keys.map(k => k.length));
    const pairs = keys.map(k => {
      const key = Object.keys(obj).find(ok => ok.toLowerCase() === k.toLowerCase()) || k;
      return `${padToWidth(k, maxKeyLen)} : ${renderPSCellValue(obj[key])}`;
    });
    blocks.push(pairs.join('\n'));
  }

  return '\n' + blocks.join('\n\n') + '\n';
}

/**
 * Default formatter: use Format-Table for 4 or fewer properties,
 * Format-List for more (matches real PS behavior).
 *
 * Well-known shapes (Service, Process, FileInfo, NetIPAddress, ...) keep
 * the columns real PowerShell shows by default even when the underlying
 * object has many more properties — driven in real PS by
 * `Format.ps1xml`; we approximate here with a static lookup.
 */
export function formatDefault(objects: PSObject[]): string {
  if (objects.length === 0) return '';
  if (objects.every(isSelectedObject)) return genericView(objects);
  const shown = showsComputerName(objects[0]);
  if (shown === null) return predefinedView(objects) ?? genericView(objects);
  const view = predefinedView(objects.map(entry => withoutKeys(entry, ['PSComputerName', 'RunspaceId'])));
  if (view === null) return genericView(shown ? objects : objects.map(entry => withoutKeys(entry, ['PSComputerName'])));
  return shown ? appendComputerName(view, objects) : view;
}

function withoutKeys(entry: PSObject, names: readonly string[]): PSObject {
  const descriptors = Object.getOwnPropertyDescriptors(entry);
  for (const name of names) delete descriptors[name];
  return Object.defineProperties({}, descriptors) as PSObject;
}

function genericView(objects: PSObject[]): string {
  const keys = Object.keys(objects[0]);
  if (objects.every(entry => (entry as Record<string, unknown>).__type === WINDOWS_CAPABILITY_TYPE)) return formatList(objects, '');
  if (keys.length <= 4 && !documentedAsList(keys)) return formatTable(objects, '');
  return formatList(objects, '');
}

const DICTIONARY_COLUMNS: ReadonlyArray<TableColumn<readonly [string, unknown]>> = [
  { header: 'Name', width: 30, value: ([name]) => name },
  { header: 'Value', value: ([, value]) => toCultureString(value as PSValue) },
];

function dictionaryView(objects: PSObject[]): string | null {
  if (!objects.every(entry => isHashtable(entry))) return null;
  const entries = objects.flatMap(entry => Object.entries(entry));
  return entries.length === 0 ? '' : ['', ...renderTable(entries, DICTIONARY_COLUMNS, { gap: 1, rule: true, ruleFitsHeader: true, padTrailing: false }), ''].join('\n');
}

const cut = (text: string, width: number): string => (text.length > width ? `${text.slice(0, width - 1)}…` : text);
const fixedWidthCell = (name: string, width: number) => (row: PSObject): string => cut(psValueToString((row[name] ?? '') as PSValue), width);
const JOB_COLUMNS: ReadonlyArray<TableColumn<PSObject>> = ([
  ['Id', 6], ['Name', 15], ['PSJobTypeName', 15], ['State', 13], ['HasMoreData', 15], ['Location', 20], ['Command', 25],
] as const).map(([header, width]) => ({ header, width, value: fixedWidthCell(header, width) }));

const SERVICE_COLUMNS: ReadonlyArray<TableColumn<PSObject>> = ([
  ['Status', 8], ['Name', 18], ['DisplayName', 38],
] as const).map(([header, width]) => ({ header, width, value: fixedWidthCell(header, width) }));

function serviceView(objects: PSObject[]): string | null {
  if (!objects.every(entry => typeOf(entry) === SERVICE_CONTROLLER)) return null;
  return ['', ...renderTable(objects, SERVICE_COLUMNS, { gap: 1, rule: true, ruleFitsHeader: true, padTrailing: false }), ''].join('\n');
}

function jobView(objects: PSObject[]): string | null {
  if (!objects.every(entry => (entry as Record<string, unknown>).__type__ === JOB_TYPE)) return null;
  return ['', ...renderTable(objects, JOB_COLUMNS, { gap: 1, rule: true, ruleFitsHeader: true, padTrailing: false }), ''].join('\n');
}

export const HOTFIX_TYPE = 'System.Management.ManagementObject#root\\cimv2\\Win32_QuickFixEngineering';

const HOTFIX_COLUMNS: ReadonlyArray<TableColumn<PSObject>> = ([
  ['Source', 'PSComputerName', 13], ['Description', 'Description', 16], ['HotFixID', 'HotFixID', 13],
  ['InstalledBy', 'InstalledBy', 20], ['InstalledOn', 'InstalledOn', 26],
] as const).map(([header, property, width]) => ({ header, width, value: (row: PSObject): string => cut(renderPSCellValue(row[property]), width) }));

function hotFixView(objects: PSObject[]): string | null {
  if (!objects.every(entry => (entry as Record<string, unknown>).__type === HOTFIX_TYPE)) return null;
  return ['', ...renderTable(objects, HOTFIX_COLUMNS, { gap: 1, rule: true, ruleFitsHeader: true, padTrailing: false }), ''].join('\n');
}

export const GROUP_INFO_TYPE = 'Microsoft.PowerShell.Commands.GroupInfo';
export const GROUP_INFO_NO_ELEMENT_TYPE = 'Microsoft.PowerShell.Commands.GroupInfoNoElement';

const CONSOLE_COLUMNS = 120;
const FORMAT_ENUMERATION_LIMIT = 4;
const GROUP_NAME_COLUMNS: ReadonlyArray<TableColumn<PSObject>> = [
  { header: 'Count', width: 5, align: 'right', value: row => psValueToString(row.Count as PSValue) },
  { header: 'Name', width: 25, value: row => cut(String(row.Name ?? ''), 25) },
];
const GROUP_MEMBERS_WIDTH = CONSOLE_COLUMNS - 5 - 25 - 2;

function groupMember(value: unknown): string {
  if (value === null || typeof value !== 'object' || registeredDisplay(value) !== null || (value as Record<string, unknown>).__pscustomobject__ !== true) return renderObjectShort(value);
  return `@{${renderObjectShort(value)}}`;
}

function groupMembers(row: PSObject): string {
  const members = (row as unknown as { Group: readonly unknown[] }).Group;
  const shown = members.slice(0, FORMAT_ENUMERATION_LIMIT).map(groupMember);
  return cut(`{${[...shown, ...(members.length > FORMAT_ENUMERATION_LIMIT ? ['…'] : [])].join(', ')}}`, GROUP_MEMBERS_WIDTH);
}

function groupInfoView(objects: PSObject[]): string | null {
  const type = (objects[0] as Record<string, unknown>).__type;
  if (type !== GROUP_INFO_TYPE && type !== GROUP_INFO_NO_ELEMENT_TYPE) return null;
  const columns = type === GROUP_INFO_TYPE ? [...GROUP_NAME_COLUMNS, { header: 'Group', value: groupMembers }] : GROUP_NAME_COLUMNS;
  return ['', ...renderTable(objects, columns, { gap: 1, rule: true, ruleFitsHeader: true, padTrailing: false }), ''].join('\n');
}

function predefinedView(objects: PSObject[]): string | null {
  const dictionary = dictionaryView(objects) ?? jobView(objects) ?? hotFixView(objects) ?? registryKeyView(objects) ?? groupInfoView(objects) ?? serviceView(objects) ?? bitLockerVolumeView(objects, renderPSCellValue) ?? websiteView(objects);
  if (dictionary !== null) return dictionary;
  const remoting = remotingView(objects);
  if (remoting !== null) return remoting;
  const events = eventDefaultView(objects);
  if (events !== null) return events;
  const matchInfo = matchInfoView(objects);
  if (matchInfo !== null) return matchInfo;
  const testConnection = testConnectionView(objects);
  if (testConnection !== null) return testConnection;
  const serverManager = serverManagerView(objects);
  if (serverManager !== null) return serverManager;
  const partitions = partitionDiskGroups(objects);
  if (partitions !== null) return partitions;
  const members = memberDefinitionView(objects);
  if (members !== null) return members;
  const accessControl = aclTableView(objects);
  if (accessControl !== null) return accessControl;
  const commands = commandInfoView(objects);
  if (commands !== null) return commands;
  const modules = moduleInfoView(objects);
  if (modules !== null) return modules;
  const processes = processView(objects);
  if (processes !== null) return processes;
  const keys = Object.keys(objects[0]);
  const defaultCols = pickDefaultColumns(keys);
  if (defaultCols) {
    const columns = defaultCols.join(', ');
    const certificates = certificateParents(objects);
    if (certificates !== null) {
      return certificates.map(group => `\n\n   PSParentPath: ${group.parent}\n${certificateTable(group.rows)}`).join('');
    }
    return fileSystemChildrenView(objects) ?? formatTable(objects, columns, isNumberOfAView);
  }
  return null;
}

const DOCUMENTED_LIST_VIEWS: readonly (readonly string[])[] = [
  ['usesuffixsearchlist', 'usedevolution'],
  ['enable', 'list'],
  ['localaddress', 'remoteaddress'],
  ['online', 'restartneeded'],
  ['trusteetype', 'permission'],
];

export const WINDOWS_CAPABILITY_TYPE = 'Microsoft.Dism.Commands.BasicCapabilityObject';


function documentedAsList(keys: string[]): boolean {
  const lower = new Set(keys.map(key => key.toLowerCase()));
  return DOCUMENTED_LIST_VIEWS.some(view => view.every(key => lower.has(key)));
}

function memberDefinitionView(objects: PSObject[]): string | null {
  const owner = (entry: PSObject): string | undefined => (entry as Record<string, unknown>).__memberOf__ as string | undefined;
  if (objects.some(entry => owner(entry) === undefined)) return null;
  const groups = new Map<string, PSObject[]>();
  for (const entry of objects) {
    const key = owner(entry) as string;
    groups.set(key, [...(groups.get(key) ?? []), entry]);
  }
  return [...groups].map(([typeName, rows]) => `\n   TypeName: ${typeName}\n${formatTable(rows, '')}`).join('\n');
}

function matchInfoView(objects: PSObject[]): string | null {
  if (!objects.every(isMatchInfo)) return null;
  return objects.map(match => matchInfoText(match, searchedFromOf(match))).join('\n');
}

/**
 * `Get-Partition` is grouped by disk: real PowerShell prints a
 * `Disk Number: N` heading above each disk's table, because a partition
 * number only means something next to the disk that carries it.
 */
function partitionDiskGroups(objects: PSObject[]): string | null {
  const lower = new Set(Object.keys(objects[0]).map(k => k.toLowerCase()));
  if (!lower.has('partitionnumber') || !lower.has('offset') || !lower.has('disknumber')) return null;
  const key = Object.keys(objects[0]).find(k => k.toLowerCase() === 'disknumber')!;
  const groups = new Map<string, PSObject[]>();
  for (const o of objects) {
    const disk = String((o as Record<string, unknown>)[key] ?? '');
    (groups.get(disk) ?? groups.set(disk, []).get(disk)!).push(o);
  }
  const columns = 'PartitionNumber, DriveLetter, Offset, Size, Type';
  return [...groups.entries()]
    .map(([disk, rows]) => `\nDisk Number: ${disk}\n${formatTable(rows, columns, isNumberOfAView)}`)
    .join('\n');
}

const THUMBPRINT_WIDTH = 41;
const CERTIFICATE_SUBJECT_WIDTH = 20;

function certificateTable(rows: PSObject[]): string {
  const cell = (text: string, width: number): string => `${text.length > width ? `${text.slice(0, width - 1)}…` : padToWidth(text, width)} `;
  const line = (thumbprint: string, subject: string, usages: string): string =>
    `${cell(thumbprint, THUMBPRINT_WIDTH)}${cell(subject, CERTIFICATE_SUBJECT_WIDTH)}${usages}`.trimEnd();
  const body = rows.map((row) => {
    const usages = (row.EnhancedKeyUsageList as unknown as Array<{ FriendlyName: string }> | undefined) ?? [];
    const names = usages.map((usage) => usage.FriendlyName);
    return line(String(row.Thumbprint ?? ''), String(row.Subject ?? ''), names.length > 1 ? `{${names.join(', ')}}` : names.join(''));
  });
  return ['', line('Thumbprint', 'Subject', 'EnhancedKeyUsageList'), line('----------', '-------', '--------------------'), ...body].join('\n');
}

function certificateParents(objects: PSObject[]): Array<{ parent: string; rows: PSObject[] }> | null {
  const key = Object.keys(objects[0]).find(candidate => candidate.toLowerCase() === 'psparentpath');
  const lower = new Set(Object.keys(objects[0]).map(candidate => candidate.toLowerCase()));
  if (key === undefined || !lower.has('thumbprint') || !lower.has('subject')) return null;
  const groups = new Map<string, PSObject[]>();
  for (const object of objects) {
    const parent = String((object as Record<string, unknown>)[key] ?? '');
    groups.set(parent, [...(groups.get(parent) ?? []), object]);
  }
  return [...groups].map(([parent, rows]) => ({ parent, rows }));
}

function fileSystemChildrenView(objects: PSObject[]): string | null {
  const directories = filesystemDirectories(objects);
  if (directories === null) return null;
  return directories.map(group => `\n\n    Directory: ${group.directory}\n${fileSystemChildrenTable(group.rows)}`).join('');
}

function filesystemDirectories(objects: PSObject[]): Array<{ directory: string; rows: PSObject[] }> | null {
  const lower = new Set(Object.keys(objects[0]).map(k => k.toLowerCase()));
  if (!lower.has('mode') || !lower.has('lastwritetime') || !lower.has('name')) return null;
  const fullKey = Object.keys(objects[0]).find(k => k.toLowerCase() === 'fullname');
  if (!fullKey) return null;
  const groups = new Map<string, PSObject[]>();
  for (const o of objects) {
    const full = String((o as Record<string, unknown>)[fullKey] ?? '');
    const sep = Math.max(full.lastIndexOf('\\'), full.lastIndexOf('/'));
    if (sep <= 1) return null;
    const directory = sep === 2 ? full.slice(0, 3) : full.slice(0, sep);
    groups.set(directory, [...(groups.get(directory) ?? []), o]);
  }
  return [...groups].map(([directory, rows]) => ({ directory, rows }));
}

/**
 * If the object shape matches a well-known type (Service / Process /
 * NetAdapter / NetIPAddress / DirectoryEntry), return the canonical
 * default columns. Otherwise null.
 */
/**
 * `Get-WindowsFeature` and `Install-WindowsFeature` carry views that a
 * column list cannot express: the first shows a `[X]` box computed from
 * `Installed` inside the Display Name column, the second renders one row
 * whatever the pipeline holds. Real PowerShell reaches these through a
 * format definition; here they join the filesystem banner as the shapes
 * `formatDefault` recognises itself.
 */
const FEATURE_DISPLAY_W = 56;
const FEATURE_NAME_W = 27;

function serverManagerView(objects: PSObject[]): string | null {
  const lower = new Set(Object.keys(objects[0]).map(k => k.toLowerCase()));
  if (lower.has('installstate') && lower.has('installed') && lower.has('displayname')) {
    const header = padToWidth('Display Name', FEATURE_DISPLAY_W)
      + padToWidth('Name', FEATURE_NAME_W) + 'Install State';
    const rows = objects.map((o) => {
      const box = o.Installed === true ? '[X]' : '[ ]';
      return padToWidth(`${box} ${String(o.DisplayName ?? '')}`, FEATURE_DISPLAY_W)
        + padToWidth(String(o.Name ?? ''), FEATURE_NAME_W) + String(o.InstallState ?? '');
    });
    return [header, '-'.repeat(header.length), ...rows].join('\n');
  }
  if (lower.has('success') && lower.has('restartneeded') && lower.has('featureresult')) {
    const header = 'Success Restart Needed Exit Code      Feature Result';
    const rows = objects.map((o) => {
      const result = o.FeatureResult;
      const noms = Array.isArray(result) ? result.map(String) : [];
      const list = noms.length > 0 ? `{${noms.join(', ')}}` : '{}';
      return `${padToWidth(o.Success === true ? 'True' : 'False', 8)}`
        + `${padToWidth(String(o.RestartNeeded ?? 'No'), 15)}`
        + `${padToWidth(cut(String(o.ExitCode ?? ''), 14), 15)}${list}`;
    });
    return [header, '------- -------------- ---------      --------------', ...rows].join('\n');
  }
  return null;
}

function pickDefaultColumns(keys: string[]): string[] | null {
  const lower = new Set(keys.map((k) => k.toLowerCase()));
  // Volume (Get-Volume) and Disk (Get-Disk): real PowerShell renders both
  // as tables, in the column order Storage's format file declares.
  if (lower.has('driveletter') && lower.has('healthstatus') && lower.has('sizeremaining')) {
    return ['DriveLetter', 'FriendlyName', 'FileSystemType', 'DriveType', 'HealthStatus',
            'OperationalStatus', 'SizeRemaining', 'Size'];
  }
  if (lower.has('bindinginformation') && lower.has('protocol')) return ['protocol', 'bindingInformation'];
  // Partition (Get-Partition): `DiskNumber` carries the grouping and is
  // not a column, exactly as `FullName` carries the directory banner.
  if (lower.has('partitionnumber') && lower.has('offset') && lower.has('disknumber')) {
    return ['PartitionNumber', 'DriveLetter', 'Offset', 'Size', 'Type'];
  }
  if (lower.has('number') && lower.has('isboot') && lower.has('partitionstyle')) {
    return ['Number', 'FriendlyName', 'SerialNumber', 'OperationalStatus', 'TotalSize',
            'PartitionStyle', 'IsBoot', 'IsSystem', 'UniqueId'];
  }
  // PathInfo (Get-Location): real PowerShell's default view is the Path
  // column alone; ProviderPath / Provider / Drive stay reachable to scripts.
  if (lower.has('path') && lower.has('providerpath') && lower.has('provider')) {
    return ['Path'];
  }
  if (lower.has('sharestate') && lower.has('scopename') && lower.has('path') && lower.has('sharetype')) {
    return ['Name', 'ScopeName', 'Path', 'Description'];
  }
  if (lower.has('accesscontroltype') && lower.has('accessright') && lower.has('scopename')) {
    return ['Name', 'ScopeName', 'AccountName', 'AccessControlType', 'AccessRight'];
  }
  if (lower.has('sessionid') && lower.has('clientcomputername') && lower.has('clientusername') && lower.has('numopens')) {
    return ['SessionId', 'ClientComputerName', 'ClientUserName', 'NumOpens'];
  }
  if (lower.has('servername') && lower.has('sharename') && lower.has('credential') && lower.has('dialect')) {
    return ['ServerName', 'ShareName', 'UserName', 'Credential', 'Dialect', 'NumOpens'];
  }
  if (lower.has('drivername') && lower.has('portname') && lower.has('published') && lower.has('devicetype')) {
    return ['Name', 'ComputerName', 'Type', 'DriverName', 'PortName', 'Shared', 'Published', 'DeviceType'];
  }
  if (lower.has('zonescope') && lower.has('filename') && lower.has('zonename')) {
    return ['ZoneScope', 'FileName'];
  }
  if (lower.has('processingorder') && lower.has('isenabled') && lower.has('applieson') && lower.has('level')) {
    return ['Name', 'ProcessingOrder', 'IsEnabled', 'Action'];
  }
  if (lower.has('connectionspecificsuffix') && lower.has('registerthisconnectionsaddress')) {
    return ['InterfaceAlias', 'InterfaceIndex', 'ConnectionSpecificSuffix', 'ConnectionSpecificSuffixSearchList',
            'RegisterThisConnectionsAddress', 'UseSuffixWhenRegistering'];
  }
  if (lower.has('thumbprint') && lower.has('subject') && lower.has('psparentpath')) {
    return ['Thumbprint', 'Subject'];
  }
  if (lower.has('serveraddress') && lower.has('dohtemplate')) {
    return ['ServerAddress', 'AllowFallbackToUdp', 'AutoUpgrade', 'DohTemplate'];
  }
  if (lower.has('hostname') && lower.has('recordtype') && lower.has('timestamp') && lower.has('recorddata')) {
    return ['HostName', 'RecordType', 'Type', 'Timestamp', 'TimeToLive', 'RecordData'];
  }
  if (lower.has('commandtype') && lower.has('name') && lower.has('version') && lower.has('source') && lower.has('scriptblock')) {
    return ['CommandType', 'Name', 'Version', 'Source'];
  }
  if (lower.has('macaddress') && lower.has('status') && lower.has('name') && lower.has('interfacedescription')) {
    return ['Name', 'InterfaceDescription', 'ifIndex', 'Status', 'MacAddress', 'LinkSpeed'];
  }
  // NetNeighbor: ifIndex, IPAddress, LinkLayerAddress, State, PolicyStore
  if (lower.has('linklayeraddress') && lower.has('ipaddress') && lower.has('state')) {
    return ['ifIndex', 'IPAddress', 'LinkLayerAddress', 'State', 'PolicyStore'];
  }
  // NetIPAddress: IPAddress, InterfaceAlias, AddressFamily, PrefixLength
  if (lower.has('ipaddress') && lower.has('interfacealias') && lower.has('addressfamily')) {
    return ['IPAddress', 'InterfaceAlias', 'AddressFamily', 'PrefixLength'];
  }
  // EventLogEntry: Index, Time, EntryType, Source, InstanceID, Message
  // (matches real Get-EventLog's default table view).
  if (lower.has('index') && lower.has('entrytype') && lower.has('source')
      && (lower.has('instanceid') || lower.has('eventid'))) {
    return ['Index', 'Time', 'EntryType', 'Source', 'InstanceID', 'Message'];
  }
  // LocalUser: Name, Enabled, Description
  if (lower.has('enabled') && lower.has('name') && lower.has('description')
    && lower.has('sid') && !lower.has('status')) {
    return ['Name', 'Enabled', 'Description'];
  }
  // LocalGroup: Name, Description (real PS hides SID/Members in the default
  // table, surfacing them only on Format-List or property access).
  if (lower.has('sid') && lower.has('members') && lower.has('name') && lower.has('description') && !lower.has('distinguishedname')) {
    return ['Name', 'Description'];
  }
  // PSDrive: Name, Used (GB), Free (GB), Provider, Root
  if (lower.has('provider') && lower.has('root') && lower.has('name')) {
    return ['Name', 'Used', 'Free', 'Provider', 'Root'];
  }
  // PathInfo from Get-Location: hide ProviderPath/Provider in the default
  // table, mirroring real PowerShell's PathInfo display formatter.
  if (lower.has('path') && lower.has('providerpath') && lower.has('provider') && keys.length === 3) {
    return ['Path'];
  }
  // DirectoryEntry from Get-ChildItem: Mode, LastWriteTime, Length, Name
  if (lower.has('mode') && lower.has('lastwritetime') && lower.has('name')) {
    return ['Mode', 'LastWriteTime', 'Length', 'Name'];
  }
  // PathInfo from Get-Location / pwd: real PS shows only the Path column
  // (Drive / Provider / ProviderPath stay accessible as properties).
  if (lower.has('path') && lower.has('providerpath') && lower.has('provider')
      && keys.length <= 4) {
    return ['Path'];
  }
  return null;
}

/**
 * Group-Object: group objects by one or more properties.
 *
 * Output format:
 *   Count  Name     Group
 *   -----  ----     -----
 *   5      Running  {...}
 *   2      Stopped  {...}
 */
export function groupObject(objects: PSObject[], args: string): string {
  const tokens = tokenizeArgs(args);
  const properties: string[] = [];

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i].toLowerCase();
    if (t === '-property' && tokens[i + 1]) {
      i++;
      while (i < tokens.length && !tokens[i].startsWith('-')) {
        properties.push(...tokens[i].split(',').map(s => s.trim()).filter(Boolean));
        i++;
      }
      i--;
    } else if (!t.startsWith('-')) {
      properties.push(...tokens[i].split(',').map(s => s.trim()).filter(Boolean));
    }
  }

  // Build groups
  const groups = new Map<string, PSObject[]>();
  for (const obj of objects) {
    let key: string;
    if (properties.length > 0) {
      key = properties.map(p => {
        const k = Object.keys(obj).find(ok => ok.toLowerCase() === p.toLowerCase()) || p;
        return String(obj[k] ?? '');
      }).join(', ');
    } else {
      key = Object.values(obj).map(v => String(v ?? '')).join(' ');
    }
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(obj);
  }

  // Format as table
  const result: PSObject[] = [];
  for (const [name, group] of groups) {
    result.push({ Count: group.length, Name: name, Group: `{${group.length} items}` });
  }

  if (result.length === 0) return '';
  return formatTable(result, '');
}

/**
 * ForEach-Object: run a script block for each object (legacy string-only path).
 * Full pipeline ForEach-Object is handled by the PSInterpreter; this handles
 * the PSPipeline fallback for script-block-free property selectors.
 */
export function foreachObject(objects: PSObject[], args: string): PSObject[] {
  // Extract property name from args (simplified: % { $_.Prop } not supported here)
  const prop = args.trim().replace(/^[{$_.\s]+|[}\s]+$/g, '');
  if (!prop) return objects;
  return objects.map(obj => {
    const key = Object.keys(obj).find(k => k.toLowerCase() === prop.toLowerCase()) || prop;
    return { Value: obj[key] ?? null };
  });
}

// ─── Full pipeline execution ─────────────────────────────────────

export type PipelineInput = PSObject[] | string;

/**
 * Apply a pipeline stage filter to a set of objects.
 * If input is a string, tries to parse it as a table first.
 * Returns PSObject[] for further pipeline stages, or string for final output.
 */
export function applyPipelineStage(
  input: PipelineInput,
  filter: string,
): { output: PipelineInput; formatted?: string } {
  // Ensure we have PSObject[]
  let objects: PSObject[];
  if (typeof input === 'string') {
    const parsed = parseTable(input) ?? parseKeyValueBlocks(input);
    if (parsed) {
      objects = parsed;
    } else {
      // Fall back to line-based objects
      objects = input.split('\n')
        .filter(l => l.trim())
        .map(line => ({ Line: line }));
    }
  } else {
    objects = input;
  }

  const filterLower = filter.toLowerCase().trim();
  const args = extractFilterArgs(filter);

  // Where-Object
  if (filterLower.startsWith('where-object') || filterLower.startsWith('where ') || filterLower.startsWith('where{') || filterLower === 'where' || filterLower.startsWith('?')) {
    return { output: whereObject(objects, args) };
  }

  // Select-Object
  if (filterLower.startsWith('select-object') || filterLower.startsWith('select ') || filterLower === 'select') {
    // -ExpandProperty extracts a single property as raw scalar values
    const expandMatch = args.match(/-expandproperty\s+(\S+)/i);
    if (expandMatch) {
      const propName = expandMatch[1];
      const values = objects.map(obj => {
        const key = Object.keys(obj).find(k => k.toLowerCase() === propName.toLowerCase());
        const val = key !== undefined ? obj[key] : null;
        if (val === null || val === undefined) return '';
        if (val === true) return 'True';
        if (val === false) return 'False';
        return String(val);
      }).filter(v => v !== '');
      return { output: [], formatted: values.join('\n') };
    }
    return { output: selectObject(objects, args) };
  }

  // Sort-Object
  if (filterLower.startsWith('sort-object') || filterLower.startsWith('sort ') || filterLower === 'sort') {
    return { output: sortObject(objects, args) };
  }

  // Measure-Object
  if (filterLower.startsWith('measure-object') || filterLower.startsWith('measure ') || filterLower === 'measure') {
    return { output: [], formatted: measureObject(objects, args) };
  }

  // Select-String
  if (filterLower.startsWith('select-string') || filterLower.startsWith('sls ') || filterLower === 'sls') {
    return { output: selectString(objects, args) };
  }

  // Format-Table
  if (filterLower.startsWith('format-table') || filterLower.startsWith('ft ') || filterLower === 'ft') {
    return { output: [], formatted: formatTable(objects, args) };
  }

  // Format-List
  if (filterLower.startsWith('format-list') || filterLower.startsWith('fl ') || filterLower === 'fl') {
    return { output: [], formatted: formatList(objects, args) };
  }

  // Out-String (convert to string)
  if (filterLower.startsWith('out-string')) {
    return { output: [], formatted: formatDefault(objects) };
  }

  // Out-Null — suppress all output
  if (filterLower.startsWith('out-null')) {
    return { output: [], formatted: '' };
  }

  // Group-Object / group — group by property
  if (filterLower.startsWith('group-object') || filterLower.startsWith('group ') || filterLower === 'group') {
    return { output: [], formatted: groupObject(objects, args) };
  }

  // ForEach-Object / % — transform each object (legacy pipeline path)
  if (filterLower.startsWith('foreach-object') || filterLower.startsWith('foreach ') || filterLower === 'foreach'
      || filterLower.startsWith('% ') || filterLower === '%') {
    return { output: foreachObject(objects, args) };
  }

  // Unknown filter — pass through as string
  return { output: objects };
}

/**
 * Run a full pipeline: first command output + array of filter stages.
 * Returns the final formatted string.
 */
export function runPipeline(firstOutput: PipelineInput, filters: string[]): string {
  let current: PipelineInput = firstOutput;

  for (const filter of filters) {
    const result = applyPipelineStage(current, filter);
    if (result.formatted !== undefined) {
      // A formatter was applied — return its output
      // (subsequent filters would process the formatted string)
      current = result.formatted;
      continue;
    }
    current = result.output;
  }

  // Final output
  if (typeof current === 'string') return current;
  if (Array.isArray(current) && current.length > 0) return formatDefault(current);
  return '';
}

// ─── Helpers ─────────────────────────────────────────────────────

function extractFilterArgs(filter: string): string {
  // Remove the cmdlet name, return the rest
  const parts = filter.trim().split(/\s+/);
  // Handle aliases like ? { ... }
  if (parts[0] === '?') return parts.slice(1).join(' ');
  return parts.slice(1).join(' ');
}

/**
 * Tokenize arguments respecting quotes and braces.
 */
function tokenizeArgs(args: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let inQuote: string | null = null;
  let braceDepth = 0;

  for (let i = 0; i < args.length; i++) {
    const ch = args[i];

    if (inQuote) {
      current += ch;
      if (ch === inQuote) {
        inQuote = null;
      }
      continue;
    }

    if (ch === '{') {
      braceDepth++;
      current += ch;
      continue;
    }
    if (ch === '}') {
      braceDepth--;
      current += ch;
      continue;
    }

    if (braceDepth > 0) {
      current += ch;
      continue;
    }

    if (ch === '"' || ch === "'") {
      inQuote = ch;
      current += ch;
      continue;
    }

    if (ch === ' ' || ch === '\t') {
      if (current) {
        tokens.push(current);
        current = '';
      }
      continue;
    }

    current += ch;
  }
  if (current) tokens.push(current);

  // Clean quotes from tokens
  return tokens.map(t => t.replace(/^['"]|['"]$/g, ''));
}

// ─── Structured cmdlet output builders ───────────────────────────
// These return PSObject[] for use in pipelines.


export function buildServiceObjects(): PSObject[] {
  return [
    { Status: 'Running', Name: 'Dhcp',              DisplayName: 'DHCP Client' },
    { Status: 'Running', Name: 'Dnscache',           DisplayName: 'DNS Client' },
    { Status: 'Running', Name: 'EventLog',           DisplayName: 'Windows Event Log' },
    { Status: 'Running', Name: 'LanmanServer',       DisplayName: 'Server' },
    { Status: 'Running', Name: 'LanmanWorkstation',  DisplayName: 'Workstation' },
    { Status: 'Running', Name: 'mpssvc',             DisplayName: 'Windows Defender Firewall' },
    { Status: 'Running', Name: 'RpcSs',              DisplayName: 'Remote Procedure Call (RPC)' },
    { Status: 'Running', Name: 'Spooler',            DisplayName: 'Print Spooler' },
    { Status: 'Running', Name: 'W32Time',            DisplayName: 'Windows Time' },
    { Status: 'Running', Name: 'WinRM',              DisplayName: 'Windows Remote Management (WS-Management)' },
  ];
}

export function buildCommandObjects(): PSObject[] {
  return [
    { CommandType: 'Cmdlet', Name: 'Clear-Host',             Version: '3.1.0.0', Source: 'Microsoft.PowerShell.Core' },
    { CommandType: 'Cmdlet', Name: 'Copy-Item',              Version: '3.1.0.0', Source: 'Microsoft.PowerShell.Management' },
    { CommandType: 'Cmdlet', Name: 'Get-ChildItem',          Version: '3.1.0.0', Source: 'Microsoft.PowerShell.Management' },
    { CommandType: 'Cmdlet', Name: 'Get-Command',            Version: '3.0.0.0', Source: 'Microsoft.PowerShell.Core' },
    { CommandType: 'Cmdlet', Name: 'Get-Content',            Version: '3.1.0.0', Source: 'Microsoft.PowerShell.Management' },
    { CommandType: 'Cmdlet', Name: 'Get-Help',               Version: '3.0.0.0', Source: 'Microsoft.PowerShell.Core' },
    { CommandType: 'Cmdlet', Name: 'Get-Location',           Version: '3.1.0.0', Source: 'Microsoft.PowerShell.Management' },
    { CommandType: 'Cmdlet', Name: 'Get-NetAdapter',         Version: '2.0.0.0', Source: 'NetAdapter' },
    { CommandType: 'Cmdlet', Name: 'Get-NetIPAddress',       Version: '1.0.0.0', Source: 'NetTCPIP' },
    { CommandType: 'Cmdlet', Name: 'Get-NetIPConfiguration', Version: '1.0.0.0', Source: 'NetTCPIP' },
    { CommandType: 'Cmdlet', Name: 'Get-Process',            Version: '3.1.0.0', Source: 'Microsoft.PowerShell.Management' },
    { CommandType: 'Cmdlet', Name: 'Move-Item',              Version: '3.1.0.0', Source: 'Microsoft.PowerShell.Management' },
    { CommandType: 'Cmdlet', Name: 'New-Item',               Version: '3.1.0.0', Source: 'Microsoft.PowerShell.Management' },
    { CommandType: 'Cmdlet', Name: 'Remove-Item',            Version: '3.1.0.0', Source: 'Microsoft.PowerShell.Management' },
    { CommandType: 'Cmdlet', Name: 'Rename-Item',            Version: '3.1.0.0', Source: 'Microsoft.PowerShell.Management' },
    { CommandType: 'Cmdlet', Name: 'Set-Content',            Version: '3.1.0.0', Source: 'Microsoft.PowerShell.Management' },
    { CommandType: 'Cmdlet', Name: 'Set-Location',           Version: '3.1.0.0', Source: 'Microsoft.PowerShell.Management' },
    { CommandType: 'Cmdlet', Name: 'Test-Connection',        Version: '3.1.0.0', Source: 'Microsoft.PowerShell.Management' },
    { CommandType: 'Cmdlet', Name: 'Write-Host',             Version: '3.1.0.0', Source: 'Microsoft.PowerShell.Utility' },
    { CommandType: 'Cmdlet', Name: 'Write-Output',           Version: '3.1.0.0', Source: 'Microsoft.PowerShell.Utility' },
  ];
}

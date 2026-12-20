import { fnmatch } from '../fs/Glob';
import type { EnabledState } from '../LinuxServiceManager';

export interface UnitFileEntry {
  readonly id: string;
  readonly state: EnabledState;
}

export interface UnitFileListRequest {
  readonly states: readonly string[];
  readonly types: readonly string[];
  readonly patterns: readonly string[];
  readonly legend: boolean;
}

const PRESETLESS_STATES: ReadonlySet<string> = new Set(['alias', 'static', 'generated', 'transient']);

export function showsPresetFor(state: string): boolean {
  return !PRESETLESS_STATES.has(state);
}

export function vendorPresetOf(state: string): 'enabled' | null {
  return showsPresetFor(state) ? 'enabled' : null;
}

function suffixOf(id: string): string {
  const dot = id.lastIndexOf('.');
  return dot < 0 ? '' : id.slice(dot);
}

function compareCaseless(a: string, b: string): number {
  const left = a.toLowerCase();
  const right = b.toLowerCase();
  return left < right ? -1 : left > right ? 1 : 0;
}

function compareUnitFiles(a: UnitFileEntry, b: UnitFileEntry): number {
  const bySuffix = suffixOf(a.id) !== '' && suffixOf(b.id) !== '' ? compareCaseless(suffixOf(a.id), suffixOf(b.id)) : 0;
  return bySuffix !== 0 ? bySuffix : compareCaseless(a.id, b.id);
}

function shown(entry: UnitFileEntry, request: UnitFileListRequest): boolean {
  if (request.patterns.length > 0 && !request.patterns.some((pattern) => fnmatch(pattern, entry.id))) return false;
  if (request.types.length > 0) {
    const suffix = suffixOf(entry.id);
    if (suffix === '' || !request.types.includes(suffix.slice(1))) return false;
  }
  return request.states.length === 0 || request.states.includes(entry.state);
}

function renderTable(rows: readonly (readonly string[])[]): string[] {
  const widths = rows[0].map((_, column) => Math.max(...rows.map((row) => row[column].length)));
  return rows.map((row) => row.map((cell, column) => cell.padEnd(widths[column])).join(' ').replace(/ +$/, ''));
}

export function listUnitFiles(entries: readonly UnitFileEntry[], request: UnitFileListRequest): { output: string; exitCode: number } {
  const listed = entries.filter((entry) => shown(entry, request)).sort(compareUnitFiles);
  const rows = listed.map((entry) => [entry.id, entry.state, vendorPresetOf(entry.state) ?? '-']);
  const body = request.legend ? [['UNIT FILE', 'STATE', 'VENDOR PRESET'], ...rows] : rows;
  const lines = body.length > 0 ? renderTable(body) : [];
  if (request.legend) lines.push('', `${listed.length} unit files listed.`);
  return { output: lines.join('\n'), exitCode: listed.length === 0 ? 1 : 0 };
}

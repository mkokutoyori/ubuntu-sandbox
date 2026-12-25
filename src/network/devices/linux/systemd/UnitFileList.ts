import { fnmatch } from '../fs/Glob';
import type { EnabledState } from '../LinuxServiceManager';
import { systemdPalette, underlined, type SystemdPalette } from './SystemdColors';
import { UNSET_CELL, renderTable, type TableCell, type TableColumn } from './SystemdTable';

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

const UNIT_FILE_COLUMNS: readonly TableColumn[] = [
  { header: 'unit file', align: 'left' }, { header: 'state', align: 'left' }, { header: 'vendor preset', align: 'left' },
];

const REFUSED_STATES: ReadonlySet<string> = new Set(['masked', 'masked-runtime', 'disabled', 'bad']);
const ACCEPTED_STATES: ReadonlySet<string> = new Set(['enabled', 'alias']);

function unitFileCells(entry: UnitFileEntry, closesType: boolean, palette: SystemdPalette): TableCell[] {
  const shade = (sequence: string): string => (closesType ? underlined(sequence) : sequence);
  const plain = closesType ? underlined(palette.normal) : '';
  const stateColor = REFUSED_STATES.has(entry.state) ? shade(palette.highlightRed)
    : ACCEPTED_STATES.has(entry.state) ? shade(palette.highlightGreen) : plain;
  const preset = vendorPresetOf(entry.state);
  return [
    { kind: 'string', value: entry.id, color: plain, gapColor: plain },
    { kind: 'string', value: entry.state, color: stateColor, gapColor: stateColor },
    preset === null ? { kind: 'empty', color: shade(palette.grey) } : { kind: 'string', value: preset, color: shade(palette.highlightGreen) },
  ];
}

export function listUnitFiles(entries: readonly UnitFileEntry[], request: UnitFileListRequest, palette: SystemdPalette = systemdPalette(false)): { output: string; exitCode: number } {
  const listed = entries.filter((entry) => shown(entry, request)).sort(compareUnitFiles);
  const rows = listed.map((entry, index) => unitFileCells(entry, index + 1 < listed.length && suffixOf(entry.id) !== suffixOf(listed[index + 1].id), palette));
  const lines = renderTable(UNIT_FILE_COLUMNS, rows, request.legend, palette, undefined, UNSET_CELL).split('\n').slice(0, -1);
  if (request.legend) lines.push('', `${listed.length} unit files listed.`);
  return { output: lines.join('\n'), exitCode: listed.length === 0 ? 1 : 0 };
}

import { smartJson, smartTable, type SmartColumn, type SmartJsonValue } from '../../commands/Smartcols';
import { sizeToHumanString } from '../../commands/UtilLinuxSize';
import type { LongOption } from '../../commands/Getopt';
import { flagOption, HELP_AND_VERSION, helpTail, ProcessTool, valuedOption, type ToolOutcome } from './ProcessTool';

export interface LockFile {
  readonly path: string;
  readonly size: number;
}

export interface LslocksHost {
  procLocks(): string;
  commandNameOf(pid: number): string | null;
  fileHeldBy(pid: number, inode: number): LockFile | null;
  mountPointOf(major: number, minor: number): string | null;
}

interface LockRow {
  readonly id: number;
  readonly command: string;
  readonly pid: number;
  readonly type: string;
  readonly mode: string;
  readonly mandatory: boolean;
  readonly blocked: boolean;
  readonly start: number;
  readonly end: number;
  readonly path: string;
  readonly size: number;
}

interface LockColumn extends SmartColumn {
  readonly help: string;
  readonly number?: boolean;
  readonly value: (row: LockRow, all: readonly LockRow[], bytes: boolean) => string;
}

const EOF = 'EOF';

const blockerOf = (row: LockRow, all: readonly LockRow[]): string => {
  const blocker = row.blocked ? all.find((other) => other.id === row.id && !other.blocked)?.pid : undefined;
  return blocker === undefined ? '' : String(blocker);
};
const shownSize = (size: number, bytes: boolean): string => (size === 0 ? '' : bytes ? String(size) : sizeToHumanString(size));

const COLUMNS: readonly LockColumn[] = [
  { name: 'COMMAND', hint: 15, help: 'command of the process holding the lock', value: ({ command }) => command },
  { name: 'PID', hint: 5, right: true, number: true, help: 'PID of the process holding the lock', value: ({ pid }) => String(pid) },
  { name: 'TYPE', hint: 5, right: true, help: 'kind of lock', value: ({ type }) => type },
  { name: 'SIZE', hint: 4, right: true, help: 'size of the lock', value: ({ size }, _, bytes) => shownSize(size, bytes) },
  { name: 'MODE', hint: 5, help: 'lock access mode', value: ({ mode, blocked }) => `${mode}${blocked ? '*' : ''}` },
  { name: 'M', hint: 1, help: 'mandatory state of the lock: 0 (none), 1 (set)', value: ({ mandatory }) => (mandatory ? '1' : '0') },
  { name: 'START', hint: 10, right: true, number: true, help: 'relative byte offset of the lock', value: ({ start }) => String(start) },
  { name: 'END', hint: 10, right: true, number: true, help: 'ending offset of the lock', value: ({ end }) => String(end) },
  { name: 'PATH', help: 'path of the locked file', value: ({ path }) => path },
  { name: 'BLOCKER', right: true, number: true, help: 'PID of the process blocking the lock', value: blockerOf },
];
const DEFAULT_COLUMNS = COLUMNS.slice(0, -1);

const JSON_OPTION = flagOption('json', 'J');
const RAW_OPTION = flagOption('raw', 'r');
const OUTPUT_ALL = 'A';
const LONG_OPTIONS: readonly LongOption[] = [
  flagOption('bytes', 'b'), JSON_OPTION, valuedOption('pid', 'p'), HELP_AND_VERSION[0], valuedOption('output', 'o'), flagOption('output-all', OUTPUT_ALL),
  flagOption('notruncate', 'u'), HELP_AND_VERSION[1], flagOption('noheadings', 'n'), RAW_OPTION, flagOption('noinaccessible', 'i'),
];

const USAGE = `
Usage:
 lslocks [options]

List local system locks.

Options:
 -b, --bytes            print SIZE in bytes rather than in human readable format
 -J, --json             use JSON output format
 -i, --noinaccessible   ignore locks without read permissions
 -n, --noheadings       don't print headings
 -o, --output <list>    define which output columns to use
     --output-all       output all columns
 -p, --pid <pid>        display only locks held by this process
 -r, --raw              use the raw output format
 -u, --notruncate       don't truncate text in columns

${helpTail(24, 'lslocks(8)').replace('\nFor more', `\nAvailable output columns:\n${COLUMNS.map(({ name, help }) => ` ${name.padStart(11)}  ${help}\n`).join('')}\nFor more`)}`;

function lockRows(host: LslocksHost, onlyAccessible: boolean): readonly LockRow[] {
  const rows: LockRow[] = [];
  for (const line of host.procLocks().split('\n').filter((text) => text !== '')) {
    const [id, ...fields] = line.split(/\s+/);
    const blocked = fields[0] === '->';
    const [type, nature, mode, holder, file, start, end] = blocked ? fields.slice(1) : fields;
    const pid = Number(holder);
    const [major, minor, inode] = file.split(':');
    const held = host.fileHeldBy(pid, Number(inode));
    if (held === null && onlyAccessible) continue;
    const mountPoint = held === null ? host.mountPointOf(parseInt(major, 16), parseInt(minor, 16)) : null;
    rows.unshift({
      id: parseInt(id, 10), type, mode, pid, blocked, mandatory: nature.startsWith('M'),
      command: pid > 0 ? host.commandNameOf(pid) ?? '(unknown)' : '(undefined)',
      start: start === EOF ? 0 : Number(start), end: end === EOF ? 0 : Number(end),
      path: held?.path ?? (mountPoint === null ? '' : `${mountPoint}...`), size: held?.size ?? 0,
    });
  }
  return rows;
}

export function runLslocks(args: readonly string[], host: LslocksHost): ToolOutcome {
  return ProcessTool.run('lslocks', (tool) => {
    const { options } = tool.options(args, 'biJp:o:nruhV', LONG_OPTIONS, USAGE);
    const given = new Set<string>();
    let columns: readonly LockColumn[] = DEFAULT_COLUMNS;
    let pid = 0;
    let list: string | null = null;
    for (const { letter, argument } of options) {
      given.add(letter);
      tool.refuseTogether([JSON_OPTION, RAW_OPTION], given);
      if (letter === 'p') pid = tool.int32(argument, 'invalid PID argument');
      else if (letter === 'o') list = argument;
      else if (letter === OUTPUT_ALL) columns = COLUMNS;
    }
    if (list !== null) columns = tool.columns(list, COLUMNS, columns);
    const all = lockRows(host, given.has('i'));
    if (all.length === 0) return;
    const bytes = given.has('b');
    const rows = all.filter((row) => pid === 0 || row.pid === pid).map((row) => columns.map((column) => ({ column, text: column.value(row, all, bytes) })));
    if (!given.has('J')) {
      tool.print(smartTable(columns, rows.map((cells) => cells.map(({ text }) => text)), { raw: given.has('r'), headings: !given.has('n') }));
      return;
    }
    const typed = ({ column, text }: { column: LockColumn; text: string }): SmartJsonValue => {
      if (text === '') return null;
      if (column.name === 'M') return text === '1';
      return column.number === true || (column.name === 'SIZE' && bytes) ? Number(text) : text;
    };
    tool.print(smartJson('locks', columns.map(({ name }) => name), rows.map((cells) => cells.map(typed))));
  });
}

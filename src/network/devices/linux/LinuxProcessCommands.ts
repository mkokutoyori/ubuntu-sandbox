/**
 * LinuxProcessCommands — ps, top, kill, pidof, pgrep, pkill, systemctl, service.
 *
 * These commands wrap LinuxProcessManager and LinuxServiceManager and format
 * their output to match real Ubuntu/Debian binaries closely enough that
 * scripts that parse the output keep working.
 */

import { runPgrep, runPidof } from './PgrepCommand';
import { simulationDate } from '@/network/core/SystemClock';

import type { LinuxProcessManager, ProcessInfo, Signal } from './LinuxProcessManager';
import { SIGNAL_NUMBERS } from './LinuxProcessManager';
import { killTarget, killUsage, parseKill } from '@/bash/runtime/KillBuiltin';
import { convertSignalSpecs, signalListing } from '@/bash/runtime/Signals';
import type { LinuxServiceManager, OperationResult, UnitFileChange } from './LinuxServiceManager';
import type { LinuxJobTable } from './jobs/LinuxJobTable';
import { memPercent, sharedKib, topCommand, taskBucketOf, type TaskBucket } from './system/ProcFormat';
import { padToWidth } from '../shells/cli/TextTable';

function topCpuTime(ms: number): string {
  const min = Math.floor(ms / 60_000);
  const sec = Math.floor((ms % 60_000) / 1000);
  const cs = Math.floor((ms % 1000) / 10);
  return `${min}:${String(sec).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

import { CPU_IDLE_LINE, IDLE_LOAD_AVERAGE } from './system/LoadAverage';
import { systemdPalette, underlined, type SystemdPalette } from './systemd/SystemdColors';
import { UNSET_CELL, renderTable, type TableCell } from './systemd/SystemdTable';
import { fullUnitName, unitSuffix } from './systemd/DependencyGraph';
import { runSystemctlShow } from './systemd/systemctl/SystemctlShow';
import { runSystemctlSetProperty } from './systemd/systemctl/SystemctlSetProperty';
import { systemctlHelp } from './systemd/systemctl/SystemctlHelp';
import { renderSystemStatus } from './systemd/systemctl/SystemStatus';
import { alarming, renderUnitStatus, unitFileChangedWarning } from './systemd/systemctl/UnitStatus';
import { renderDependencyTree } from './systemd/DependencyTree';
import { systemdVersionText } from './systemd/SystemdVersion';
import { compareUnitIds, listUnitFiles, type UnitFileListRequest } from './systemd/UnitFileList';
import { jobTypeOf } from './systemd/ManagerCalls';
import { systemState } from './systemd/properties/ManagerProperties';
import { UnitFileInstaller, type InstallerOutcome } from './systemd/UnitFileInstaller';
import { fnmatch } from './fs/Glob';
import { listSockets, listTimers, type ActivationListRequest } from './systemd/systemctl/ActivationLists';

/** Parameters describing the calling shell, used to render `ps` output. */
export interface ProcessCmdContext {
  pm: LinuxProcessManager;
  userUid?: (name: string) => number;
  utf8Locale?: boolean;
  groupGid?: (name: string) => number;
  currentUser: string;
  currentUid: number;
  /** TTY of the current shell session, e.g. "pts/0". */
  tty: string;
  /** PID of the interactive `-bash`, so `ps -p $$` resolves. */
  shellPid?: number;
  zone?: string;
  /** PID of whoever is currently executing this command (`currentBashPid()`);
   *  used by `nice <cmd>`, which applies to the calling process, not `shellPid`. */
  currentPid?: number;
  /** Reads a file of the machine (relative paths resolve against the shell's cwd) — backs `pgrep -F`. */
  readFile?: (path: string) => string | null;
  /** Cgroup v2 path of a process, as `/proc/<pid>/cgroup` shows it after `0::` — backs `pgrep --cgroup`. */
  cgroupOf?: (pid: number) => string;
  /** Optional per-shell job table — needed for `kill %N` jobspec resolution. */
  jobs?: LinuxJobTable;
  /** Seconds since boot, for `top`'s header. Same source as `uptime`. */
  uptimeSeconds?: number;
  /** Host memory model — same source as `free` / `/proc/meminfo`. */
  memory?: import('../host/hardware').MemoryProfile;
}

function transientSelfProcess(ctx: ProcessCmdContext, comm: string): ProcessInfo {
  const peers = ctx.pm.list();
  const maxPid = peers.reduce((m, p) => Math.max(m, p.pid), 1);
  return {
    pid: maxPid + 1,
    ppid: ctx.currentPid ?? ctx.shellPid ?? 1,
    pgid: ctx.shellPid ?? 1,
    sid: ctx.shellPid ?? 1,
    uid: ctx.currentUid,
    gid: ctx.currentUid,
    user: ctx.currentUser,
    command: comm,
    comm,
    args: [comm],
    state: 'R',
    startTime: simulationDate(),
    cpuTime: 0,
    vsize: 12 * 1024,
    rss: 3 * 1024,
    tty: ctx.tty,
    nice: 0,
    priority: 20,
    cwd: '/',
    exe: `/usr/bin/${comm}`,
  };
}

// ─── top ──────────────────────────────────────────────────────────────

const TOP_USAGE = [
  '',
  'Usage:',
  ' top [options]',
  '',
  'Options:',
  " -b, --batch-mode                run in non-interactive batch mode",
  " -c, --cmdline-toggle            reverse last remembered 'c' state",
  ' -d, --delay =SECS [.TENTHS]     iterative delay as SECS [.TENTHS]',
  ' -E, --scale-summary-mem =SCALE  set mem as: k,m,g,t,p,e for SCALE',
  ' -e, --scale-task-mem =SCALE     set mem with: k,m,g,t,p for SCALE',
  ' -H, --threads-show              show tasks plus all their threads',
  " -i, --idle-toggle               reverse last remembered 'i' state",
  ' -n, --iterations =NUMBER        exit on maximum iterations NUMBER',
  ' -O, --list-fields               output all field names, then exit',
  ' -o, --sort-override =FIELD      force sorting on this named FIELD',
  ' -p, --pid =PIDLIST              monitor only the tasks in PIDLIST',
  " -S, --accum-time-toggle         reverse last remembered 'S' state",
  ' -s, --secure-mode               run with secure mode restrictions',
  ' -U, --filter-any-user =USER     show only processes owned by USER',
  ' -u, --filter-only-euser =USER   show only processes owned by USER',
  ' -w, --width [=COLUMNS]          change print width [,use COLUMNS]',
  " -1, --single-cpu-toggle         reverse last remembered '1' state",
  '',
  ' -h, --help                      display this help text, then exit',
  ' -V, --version                   output version information & exit',
  '',
  'For more details see top(1).',
].join('\n');

const TOP_FIELDS: Readonly<Record<string, (p: ProcessInfo, upSec: number) => number | string>> = {
  PID: (p) => p.pid, USER: (p) => p.user, PR: (p) => p.priority, NI: (p) => p.nice, VIRT: (p) => p.vsize,
  RES: (p) => p.rss, SHR: (p) => sharedKib(p), S: (p) => p.state[0],
  '%CPU': (p, upSec) => (upSec > 0 ? ((p.cpuTime / 1000) / upSec) * 100 : 0), '%MEM': (p) => Number(memPercent(p.rss)),
  'TIME+': (p) => p.cpuTime, COMMAND: (p) => p.comm,
};
const TOP_NUMERIC_SORT = new Set(['PID', 'PR', 'NI', 'VIRT', 'RES', 'SHR', '%CPU', '%MEM', 'TIME+']);

export function runTop(args: string[], ctx: ProcessCmdContext): KillResult {
  let iterations = 1;
  let sortField: string | null = null;
  let pids: number[] | null = null;
  let user: string | null = null;
  let width = 80;
  let fullCommand = false;
  const fail = (line: string): KillResult => ({ output: '', stderr: `${line}\n`, exitCode: 1 });
  const valued = new Set(['d', 'n', 'o', 'p', 'u', 'U', 'w', 'E', 'e']);
  for (let index = 0; index < args.length; index++) {
    const token = args[index];
    if (!token.startsWith('-') || token === '-') continue;
    const long = token.startsWith('--') ? token.slice(2).split('=') : null;
    if (long !== null) {
      const map: Record<string, string> = { 'batch-mode': 'b', 'cmdline-toggle': 'c', delay: 'd', iterations: 'n', 'sort-override': 'o', pid: 'p', 'filter-only-euser': 'u', 'filter-any-user': 'U', width: 'w', help: 'h', version: 'V', 'threads-show': 'H', 'idle-toggle': 'i', 'list-fields': 'O', 'accum-time-toggle': 'S', 'secure-mode': 's', 'single-cpu-toggle': '1' };
      const letter = map[long[0]];
      if (letter === undefined) return fail(`top: unrecognized option '--${long[0]}'`);
      args = [...args.slice(0, index), `-${letter}${long[1] !== undefined ? long[1] : ''}`, ...args.slice(index + 1)];
      index--;
      continue;
    }
    for (let at = 1; at < token.length; at++) {
      const letter = token[at];
      if (letter === 'h') return { output: TOP_USAGE, exitCode: 0 };
      if (letter === 'V') return { output: 'top from procps-ng 4.0.4', exitCode: 0 };
      if (letter === 'b' || letter === 'H' || letter === 'i' || letter === 'S' || letter === 's' || letter === '1') continue;
      if (letter === 'c') { fullCommand = true; continue; }
      if (letter === 'O') {
        return { output: Object.keys(TOP_FIELDS).join('\n'), exitCode: 0 };
      }
      if (!valued.has(letter)) return fail(`top: invalid option -- '${letter}'`);
      const rest = token.slice(at + 1);
      const value = rest !== '' ? rest : (args[++index] ?? '');
      if (letter === 'n') {
        if (!/^\d+$/.test(value)) return fail(`top: bad iterations argument '${value}'`);
        iterations = Number(value);
      } else if (letter === 'd') {
        if (!/^\d+(\.\d)?$/.test(value)) return fail(`top: bad delay interval '${value}'`);
      } else if (letter === 'p') {
        pids = [];
        for (const item of value.split(',').filter(Boolean)) {
          if (!/^\d+$/.test(item)) return fail(`top: bad pid '${item}'`);
          pids.push(Number(item));
        }
      } else if (letter === 'u' || letter === 'U') {
        if (!/^\d+$/.test(value) && (ctx.userUid?.(value) ?? 0) < 0) return fail(`top: bad user name '${value}'`);
        user = value;
      } else if (letter === 'o') {
        const field = value.replace(/^[+-]/, '').toUpperCase();
        if (!(field in TOP_FIELDS)) return fail(`top: unrecognized field name '${value}'`);
        sortField = value.toUpperCase();
      } else if (letter === 'w') {
        const columns = Number(value);
        if (Number.isFinite(columns) && columns > 0) width = columns;
      }
      break;
    }
  }
  const snapshot = renderTop(ctx, { sortField, pids, user, width, fullCommand });
  return { output: Array.from({ length: Math.max(iterations, 1) }, () => snapshot).join('\n'), exitCode: 0 };
}

interface TopView {
  sortField: string | null;
  pids: number[] | null;
  user: string | null;
  width: number;
  fullCommand: boolean;
}

export function cmdTop(args: string[], ctx: ProcessCmdContext): string {
  const result = runTop(args, ctx);
  return result.stderr === undefined ? result.output : `${result.stderr.replace(/\n$/, '')}`;
}

function renderTop(ctx: ProcessCmdContext, view: TopView): string {
  const everyone = [...ctx.pm.list(), transientSelfProcess(ctx, 'top')];
  let procs = everyone;
  if (view.pids !== null) procs = procs.filter((p) => view.pids!.includes(p.pid));
  if (view.user !== null) {
    const uid = /^\d+$/.test(view.user) ? Number(view.user) : (ctx.userUid?.(view.user) ?? -1);
    procs = procs.filter((p) => p.uid === uid);
  }
  const upSec = ctx.uptimeSeconds ?? 0;
  if (view.sortField !== null) {
    const ascending = view.sortField.startsWith('+');
    const name = view.sortField.replace(/^[+-]/, '');
    const key = TOP_FIELDS[name];
    const numeric = TOP_NUMERIC_SORT.has(name);
    procs = [...procs].sort((a, b) => {
      const left = key(a, upSec);
      const right = key(b, upSec);
      const order = numeric ? Number(left) - Number(right) : String(left).localeCompare(String(right), 'en');
      return (numeric && !ascending ? -order : order) || a.pid - b.pid;
    });
  }
  const now = simulationDate();
  const timeStr = now.toLocaleTimeString('en-US', { hour12: false });
  const mib = (kib: number) => Math.round(kib / 1024);
  const mem = ctx.memory;
  const totalMem = mem ? mib(mem.totalKib) : 3981;
  const usedMem = mem ? mib(mem.usedKib) : 1258;
  const freeMem = mem ? mib(mem.freeKib) : 1468;
  const bufCache = mem ? mib(mem.buffCacheKib) : 1254;
  const tally = (bucket: TaskBucket) => everyone.filter((p) => taskBucketOf(p.state) === bucket).length;

  const lines: string[] = [];
  const upDays = Math.floor(upSec / 86_400);
  const upH = Math.floor((upSec % 86_400) / 3600);
  const upM = Math.floor((upSec % 3600) / 60);
  const upClause = upDays > 0
    ? `${upDays} day${upDays > 1 ? 's' : ''}, ${upH}:${String(upM).padStart(2, '0')}`
    : upH > 0 ? `${upH}:${String(upM).padStart(2, '0')}` : `${upM} min`;
  lines.push(`top - ${timeStr} up  ${upClause},  1 user,  load average: ${IDLE_LOAD_AVERAGE}`);
  lines.push(`Tasks: ${everyone.length} total,  ${tally('running')} running, ${tally('sleeping')} sleeping,  ${tally('stopped')} stopped,  ${tally('zombie')} zombie`);
  lines.push(`%Cpu(s):  ${CPU_IDLE_LINE}`);
  lines.push(`MiB Mem :  ${totalMem}.0 total,  ${freeMem}.0 free,  ${usedMem}.0 used,  ${bufCache}.0 buff/cache`);
  lines.push('MiB Swap:  2048.0 total,  2048.0 free,      0.0 used.  2519.0 avail Mem');
  lines.push('');
  lines.push('    PID USER      PR  NI    VIRT    RES    SHR S  %CPU  %MEM     TIME+ COMMAND');
  const commandWidth = Math.max(view.width - 70, 1);
  const clip = (text: string): string => (text.length > commandWidth ? `${text.slice(0, commandWidth - 1)}+` : text);
  for (const p of procs) {
    const pcpu = upSec > 0 ? ((p.cpuTime / 1000) / upSec) * 100 : 0;
    const user = p.user.length > 8 ? `${p.user.slice(0, 7)}+` : p.user;
    lines.push(
      [
        padToWidth(String(p.pid), 7, 'right'),
        padToWidth(user, 8),
        padToWidth(String(p.priority), 3, 'right'),
        padToWidth(String(p.nice), 3, 'right'),
        padToWidth(String(p.vsize), 7, 'right'),
        padToWidth(String(p.rss), 6, 'right'),
        padToWidth(String(sharedKib(p)), 6, 'right'),
        p.state[0],
        padToWidth(pcpu.toFixed(1), 5, 'right'),
        padToWidth(memPercent(p.rss), 5, 'right'),
        padToWidth(topCpuTime(p.cpuTime), 9, 'right'),
        clip(view.fullCommand ? p.command : p.comm.replace(/^\[(.*)\]$/, '$1')),
      ].join(' '),
    );
  }
  return lines.join('\n');
}

// ─── kill ─────────────────────────────────────────────────────────────

/** Map a -<num> or -SIGFOO style argument to a Signal name. */
export function parseSignalArg(token: string): Signal | null {
  const cleaned = token.replace(/^-/, '');
  // Numeric form: -9, -15, etc.
  if (/^\d+$/.test(cleaned)) {
    const num = parseInt(cleaned, 10);
    for (const [name, n] of Object.entries(SIGNAL_NUMBERS)) {
      if (n === num) return name as Signal;
    }
    return null;
  }
  // Symbolic forms: SIGTERM, TERM, sigterm, term, KILL, etc.
  const upper = cleaned.toUpperCase();
  const candidates = [upper, `SIG${upper}`];
  for (const c of candidates) {
    if ((SIGNAL_NUMBERS as Record<string, number>)[c] !== undefined) {
      return c as Signal;
    }
  }
  return null;
}

export interface KillResult {
  output: string;
  exitCode: number;
  stderr?: string;
}

export function cmdKill(args: string[], ctx: ProcessCmdContext): KillResult {
  const request = parseKill(args);
  if (request.kind === 'usage') return { output: '', stderr: killUsage(), exitCode: 2 };
  if (request.kind === 'refused') return { output: '', stderr: `${request.message}\n`, exitCode: 1 };
  if (request.kind === 'listing') {
    if (request.specifications.length === 0) return { output: signalListing().replace(/\n$/, ''), exitCode: 0 };
    const converted = convertSignalSpecs(request.specifications);
    return { output: converted.output.replace(/\n$/, ''), ...(converted.diagnostics === '' ? {} : { stderr: converted.diagnostics }), exitCode: converted.exitCode };
  }

  const signal = request.signal === null ? null : parseSignalArg(request.signal);
  const errors: string[] = [];
  let succeeded = false;
  for (const word of request.targets) {
    const target = killTarget(word);
    if (target.kind === 'invalid') {
      errors.push(target.message);
      continue;
    }
    const pid = target.kind === 'process' ? Math.abs(target.pid) : ctx.jobs?.resolve(target.specification)?.pid;
    if (pid === undefined) {
      errors.push(`kill: ${word}: no such job`);
      continue;
    }
    if (!ctx.pm.get(pid)) errors.push(`kill: (${target.kind === 'process' ? target.pid : pid}) - No such process`);
    else if (signal !== null && !ctx.pm.kill(pid, signal)) errors.push(`kill: (${target.kind === 'process' ? target.pid : pid}) - Operation not permitted`);
    else {
      succeeded = true;
      if (target.kind === 'job' && (signal === 'SIGTERM' || signal === 'SIGHUP')) ctx.pm.resume(pid);
    }
  }
  return { output: '', exitCode: succeeded ? 0 : 1, ...(errors.length === 0 ? {} : { stderr: `${errors.join('\n')}\n` }) };
}

// ─── pidof / pgrep / pkill ────────────────────────────────────────────

export function cmdPidof(args: string[], ctx: ProcessCmdContext): KillResult {
  return runPidof(args, ctx);
}

export function cmdPgrep(args: string[], ctx: ProcessCmdContext): KillResult {
  return runPgrep('pgrep', args, ctx);
}

export function cmdPkill(args: string[], ctx: ProcessCmdContext): KillResult {
  return runPgrep('pkill', args, ctx);
}

/**
 * `killall` — signal every process whose command name matches *exactly*.
 * PID 1 (init/systemd) is protected: it can never be signalled, exactly as
 * on a real host.
 */
export function cmdKillall(args: string[], ctx: ProcessCmdContext): KillResult {
  let signal: Signal = 'SIGTERM';
  const names: string[] = [];
  for (const a of args) {
    if (a.startsWith('-')) {
      const sig = parseSignalArg(a);
      if (sig) signal = sig;
      continue; // ignore other flags (-q -v -w -e -I …)
    }
    names.push(a);
  }
  if (names.length === 0) {
    return { output: 'killall: usage: killall [OPTION]... [--] NAME...', exitCode: 1 };
  }

  const out: string[] = [];
  let signalled = 0;
  for (const name of names) {
    const pids = ctx.pm.pidof(name);
    if (pids.length === 0) {
      out.push(`${name}: no process found`);
      continue;
    }
    for (const pid of pids) {
      if (pid === 1) {
        out.push(`${name}(1): Operation not permitted`);
        continue;
      }
      ctx.pm.kill(pid, signal);
      signalled++;
    }
  }
  return { output: out.join('\n'), exitCode: signalled === 0 ? 1 : 0 };
}

// ─── systemctl ────────────────────────────────────────────────────────

export interface SysCtlResult {
  output: string;
  stderr?: string;
  interleaved?: string;
  exitCode: number;
}

interface UnitRow {
  unit: string;
  load: string;
  active: string;
  sub: string;
  description: string;
}

const UNLOADED_STATES: ReadonlySet<string> = new Set(['error', 'not-found', 'bad-setting', 'masked']);

function unitCells(row: UnitRow, closesType: boolean, plain: boolean, palette: SystemdPalette): TableCell[] {
  const shade = (sequence: string): string => (closesType ? underlined(sequence) : sequence);
  const calm = closesType ? underlined(palette.normal) : '';
  const unloaded = !plain && UNLOADED_STATES.has(row.load);
  const failed = !plain && !unloaded && row.active === 'failed';
  const active = failed ? shade(palette.highlightRed) : unloaded ? '' : calm;
  const circle = unloaded ? shade(palette.highlightYellow) : failed ? shade(palette.highlightRed) : calm;
  const cells = [
    coloredCell(row.unit, active),
    coloredCell(row.load, unloaded ? shade(palette.highlightRed) : failed ? '' : calm),
    coloredCell(row.active, active),
    coloredCell(row.sub, active),
    coloredCell(row.description, calm),
  ];
  return plain ? cells : [coloredCell(unloaded || failed ? '●' : ' ', circle), ...cells];
}

function coloredCell(value: string, color = ''): TableCell {
  return { kind: 'string', value, color, gapColor: color };
}

function tableLines(headers: readonly string[], rows: readonly (readonly TableCell[])[], legend: boolean, palette: SystemdPalette): string[] {
  return renderTable(headers.map((header) => ({ header, align: 'left' })), rows, legend, palette, undefined, UNSET_CELL).split('\n').slice(0, -1);
}

function unitTable(rows: readonly UnitRow[], legend: boolean, plain: boolean, palette: SystemdPalette): string[] {
  const headers = ['unit', 'load', 'active', 'sub', 'description'];
  const cells = rows.map((row, index) => unitCells(row, index + 1 < rows.length && unitSuffix(row.unit) !== unitSuffix(rows[index + 1].unit), plain, palette));
  return tableLines(plain ? headers : [' ', ...headers], cells, legend, palette);
}

function describeUnitFileChange(change: UnitFileChange): string {
  return change.type === 'symlink' ? `Created symlink ${change.path} → ${change.source}.` : `Removed ${change.path}.`;
}

const ENABLED_STATES: ReadonlySet<string> = new Set(['enabled', 'static', 'alias', 'indirect']);
const QUIET_FLAGS: ReadonlySet<string> = new Set(['-q', '--quiet']);

interface UnitQuery {
  readonly state: (unit: string) => string;
  readonly matches: (state: string) => boolean;
  readonly failureCode: number;
}

function queryEveryUnit(units: readonly string[], query: UnitQuery, quiet: boolean): SysCtlResult {
  const states = units.map((u) => query.state(u.replace(/\.service$/, '')));
  return {
    output: quiet ? '' : states.join('\n'),
    exitCode: states.some(query.matches) ? 0 : query.failureCode,
  };
}

const NO_INSTALLATION_CONFIG_NOTICE = [
  'The unit files have no installation config (WantedBy=, RequiredBy=, Also=,',
  'Alias= settings in the [Install] section, and DefaultInstance= for template',
  'units). This means they are not meant to be enabled using systemctl.',
  ' ',
  'Possible reasons for having this kind of units are:',
  "\u2022 A unit may be statically enabled by being symlinked from another unit's",
  '  .wants/ or .requires/ directory.',
  "\u2022 A unit's purpose may be to act as a helper for some other unit which has",
  '  a requirement dependency on it.',
  '\u2022 A unit may be started when needed via activation (socket, path, timer,',
  '  D-Bus, udev, scripted systemctl call, ...).',
  '\u2022 In case of template units, the unit is meant to be enabled with some',
  '  instance name specified.',
].join('\n');

function listedCount(records: number, noun: string, palette: SystemdPalette): string {
  return `${records > 0 ? palette.highlight : palette.highlightRed}${records} ${noun} listed.${palette.normal}`;
}

function listUnitsLegend(records: number, all: boolean, filtered: boolean, palette: SystemdPalette): string[] {
  const legend = records > 0 ? [
    '',
    'LOAD   = Reflects whether the unit definition was properly loaded.',
    'ACTIVE = The high-level unit activation state, i.e. generalization of SUB.',
    'SUB    = The low-level unit activation state, values depend on unit type.',
  ] : [];
  const hint = "To show all installed unit files use 'systemctl list-unit-files'.";
  const counted = listedCount(records, 'loaded units', palette);
  if (all) return [...legend, counted, hint];
  if (!filtered) return [...legend, `${counted} Pass --all to see loaded but inactive units, too.`, hint];
  return [...legend, `${records} loaded units listed.`];
}

const VALUED_LIST_OPTIONS: ReadonlySet<string> = new Set(['-t', '--type', '--state']);

function unitFileListRequest(args: readonly string[]): UnitFileListRequest {
  const states: string[] = [];
  const types: string[] = [];
  const patterns: string[] = [];
  let legend = true;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    const [option, inline] = arg.startsWith('--') && arg.includes('=') ? [arg.slice(0, arg.indexOf('=')), arg.slice(arg.indexOf('=') + 1)] : [arg, undefined];
    const value = (): string[] => (inline ?? (VALUED_LIST_OPTIONS.has(option) ? args[++i] ?? '' : '')).split(',').filter(Boolean);
    if (option === '--state') states.push(...value());
    else if (option === '-t' || option === '--type') types.push(...value());
    else if (option === '--no-legend') legend = false;
    else if (option === '--legend') legend = !/^(no|false|0|off)$/i.test(inline ?? 'yes');
    else if (!arg.startsWith('-')) patterns.push(arg);
  }
  return { states, types, patterns, legend };
}

export type UnitJournal = (unitId: string, notBefore: { realtimeUsec: number; journalMark?: number } | undefined, lines: number) => string;

const DEFAULT_JOURNAL_LINES = 10;

const OPTIONS_TAKING_A_WORD: ReadonlySet<string> = new Set([
  '-t', '--type', '-p', '--property', '-P', '--state', '--job-mode', '-s', '--signal', '--kill-who', '--root', '-H', '--host', '-M', '--machine',
  '--what', '--message', '--preset-mode', '--timestamp', '--check-inhibitors', '--legend',
]);

const JOURNAL_OPTIONS: Readonly<Record<string, string>> = { '-n': '--lines', '--lines': '--lines', '-o': '--output', '--output': '--output' };

export function settleSystemctlWords(args: readonly string[]): string[] {
  const words: string[] = [];
  const options: string[] = [];
  for (let at = 0; at < args.length; at++) {
    const word = args[at];
    const journal = JOURNAL_OPTIONS[word] ?? (/^-[no]./.test(word) ? JOURNAL_OPTIONS[word.slice(0, 2)] : undefined);
    if (journal !== undefined) options.push(`${journal}=${JOURNAL_OPTIONS[word] === undefined ? word.slice(2) : args[++at] ?? ''}`);
    else if (OPTIONS_TAKING_A_WORD.has(word) && at + 1 < args.length) options.push(word, args[++at]);
    else (word.startsWith('-') ? options : words).push(word);
  }
  return [...words.slice(0, 1), ...options, ...words.slice(1)];
}

function journalLines(args: readonly string[]): number | null {
  const asked = args.filter((word) => word.startsWith('--lines=')).at(-1)?.slice('--lines='.length);
  if (asked === undefined) return DEFAULT_JOURNAL_LINES;
  return /^\d+$/.test(asked) ? Number(asked) : null;
}

const UNIT_JOB_METHODS: Readonly<Record<string, (sm: LinuxServiceManager, unit: string) => OperationResult>> = {
  start: (sm, unit) => sm.start(unit),
  stop: (sm, unit) => sm.stop(unit),
  condstop: (sm, unit) => sm.stop(unit),
  restart: (sm, unit) => sm.restart(unit),
  reload: (sm, unit) => sm.reload(unit),
  'reload-or-restart': (sm, unit) => sm.reloadOrRestart(unit),
  'try-restart': (sm, unit) => sm.tryRestart(unit),
  condrestart: (sm, unit) => sm.tryRestart(unit),
  'try-reload-or-restart': (sm, unit) => sm.tryReloadOrRestart(unit),
  'reload-or-try-restart': (sm, unit) => sm.tryReloadOrRestart(unit),
  'force-reload': (sm, unit) => sm.tryReloadOrRestart(unit),
  condreload: (sm, unit) => sm.tryReloadOrRestart(unit),
};

const COLLECTING_VERBS: ReadonlySet<string> = new Set([...Object.keys(UNIT_JOB_METHODS), 'status', 'show', 'is-active', 'is-failed']);
const EXIT_NOTINSTALLED = 5;

const outdatedCatWarning = (unit: string, color: boolean): string => {
  const { on, off } = alarming(color);
  return [
    `# Warning: ${fullUnitName(unit)} changed on disk, the version systemd has loaded is outdated.`,
    "# This output shows the current version of the unit's original fragment and drop-in files.",
    '# If fragments or drop-ins were added or removed, they are not properly reflected in this output.',
    "# Run 'systemctl daemon-reload' to reload units.",
  ].map((line) => `${on}${line}`).join('\n') + off;
};

const changedOnDisk = (sm: LinuxServiceManager, name: string): boolean => {
  const unit = sm.status(name);
  return unit !== null && sm.inspector().changedOnDisk(unit);
};

function unitJobsOutcome(sm: LinuxServiceManager, jobs: ReadonlyArray<{ unit: string; verb: string; result: OperationResult }>, color: boolean): SysCtlResult {
  const refused = jobs.filter(({ result }) => !result.ok);
  const failures = refused.map(({ unit, verb, result }) => (result.verbatim && result.error
    ? result.error
    : `Failed to ${jobTypeOf(verb)} ${fullUnitName(unit)}: ${result.error ?? 'unknown error'}`));
  const warnings = jobs.filter(({ unit, result }) => (result.ok || result.verbatim === true) && changedOnDisk(sm, unit)).map(({ unit }) => unitFileChangedWarning(fullUnitName(unit), color));
  const exitCode = refused.length === 0 ? 0 : refused[refused.length - 1].result.noSuchUnit === true ? EXIT_NOTINSTALLED : 1;
  return { output: '', stderr: [...warnings, ...failures].join('\n'), exitCode };
}

const quoteForShell = (value: string): string => (/^[A-Za-z0-9_\-./:@%+=,]*$/.test(value) ? value : `$'${value.replace(/[\\']/g, '\\$&')}'`);

const TOO_FEW_ARGUMENTS: SysCtlResult = { output: 'Too few arguments.', exitCode: 1 };

function installerVerb(
  verb: 'revert' | 'link' | 'add-wants' | 'add-requires' | 'set-default', operands: readonly string[], args: readonly string[], sm: LinuxServiceManager,
): SysCtlResult {
  if (operands.length < (verb.startsWith('add-') ? 2 : 1)) return TOO_FEW_ARGUMENTS;
  const installer = new UnitFileInstaller(sm.vfs);
  const targetNamed = (word: string): string => (word.includes('.') ? word : `${word}.target`);
  const done = (outcome: InstallerOutcome): SysCtlResult => {
    if ('refusal' in outcome) return { output: outcome.refusal, exitCode: 1 };
    if (!args.includes('--no-reload')) sm.daemonReload();
    return { output: outcome.changes.map(describeUnitFileChange).join('\n'), exitCode: 0 };
  };
  const absent = (what: string, id: string): InstallerOutcome => ({ refusal: `Failed to ${what}: Unit file ${id} does not exist.` });
  switch (verb) {
    case 'revert': return done({ changes: installer.revert(operands.map(fullUnitName)) });
    case 'link': return done(installer.link(operands));
    case 'set-default': {
      const id = targetNamed(operands[0]);
      const path = sm.unitPath(id);
      return done(path === null ? absent('set default target', id) : { changes: installer.setDefault(path) });
    }
    default: {
      const units = operands.slice(1).map((operand) => ({ id: fullUnitName(operand), path: sm.unitPath(operand) }));
      const missing = units.find(({ path }) => path === null);
      if (missing !== undefined) return done(absent('add dependency', missing.id));
      return done({
        changes: installer.addDependency(targetNamed(operands[0]), verb === 'add-wants' ? 'wants' : 'requires', units.map(({ id, path }) => ({ id, path: path! }))),
      });
    }
  }
}

export async function runSystemctlJobs(args: readonly string[], sm: LinuxServiceManager, color = false): Promise<SysCtlResult> {
  const [sub, ...operands] = args.filter((word) => !word.startsWith('-'));
  const units = operands.map((operand) => operand.replace(/\.service$/, ''));
  const filed = sub === 'enable' || sub === 'disable' ? cmdSystemctl(args.filter((word) => word !== '--now'), sm, color) : { output: '', exitCode: 0 };
  if (filed.exitCode !== 0) return filed;
  units.forEach((each) => sm.collectIfUnreferenced(each));
  const verb = sub === 'enable' ? 'start' : sub === 'disable' ? 'stop' : sub as 'start' | 'stop' | 'restart' | 'reload';
  const jobs: { unit: string; verb: string; result: OperationResult }[] = [];
  for (const unit of units) jobs.push({ unit, verb, result: await sm.patiently(verb, unit) });
  return { ...unitJobsOutcome(sm, jobs, color), output: filed.output };
}

const PRESET_INSTALLATION = '--preset-installation';

export function cmdSystemctl(rawArgs: string[], sm: LinuxServiceManager, color = false, unitJournal?: UnitJournal): SysCtlResult {
  const palette = systemdPalette(color);
  const quiet = rawArgs.some((a) => QUIET_FLAGS.has(a));
  const args = settleSystemctlWords(rawArgs.filter((a) => !QUIET_FLAGS.has(a)));
  let sub = (args[0] || 'list-units').toLowerCase();
  if (sub === '--help' || sub === '-h') return { output: systemctlHelp(color), exitCode: 0 };
  // Bare option invocations (`systemctl --failed`, `--type=service`,
  // `-t service`) are listing requests in real systemd.
  if (sub.startsWith('-') && !['--version', '--help', '-h'].includes(sub)) sub = 'list-units';
  // Les options se glissent avant le nom d'unité : `enable --now cron`
  // faisait chercher une unité nommée « --now ». Le nom est le premier
  // mot qui n'est pas une option.
  const operands = args.slice(1).filter((a) => !a.startsWith('-'));
  const withNow = args.slice(1).some((a) => a === '--now');
  const unit = (operands[0] || '').replace(/\.service$/, '');
  const units = operands.map((operand) => operand.replace(/\.service$/, ''));

  if (!sub) sub = 'list-units';
  if (COLLECTING_VERBS.has(sub)) units.forEach((each) => sm.collectIfUnreferenced(each));

  switch (sub) {
    case 'status': {
      const inspector = sm.inspector();
      const lines = journalLines(args);
      if (lines === null) return { output: '', stderr: `Failed to parse lines '${args.filter((word) => word.startsWith('--lines=')).at(-1)!.slice('--lines='.length)}'`, exitCode: 1 };
      if (!unit) return { output: renderSystemStatus(inspector, color), exitCode: 0 };
      const shown: string[] = [];
      const complaints: string[] = [];
      let missing = false;
      let unowned = false;
      let inactive = false;
      for (const operand of units) {
        const each = /^\d+$/.test(operand) ? inspector.unitOfProcess(Number(operand)) : operand;
        if (each === null) {
          complaints.push(`Failed to get unit for PID ${operand}: PID ${operand} does not belong to any loaded unit.`);
          unowned = true;
          continue;
        }
        const u = sm.status(each);
        if (!u) {
          complaints.push(`Unit ${fullUnitName(each)} could not be found.`);
          missing = true;
          continue;
        }
        const exit = u.timestamps?.inactiveExitUsec;
        const notBefore = exit === undefined ? undefined : { realtimeUsec: exit, journalMark: u.timestamps?.inactiveExitJournalMark };
        const journal = lines === 0 ? '' : unitJournal?.(fullUnitName(u.name), notBefore, lines) ?? '';
        const status = renderUnitStatus(u, inspector, color);
        if (inspector.changedOnDisk(u)) complaints.push(unitFileChangedWarning(fullUnitName(u.name), color));
        shown.push(journal === '' ? status : `${status}\n${journal.replace(/\n$/, '')}`);
        if (u.state !== 'active') inactive = true;
      }
      return { output: shown.join('\n\n'), stderr: complaints.join('\n'), exitCode: missing ? 4 : unowned ? 1 : inactive ? 3 : 0 };
    }

    case 'start':
    case 'stop':
    case 'condstop':
    case 'restart':
    case 'reload':
    case 'reload-or-restart':
    case 'force-reload':
    case 'try-restart':
    case 'condrestart':
    case 'condreload':
    case 'reload-or-try-restart':
    case 'try-reload-or-restart': {
      if (!unit) return TOO_FEW_ARGUMENTS;
      const fn = UNIT_JOB_METHODS[sub];
      return unitJobsOutcome(sm, units.map((each) => ({ unit: each, verb: sub, result: fn(sm, each) })), color);
    }

    case 'kill': {
      let signal: Signal = 'SIGTERM';
      let target = '';
      const rest = args.slice(1);
      for (let index = 0; index < rest.length; index++) {
        const word = rest[index];
        const value = word === '-s' || word === '--signal' ? rest[++index] : word.startsWith('--signal=') ? word.slice('--signal='.length) : null;
        if (value === null) {
          if (!word.startsWith('-') && target === '') target = word.replace(/\.service$/, '');
          continue;
        }
        const parsed = parseSignalArg(value ?? '');
        if (parsed === null) return { output: `Failed to parse signal string ${value}.`, exitCode: 1 };
        signal = parsed;
      }
      if (target === '') return TOO_FEW_ARGUMENTS;
      const killed = sm.kill(target, signal);
      return killed.ok ? { output: '', exitCode: 0 } : { output: killed.error ?? '', exitCode: 1 };
    }

    case 'rescue':
    case 'emergency':
    case 'default': {
      const target = sub === 'default' ? sm.defaultTarget() : `${sub}.target`;
      return cmdSystemctl(['isolate', target], sm, color);
    }
    case 'isolate': {
      if (!unit) return TOO_FEW_ARGUMENTS;
      const result = sm.isolate(unit);
      if (!result.ok) {
        return {
          output: `Failed to isolate ${fullUnitName(unit)}: ${result.error ?? 'unknown error'}`,
          exitCode: 1,
        };
      }
      return { output: '', exitCode: 0 };
    }

    case 'enable':
    case 'disable': {
      if (!unit) return TOO_FEW_ARGUMENTS;
      const fn = sub === 'enable' ? sm.enable : sm.disable;
      const unknown = units.find((each) => sm.unitFileState(each) === null);
      if (unknown !== undefined) return { output: `Failed to ${sub} unit: Unit file ${fullUnitName(unknown)} does not exist.`, exitCode: 1 };
      const changes: string[] = [];
      let carriesInstallInfo = true;
      for (const each of units) {
        const result = fn.call(sm, each);
        if (!result.ok) {
          return { output: `Failed to ${sub} unit: ${result.error ?? 'unknown error'}`, exitCode: 1 };
        }
        changes.push(...(result.changes ?? []).map(describeUnitFileChange));
        if (result.carriesInstallInfo === false) carriesInstallInfo = false;
      }
      if (!args.includes('--no-reload')) sm.daemonReload();
      if (quiet) changes.length = 0;
      else if (sub === 'enable' && !carriesInstallInfo && !args.includes(PRESET_INSTALLATION)) changes.push(NO_INSTALLATION_CONFIG_NOTICE);
      // `--now` enchaîne l'action correspondante — c'est la forme la plus
      // courante pour poser un timer (`enable --now mon.timer`).
      if (withNow) {
        const verb = sub === 'enable' ? 'start' : 'stop';
        return { ...unitJobsOutcome(sm, units.map((each) => ({ unit: each, verb, result: sm[verb](each) })), color), output: changes.join('\n') };
      }
      return { output: changes.join('\n'), exitCode: 0 };
    }

    case 'check':
    case 'is-active':
      return queryEveryUnit(operands, {
        state: (u) => sm.status(u)?.state ?? 'inactive',
        matches: (state) => state === 'active',
        failureCode: 3,
      }, quiet);

    case 'is-enabled': {
      const states: string[] = [];
      for (const each of units) {
        const state = sm.unitFileState(each);
        if (state === null) return { output: states.join('\n'), exitCode: 1, stderr: `Failed to get unit file state for ${fullUnitName(each)}: No such file or directory` };
        states.push(state);
      }
      return { output: quiet ? '' : states.join('\n'), exitCode: states.some((state) => ENABLED_STATES.has(state)) ? 0 : 1 };
    }

    case 'list-unit-files':
      return listUnitFiles(
        sm.unitFilesOnDisk(),
        unitFileListRequest(args.slice(1)),
        palette,
      );

    case 'list-units': {
      const request = unitFileListRequest((args[0] ?? '').startsWith('-') ? args : args.slice(1));
      const states = args.includes('--failed') ? [...request.states, 'failed'] : request.states;
      const showAll = args.includes('--all') || args.includes('-a');
      const rows: UnitRow[] = sm.list()
        .filter((u) => request.types.length === 0 || request.types.includes(unitSuffix(u.name)))
        .filter((u) => request.patterns.length === 0 || request.patterns.some((pattern) => fnmatch(pattern, fullUnitName(u.name))))
        .map((u) => ({
          unit: fullUnitName(u.name),
          load: u.enabled === 'masked' ? 'masked' : 'loaded',
          active: u.state === 'active' ? 'active' : u.state === 'failed' ? 'failed' : 'inactive',
          sub: u.subState(),
          description: u.description,
        }))
        .sort((a, b) => compareUnitIds(a.unit, b.unit));
      const kept = states.length > 0
        ? rows.filter((r) => states.includes(r.load) || states.includes(r.active) || states.includes(r.sub))
        : rows.filter((r) => showAll || r.sub !== 'dead');
      const lines = unitTable(kept, request.legend, args.includes('--plain'), palette);
      if (request.legend) lines.push(...listUnitsLegend(kept.length, showAll || states.includes('inactive'), states.length > 0, palette));
      return { output: lines.join('\n'), exitCode: 0 };
    }

    case 'is-system-running': {
      const state = systemState(sm.inspector().managerFacts());
      return { output: quiet ? '' : state, exitCode: state === 'running' ? 0 : 1 };
    }

    case 'list-jobs':
      return { output: args.includes('--no-legend') ? '' : 'No jobs running.', exitCode: 0 };

    case 'show-environment':
      return { output: Object.entries(sm.environment.entries()).map(([name, value]) => `${name}=${quoteForShell(value)}`).join('\n'), exitCode: 0 };

    case 'set-environment':
    case 'unset-environment': {
      if (operands.length === 0) return TOO_FEW_ARGUMENTS;
      const accepted = sub === 'set-environment' ? sm.environment.set(operands) : sm.environment.unset(operands);
      if (accepted) return { output: '', exitCode: 0 };
      return { output: `Failed to set environment: Invalid environment ${sub === 'set-environment' ? 'assignments' : 'variable names or assignments'}`, exitCode: 1 };
    }

    case 'reenable': {
      if (!unit) return TOO_FEW_ARGUMENTS;
      const removed = cmdSystemctl(['disable', '--no-reload', ...operands], sm);
      if (removed.exitCode !== 0) return { ...removed, output: removed.output.replace('Failed to disable', 'Failed to reenable') };
      const added = cmdSystemctl(['enable', ...args.slice(1)], sm);
      return { ...added, output: [removed.output, added.output].filter((part) => part !== '').join('\n') };
    }

    case 'preset': {
      if (!unit) return TOO_FEW_ARGUMENTS;
      const enabled = cmdSystemctl(['enable', PRESET_INSTALLATION, ...rawArgs.slice(1)], sm);
      return { ...enabled, output: enabled.output.replace('Failed to enable', 'Failed to preset') };
    }

    case 'revert':
    case 'link':
    case 'add-wants':
    case 'add-requires':
    case 'set-default':
      return installerVerb(sub, operands, args, sm);

    case 'daemon-reexec':
      sm.reexecute();
      return { output: '', exitCode: 0 };

    case 'daemon-reload':
      sm.daemonReload();
      return { output: '', exitCode: 0 };

    case '--version':
    case 'version':
      return { output: systemdVersionText(sm.installedPackageVersion('systemd')), exitCode: 0 };

    case 'get-default':
      return { output: sm.defaultTarget(), exitCode: 0 };

    case 'is-failed': {
      return queryEveryUnit(operands, {
        state: (u) => sm.status(u)?.state ?? 'inactive',
        matches: (state) => state === 'failed',
        failureCode: 1,
      }, quiet);
    }

    case 'mask':
    case 'unmask': {
      if (!unit) return TOO_FEW_ARGUMENTS;
      const lines: string[] = [];
      for (const each of units) {
        const r = sub === 'mask' ? sm.mask(each) : sm.unmask(each);
        if (!r.ok) return { output: r.verbatim ? r.error ?? '' : `Failed to ${sub} unit: ${r.error}`, exitCode: 1 };
        lines.push(...(r.notice === undefined ? [] : [r.notice]), ...(quiet ? [] : (r.changes ?? []).map(describeUnitFileChange)));
      }
      if (!args.includes('--no-reload')) sm.daemonReload();
      const output = lines.join('\n');
      if (sub === 'unmask' || !withNow) return { output, exitCode: 0 };
      return { ...unitJobsOutcome(sm, units.map((each) => ({ unit: each, verb: 'stop' as const, result: sm.stop(each) })), color), output };
    }

    case 'reset-failed':
      sm.resetFailed(unit || undefined);
      return { output: '', exitCode: 0 };

    case 'show':
      return runSystemctlShow(args.slice(1), sm.inspector(), (name) => sm.canonicalName(name), sm.zone() ?? 'UTC');

    case 'set-property':
      return runSystemctlSetProperty(args.slice(1), sm, sm.inspector(), (name) => sm.canonicalName(name));

    case 'list-timers':
    case 'list-sockets': {
      const suffix = sub === 'list-timers' ? 'timer' : 'socket';
      const { states, patterns, legend } = unitFileListRequest(args.slice(1));
      const wanted = patterns.map((pattern) => (pattern.includes('.') ? pattern : `${pattern}.${suffix}`));
      const all = args.includes('--all') || args.includes('-a');
      const request: ActivationListRequest = {
        units: sm.list(), legend, all, color, showTypes: args.includes('--show-types'),
        selects: (u) => (wanted.length === 0 || wanted.some((pattern) => fnmatch(pattern, fullUnitName(u.name))))
          && (states.length > 0 ? [u.state, u.subState()].some((state) => states.includes(state)) : all || u.state !== 'inactive'),
      };
      return suffix === 'timer' ? listTimers(request, sm.inspector()) : listSockets(request, sm.inspector());
    }

    case 'list-dependencies': {
      const root = unit || sm.defaultTarget();
      if (!sm.status(root)) {
        return { output: `Failed to get dependencies: Unit ${fullUnitName(root)} not found.`, exitCode: 1 };
      }
      return { output: renderDependencyTree(root, sm.dependencyGraph(), { stateOf: (name) => sm.status(name)?.state ?? null, palette }), exitCode: 0 };
    }

    case 'cat': {
      if (operands.length === 0) return TOO_FEW_ARGUMENTS;
      const printed: string[] = [];
      let first = true;
      let missing = false;
      const warnings: string[] = [];
      for (const each of units) {
        const files = sm.unitFiles(each);
        if (files === null) { warnings.push(`No files found for ${fullUnitName(each)}.`); missing = true; continue; }
        if (files.masked) { printed.push(`# Unit ${fullUnitName(each)} is masked.`); continue; }
        if (!first) printed.push('');
        first = false;
        if (changedOnDisk(sm, each)) warnings.push(outdatedCatWarning(each, color));
        files.files.forEach((file, index) => printed.push(`${index > 0 ? '\n' : ''}${palette.highlightBlue}# ${file.path}${palette.normal}`, ...file.content.replace(/\n$/, '').split('\n')));
      }
      return { output: printed.join('\n'), stderr: warnings.join('\n'), exitCode: missing ? 1 : 0 };
    }

    default:
      return { output: `Unknown command verb ${sub}.`, exitCode: 1 };
  }
}


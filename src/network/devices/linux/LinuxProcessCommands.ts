/**
 * LinuxProcessCommands — ps, top, kill, pidof, pgrep, pkill, systemctl, service.
 *
 * These commands wrap LinuxProcessManager and LinuxServiceManager and format
 * their output to match real Ubuntu/Debian binaries closely enough that
 * scripts that parse the output keep working.
 */

import { formatBytes } from './journal/JournalText';
import type { LinuxProcess } from './process/LinuxProcess';
import { taskCount, unitProcessTree } from './service/UnitProcessTree';
import { unitFailedResult } from './service/UnitResult';
import { runPgrep, runPidof } from './PgrepCommand';
import { simulationDate } from '@/network/core/SystemClock';

import type { LinuxProcessManager, ProcessInfo, Signal } from './LinuxProcessManager';
import { kernelComm, SIGNAL_NUMBERS } from './LinuxProcessManager';
import { convertSignalSpecs, signalListing } from '@/bash/runtime/Signals';
import type { LinuxServiceManager, OperationResult, ServiceUnit, UnitFileChange } from './LinuxServiceManager';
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
import { LinuxService } from './service/LinuxService';
import { systemdPalette, underlined, type SystemdPalette } from './systemd/SystemdColors';
import { renderTable, type TableCell } from './systemd/SystemdTable';
import { fullUnitName, unitSuffix } from './systemd/DependencyGraph';
import { conditionText } from './systemd/UnitConditions';
import { isCleanExit, shownExitStatus } from './systemd/ExitStatus';
import { renderDependencyTree } from './systemd/DependencyTree';
import { formatTimestamp, formatTimestampRelative, systemdClock } from './systemd/SystemdTime';
import { statusTimestampUsec } from './systemd/UnitTimestamps';
import { systemdVersionText } from './systemd/SystemdVersion';
import { jobTypeOf } from './systemd/SystemctlAuthorization';
import { UnitFileInstaller, type InstallerOutcome } from './systemd/UnitFileInstaller';
import { listUnitFiles, vendorPresetOf, type UnitFileListRequest } from './systemd/UnitFileList';
import { fnmatch } from './fs/Glob';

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
  /** Runs a command line through the shell — backs `nice <cmd>`. */
  execute?: (cmd: string) => { output: string; exitCode: number };
  /**
   * Lance une commande dans un PROCESSUS ENFANT portant la priorite
   * donnee, puis le reape. C'est ce que fait `nice` : il s'abaisse
   * lui-meme, execve la commande, et disparait avec elle — le shell qui
   * l'a lance n'est jamais touche.
   */
  runAsChild?: (nice: number, cmd: string) => { output: string; exitCode: number; stderr?: string };
  execvpErrno?: (program: string) => 'ENOENT' | 'EACCES' | null;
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
  if (args.length === 0) {
    return {
      output: 'kill: usage: kill [-s sigspec | -n signum | -sigspec] pid | jobspec ... or kill -l [sigspec]',
      exitCode: 2,
    };
  }

  if (args[0] === '-l' || args[0] === '-L') {
    const specs = args.slice(1).filter((spec, index) => !(index === 0 && spec === '--'));
    if (specs.length === 0) return { output: signalListing().replace(/\n$/, ''), exitCode: 0 };
    const converted = convertSignalSpecs(specs);
    return { output: converted.output.replace(/\n$/, ''), ...(converted.diagnostics === '' ? {} : { stderr: converted.diagnostics }), exitCode: converted.exitCode };
  }

  let signal: Signal = 'SIGTERM';
  let probe = false;
  const pidArgs: string[] = [];

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '-0' || ((a === '-s' || a === '-n') && args[i + 1] === '0')) {
      probe = true;
      if (a !== '-0') i++;
    } else if (a === '-s' || a === '-n') {
      const sig = parseSignalArg(args[++i] || '');
      if (!sig) return { output: '', stderr: `kill: ${args[i]}: invalid signal specification\n`, exitCode: 1 };
      signal = sig;
    } else if (a.startsWith('-') && a.length > 1) {
      const sig = parseSignalArg(a);
      if (!sig) return { output: '', stderr: `kill: ${a.slice(1)}: invalid signal specification\n`, exitCode: 1 };
      signal = sig;
    } else {
      pidArgs.push(a);
    }
  }

  if (pidArgs.length === 0) {
    return { output: 'kill: usage: kill [-s sigspec | -n signum | -sigspec] pid | jobspec ... or kill -l [sigspec]', exitCode: 2 };
  }

  // Self-kill with a terminating signal: bash exits with 128+signum
  // (e.g. SIGINT → 130). Common pattern used by tests that simulate
  // Ctrl-C: `bash -c 'kill -INT \$\$'`.
  const sigNum = SIGNAL_NUMBERS[signal] ?? 0;
  // SIGABRT/SIGSEGV aren't part of the Signal union this simulator
  // supports (no core-dump signals) - `signal` can never equal them.
  const TERMINATING_SIGS = new Set<Signal>([
    'SIGTERM', 'SIGINT', 'SIGQUIT', 'SIGKILL', 'SIGHUP', 'SIGPIPE',
  ]);
  if (TERMINATING_SIGS.has(signal)) {
    for (const pidStr of pidArgs) {
      const n = Number.parseInt(pidStr, 10);
      if (!Number.isFinite(n) || n <= 0 || n >= 100000) continue;
      const tracked = ctx.pm.get(n);
      // Unknown PID? Fall through to the normal loop so the kernel-style
      // "No such process" diagnostic is emitted with the correct exit code.
      if (!tracked) continue;
      if (tracked.pid === 1) continue;
      if (tracked.pid !== (ctx.shellPid ?? -1)) continue;
      // Self-kill of the current shell with a terminating signal: bash
      // exits with 128 + signum (e.g. SIGINT → 130).
      return { output: '', exitCode: 128 + sigNum };
    }
  }

  const errors: string[] = [];
  let exitCode = 0;
  for (const pidArg of pidArgs) {
    if (pidArg.startsWith('%')) {
      const job = ctx.jobs?.resolve(pidArg);
      if (!job) {
        errors.push(`bash: kill: ${pidArg}: no such job`);
        exitCode = 1;
        continue;
      }
      if (probe) continue;
      ctx.pm.kill(job.pid, signal);
      continue;
    }
    const pid = parseInt(pidArg, 10);
    if (isNaN(pid)) {
      errors.push(`kill: ${pidArg}: arguments must be process or job IDs`);
      exitCode = 1;
      continue;
    }
    if (!ctx.pm.get(pid)) {
      errors.push(`kill: (${pid}) - No such process`);
      exitCode = 1;
      continue;
    }
    if (probe) continue;
    const ok = ctx.pm.kill(pid, signal);
    if (!ok) {
      errors.push(`kill: (${pid}) - Operation not permitted`);
      exitCode = 1;
    }
  }
  return { output: '', exitCode, ...(errors.length === 0 ? {} : { stderr: `${errors.join('\n')}\n` }) };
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
  exitCode: number;
  stderr?: string;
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
  return renderTable(headers.map((header) => ({ header, align: 'left' })), rows, legend, palette).split('\n').slice(0, -1);
}

function unitTable(rows: readonly UnitRow[], legend: boolean, plain: boolean, palette: SystemdPalette): string[] {
  const headers = ['unit', 'load', 'active', 'sub', 'description'];
  const cells = rows.map((row, index) => unitCells(row, index + 1 < rows.length && unitSuffix(row.unit) !== unitSuffix(rows[index + 1].unit), plain, palette));
  return tableLines(plain ? headers : [' ', ...headers], cells, legend, palette);
}

/**
 * La ligne `Active:` en DEUX morceaux, parce que la couleur ne les couvre
 * pas tous les deux.
 *
 * systemd imprime `printf("     Active: %s%s (%s)%s", on, state, sub, off)`
 * puis, EN DEHORS de la couleur, le `(Result: …)` et le ` since …`. La
 * distinction ne se voit pas sur une capture d'écran, elle se lit dans
 * `systemctl-show.c` : `état (sous-état)` est colorié, la date ne l'est
 * jamais. Rendre la ligne entière verte serait plus voyant et faux.
 */
function unitActiveHead(u: LinuxService): { head: string; result: string } {
  switch (u.state) {
    case 'active':
      return { head: `active (${u.subState()})`, result: '' };
    case 'activating':
      return { head: u.autoRestartPending ? 'activating (auto-restart)' : 'activating (start)', result: '' };
    case 'deactivating':
      return { head: 'deactivating (stop)', result: '' };
    case 'failed':
      return { head: 'failed', result: ` (Result: ${unitFailedResult(u)})` };
    default:
      return { head: 'inactive (dead)', result: '' };
  }
}

function unitActiveParts(u: LinuxService, clock: UnitStatusClock): { head: string; tail: string } {
  const { head, result } = unitActiveHead(u);
  const timestamp = statusTimestampUsec(u.timestamps ?? {}, u.state);
  if (timestamp === undefined) return { head, tail: result };
  const since = formatTimestamp(timestamp, 'pretty', systemdClock(clock.zone ?? 'UTC'));
  const relative = formatTimestampRelative(clock.nowUsec, timestamp, false);
  if (since === null) return { head, tail: result };
  return { head, tail: `${result} since ${since}${relative === null ? '' : `; ${relative}`}` };
}

function unitLoadedLine(u: ServiceUnit): string {
  if (u.enabled === 'masked') return `     Loaded: masked (Reason: Unit ${fullUnitName(u.name)} is masked.)`;
  const vendorPreset = vendorPresetOf(u.enabled);
  const preset = vendorPreset === null ? '' : `; vendor preset: ${vendorPreset}`;
  return `     Loaded: loaded (${u.loadedFrom}; ${u.enabled}${preset})`;
}

function unitDropInLines(u: LinuxService): string[] {
  const directories = [...new Set(u.dropIns.map((path) => path.slice(0, path.lastIndexOf('/'))))];
  return directories.flatMap((directory, index) => [
    `${index === 0 ? '    Drop-In: ' : ' '.repeat(13)}${directory}`,
    `             └─${u.dropIns.filter((path) => path.startsWith(`${directory}/`)).map((path) => path.slice(directory.length + 1)).join(', ')}`,
  ]);
}

function unitDocumentationLines(u: ServiceUnit): string[] {
  return (u.documentation ?? []).map((doc, index) => `   ${(index === 0 ? 'Docs:' : '').padStart(9)} ${doc}`);
}


function renderSystemStatus(sm: LinuxServiceManager, palette: SystemdPalette): string {
  const state = sm.systemState();
  const on = state === 'degraded' ? palette.highlightRed : state === 'running' ? palette.highlightGreen : palette.highlightYellow;
  const booted = sm.bootedUsec();
  const since = formatTimestamp(booted, 'pretty', systemdClock(sm.zone() ?? 'UTC')) ?? '';
  const relative = formatTimestampRelative(sm.nowUsec(), booted, false) ?? '';
  return [
    `${on}●${palette.normal} ${sm.hostname()}`,
    `    State: ${on}${state}${palette.normal}`,
    '     Jobs: 0 queued',
    `   Failed: ${sm.list().filter((unit) => unit.state === 'failed').length} units`,
    `    Since: ${since}; ${relative}`,
    '   CGroup: /',
  ].join('\n');
}

function describeUnitFileChange(change: UnitFileChange): string {
  return change.type === 'symlink' ? `Created symlink ${change.path} → ${change.source}.` : `Removed ${change.path}.`;
}

function exitCause(exit: NonNullable<ServiceUnit['lastExit']>): string {
  return exit.signal !== undefined
    ? `code=killed, signal=${exit.signal.replace(/^SIG/, '')}`
    : `code=exited, status=${shownExitStatus(exit.code ?? 0)}`;
}

function shownExitCause(exit: NonNullable<ServiceUnit['lastExit']>, palette: SystemdPalette): string {
  return isCleanExit(exit) ? `(${exitCause(exit)})` : `${palette.highlightRed}(${exitCause(exit)})${palette.normal}`;
}

function unitExitedProcessLines(u: LinuxService, palette: SystemdPalette): string[] {
  const controls = u.exited.map(({ directive, argv, pid, exitCode }) => `    Process: ${pid} ${directive}=${argv.join(' ')} ${shownExitCause({ code: exitCode }, palette)}`);
  return [...controls, ...mainExitLines(u, palette)];
}

function mainExitLines(u: LinuxService, palette: SystemdPalette): string[] {
  const exit = u.lastExit;
  if (!exit || u.mainPid !== undefined) return [];
  if (u.exited.some((command) => command.directive === 'ExecStart') && exit.pid !== undefined) return [`   Main PID: ${exit.pid} (${exitCause(exit)})`];
  const process = `    Process: ${exit.pid === undefined ? '' : `${exit.pid} `}ExecStart=${u.execStart} ${shownExitCause(exit, palette)}`;
  return exit.pid === undefined ? [process] : [process, `   Main PID: ${exit.pid} (${exitCause(exit)})`];
}


const NOT_AVAILABLE = 'n/a';

function timerTimestamp(at: Date | null, zone: string | undefined): string {
  return at === null ? NOT_AVAILABLE : formatTimestamp(at.getTime() * 1000, 'pretty', systemdClock(zone ?? 'UTC')) ?? NOT_AVAILABLE;
}

function timerRelativeTimestamp(at: Date | null, nowUsec: number): string {
  return at === null ? NOT_AVAILABLE : formatTimestampRelative(nowUsec, at.getTime() * 1000, false) ?? NOT_AVAILABLE;
}

function linkedUnitLines(label: string, names: readonly { name: string; bullet: string }[]): string[] {
  return names.map(({ name, bullet }, index) => `${(index === 0 ? label : '').padStart(12)} ${bullet} ${name}`);
}

function triggerLines(u: LinuxService, sm: LinuxServiceManager, palette: SystemdPalette): string[] {
  const bullet = (unit: LinuxService | undefined, glyph: string): string => {
    if (unit === undefined) return glyph;
    const { on, off } = unitStateColor(unit, palette);
    return `${on}${glyph}${off}`;
  };
  const triggeredBy = linkedUnitLines('TriggeredBy:', sm.unitsTriggering(u.name).map((unit) => ({ name: fullUnitName(unit.name), bullet: bullet(unit, stateGlyph(unit)) })));
  const suffix = unitSuffix(u.name);
  if (suffix !== 'timer' && suffix !== 'socket') return triggeredBy;
  const activated = sm.activatedUnit(u);
  const triggers = linkedUnitLines('Triggers:', [{ name: fullUnitName(activated), bullet: bullet(sm.status(activated) ?? undefined, '●') }]);
  if (suffix === 'socket') return [...triggeredBy, ...triggers];
  const next = sm.timerEntries().find((entry) => entry.unit === u.name)?.next ?? null;
  const elapse = next === null ? NOT_AVAILABLE : `${timerTimestamp(next, sm.zone())}; ${timerRelativeTimestamp(next, sm.nowUsec())}`;
  return [...triggeredBy, `    Trigger: ${elapse}`, ...triggers];
}

/**
 * The name of the unit's MAIN PROCESS, which is what systemd prints in
 * `Main PID: 1234 (sshd)` — the executable's basename, not the unit's.
 *
 * It used to print the unit name, so `systemctl status ssh` claimed
 * `(ssh)` while `ps` on the same machine showed `/usr/sbin/sshd -D`: two
 * layers naming one process differently. Deriving it from the very
 * `ExecStart=` the process was spawned from is what keeps them agreeing.
 */
function mainProcessName(u: ServiceUnit): string {
  const exe = (u.execStart ?? '').trim().split(/\s+/)[0];
  const base = exe.split('/').filter(Boolean).pop();
  return base && base.length > 0 ? base : u.name;
}

/**
 * Ce que systemd appelle `active_on`/`active_off` : la couleur de l'état,
 * qui habille à la fois la pastille et le mot d'état. Rien d'autre que
 * `failed` et `active` n'est colorié — `activating` et `inactive` sortent
 * nus, ce qui est un fait de systemd et non un oubli ici.
 */
function unitStateColor(u: ServiceUnit, palette: SystemdPalette): { on: string; off: string } {
  if (u.state === 'failed') return { on: palette.highlightRed, off: palette.normal };
  if (u.state === 'active') return { on: palette.highlightGreen, off: palette.normal };
  return { on: '', off: '' };
}

/**
 * Render the multi-line `systemctl status NAME` block for one unit.
 *
 * `color` suit la règle de systemd lui-même : il ne colorie que si sa
 * sortie standard est un terminal, donc `systemctl status ssh | grep`
 * reçoit du texte nu — sans quoi les séquences entreraient dans le tube.
 */
interface UnitStatusClock {
  readonly zone: string | undefined;
  readonly nowUsec: number;
}

function startRefusal(label: string, words: string, at: number, clock: UnitStatusClock): string {
  const since = formatTimestamp(at, 'pretty', systemdClock(clock.zone ?? 'UTC')) ?? NOT_AVAILABLE;
  const relative = formatTimestampRelative(clock.nowUsec, at, false);
  return `${label.padStart(11)}: start ${words} at ${since}${relative === null ? '' : `; ${relative}`}`;
}

function unmetLines(u: LinuxService, clock: UnitStatusClock, palette: SystemdPalette): string[] {
  const lines: string[] = [];
  const { failedCondition, failedAssert } = u;
  if (failedCondition !== null) {
    lines.push(startRefusal('Condition', `${palette.highlightYellow}condition failed${palette.normal}`, failedCondition.atUsec, clock));
    failedCondition.unmet.forEach((condition, index) => {
      lines.push(`             ${index < failedCondition.unmet.length - 1 ? '├─' : '└─'} ${conditionText('Condition', condition)} was not met`);
    });
  }
  if (failedAssert !== null) {
    lines.push(startRefusal('Assert', `${palette.highlightRed}assertion failed${palette.normal}`, failedAssert.atUsec, clock));
    const [first] = failedAssert.unmet;
    lines.push(`             ${first.trigger ? 'none of the trigger assertions were met' : `${conditionText('Assert', first)} was not met`}`);
  }
  return lines;
}

function stateGlyph(u: ServiceUnit): string {
  if (u.state === 'inactive') return '○';
  return u.state === 'failed' ? '×' : '●';
}

function renderUnitStatus(u: LinuxService, sm: LinuxServiceManager, palette: SystemdPalette): string {
  const clock: UnitStatusClock = { zone: sm.zone(), nowUsec: sm.nowUsec() };
  const processes = sm.processesOf(u.name);
  const tasksMax = sm.tasksMaxOf(u);
  const { on, off } = unitStateColor(u, palette);
  const active = unitActiveParts(u, clock);
  const lines = [
    `${on}${stateGlyph(u)}${off} ${fullUnitName(u.name)}${u.enabled === 'masked' || u.description === fullUnitName(u.name) ? '' : ` - ${u.description}`}`,
    unitLoadedLine(u),
    ...unitDropInLines(u),
    `     Active: ${on}${active.head}${off}${active.tail}`,
    ...triggerLines(u, sm, palette),
    ...unmetLines(u, clock, palette),
    ...unitDocumentationLines(u),
  ];
  lines.push(...unitExitedProcessLines(u, palette));
  if (u.state === 'active' && u.mainPid !== undefined) {
    lines.push(`   Main PID: ${u.mainPid} (${kernelComm(processes.find((process) => process.pid === u.mainPid)?.comm ?? mainProcessName(u))})`);
    lines.push(`      Tasks: ${taskCount(processes)}${tasksMax === 'infinity' ? '' : ` (limit: ${tasksMax})`}`);
    lines.push(`     Memory: ${formatBytes(processes.reduce((total, process) => total + process.rss * 1024, 0))}`);
    lines.push(`        CPU: ${10 + (u.mainPid % 500)}ms`);
    lines.push(`     CGroup: /system.slice/${u.name}.service`);
    lines.push(...unitProcessTree(processes).map((line) => `             ${line}`));
  }
  return lines.join('\n');
}

/**
 * Validate a `systemctl set-property` assignment. Returns an error
 * string for an unknown key or malformed value, else null.
 */
function validateUnitProperty(key: string, val: string): string | null {
  const validators: Record<string, RegExp> = {
    CPUQuota: /^\d+%$/,
    CPUWeight: /^\d+$/,
    MemoryMax: /^(\d+[KMG]?|infinity)$/,
    MemoryHigh: /^(\d+[KMG]?|infinity)$/,
    MemoryLimit: /^(\d+[KMG]?|infinity)$/,
    TasksMax: /^(\d+|infinity)$/,
    IOWeight: /^\d+$/,
  };
  const rule = validators[key];
  if (!rule) {
    return `Cannot set property ${key}, or unknown property.`;
  }
  if (!rule.test(val)) {
    return `Failed to parse ${key}= setting "${val}".`;
  }
  return null;
}

/**
 * Package-name → daemon-unit-name aliases for units whose systemd file is
 * shipped under a different name than the apt package (matching real
 * Debian/Ubuntu: `apt install bind9` ships `named.service`, and
 * `bind9.service` is a compatibility alias for it).
 */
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

export type UnitJournal = (unitId: string, notBefore: { realtimeUsec: number; journalMark?: number } | undefined) => string;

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

const EXIT_NOTINSTALLED = 5;

const unitFileChangedWarning = (unit: string): string =>
  `Warning: The unit file, source configuration file or drop-ins of ${fullUnitName(unit)} changed on disk. Run 'systemctl daemon-reload' to reload units.`;

const outdatedCatWarning = (unit: string): string => [
  `# Warning: ${fullUnitName(unit)} changed on disk, the version systemd has loaded is outdated.`,
  "# This output shows the current version of the unit's original fragment and drop-in files.",
  '# If fragments or drop-ins were added or removed, they are not properly reflected in this output.',
  "# Run 'systemctl daemon-reload' to reload units.",
].join('\n');

const withWarnings = (result: SysCtlResult, warnings: readonly string[]): SysCtlResult =>
  (warnings.length === 0 ? result : { ...result, stderr: warnings.join('\n') });

function unitJobsOutcome(sm: LinuxServiceManager, jobs: ReadonlyArray<{ unit: string; verb: string; result: OperationResult }>): SysCtlResult {
  const failures = jobs.filter(({ result }) => !result.ok).map(({ unit, verb, result }) => (result.verbatim && result.error
    ? result.error
    : `Failed to ${jobTypeOf(verb)} ${fullUnitName(unit)}: ${result.error ?? 'unknown error'}`));
  const warnings = jobs.filter(({ unit, result }) => (result.ok || result.verbatim === true) && sm.needsDaemonReload(unit)).map(({ unit }) => unitFileChangedWarning(unit));
  if (failures.length === 0) return withWarnings({ output: '', exitCode: 0 }, warnings);
  const lastFailure = jobs.filter(({ result }) => !result.ok).pop()!.result;
  return { output: [...warnings, ...failures].join('\n'), exitCode: lastFailure.noSuchUnit === true ? EXIT_NOTINSTALLED : 1 };
}

const quoteForShell = (value: string): string => (/^[A-Za-z0-9_\-./:@%+=,]*$/.test(value) ? value : `$'${value.replace(/[\\']/g, '\\$&')}'`);

const EXIT_SKIPPED: SysCtlResult = { output: 'Too few arguments.', exitCode: 1 };

function installerVerb(
  verb: 'revert' | 'link' | 'add-wants' | 'add-requires' | 'set-default', operands: readonly string[], args: readonly string[], sm: LinuxServiceManager,
): SysCtlResult {
  if (operands.length < (verb.startsWith('add-') ? 2 : 1)) return EXIT_SKIPPED;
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

export async function runSystemctlJobs(args: readonly string[], sm: LinuxServiceManager): Promise<SysCtlResult> {
  sm.unloadStaleUnits();
  const [sub, ...operands] = args.filter((word) => !word.startsWith('-'));
  const units = operands.map((operand) => operand.replace(/\.service$/, ''));
  const filed = sub === 'enable' || sub === 'disable' ? cmdSystemctl(args.filter((word) => word !== '--now'), sm) : { output: '', exitCode: 0 };
  if (filed.exitCode !== 0) return filed;
  const verb = sub === 'enable' ? 'start' : sub === 'disable' ? 'stop' : sub as 'start' | 'stop' | 'restart' | 'reload';
  const jobs: { unit: string; verb: string; result: OperationResult }[] = [];
  for (const unit of units) jobs.push({ unit, verb, result: await sm.patiently(verb, unit) });
  const outcome = unitJobsOutcome(sm, jobs);
  return { output: [filed.output, outcome.output].filter((part) => part !== '').join('\n'), exitCode: outcome.exitCode, ...(outcome.stderr === undefined ? {} : { stderr: outcome.stderr }) };
}

export function cmdSystemctl(rawArgs: string[], sm: LinuxServiceManager, color = false, unitJournal?: UnitJournal): SysCtlResult {
  const palette = systemdPalette(color);
  sm.unloadStaleUnits();
  const quiet = rawArgs.some((a) => QUIET_FLAGS.has(a));
  const args = rawArgs.filter((a) => !QUIET_FLAGS.has(a));
  let sub = (args[0] || 'list-units').toLowerCase();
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

  if (sub === '--help' || sub === '-h') {
    return {
      output:
        'systemctl [OPTIONS...] COMMAND ...\n\n' +
        'Query or send control commands to the system manager.\n\n' +
        'Common commands: start stop restart reload status enable disable\n' +
        '                 is-active is-enabled list-units list-unit-files\n' +
        '                 daemon-reload',
      exitCode: 0,
    };
  }

  switch (sub) {
    case 'status': {
      if (!unit) {
        return { output: renderSystemStatus(sm, palette), exitCode: 0 };
      }
      const shown: string[] = [];
      const missing: string[] = [];
      const warnings: string[] = [];
      let inactive = false;
      for (const each of units) {
        const u = sm.status(each);
        if (!u) { missing.push(`Unit ${fullUnitName(each)} could not be found.`); continue; }
        const exit = u.timestamps?.inactiveExitUsec;
        const notBefore = exit === undefined ? undefined : { realtimeUsec: exit, journalMark: u.timestamps?.inactiveExitJournalMark };
        const journal = unitJournal?.(fullUnitName(u.name), notBefore) ?? '';
        const status = renderUnitStatus(u, sm, palette);
        shown.push(journal === '' ? status : `${status}\n${journal.replace(/\n$/, '')}`);
        if (u.state !== 'active') inactive = true;
        if (sm.needsDaemonReload(u.name)) warnings.push(unitFileChangedWarning(u.name));
      }
      return withWarnings({ output: shown.join('\n\n'), exitCode: missing.length > 0 ? 4 : inactive ? 3 : 0 }, [...missing, ...warnings]);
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
      if (!unit) return { output: 'Too few arguments.', exitCode: 1 };
      const fn = UNIT_JOB_METHODS[sub];
      return unitJobsOutcome(sm, units.map((each) => ({ unit: each, verb: sub, result: fn(sm, each) })));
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
      if (target === '') return { output: 'Too few arguments.', exitCode: 1 };
      const killed = sm.kill(target, signal);
      return killed.ok ? { output: '', exitCode: 0 } : { output: killed.error ?? '', exitCode: 1 };
    }

    case 'isolate': {
      if (!unit) return { output: 'Too few arguments.', exitCode: 1 };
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
      if (!unit) return { output: 'Too few arguments.', exitCode: 1 };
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
      if (sub === 'enable' && !carriesInstallInfo && !quiet) changes.push(NO_INSTALLATION_CONFIG_NOTICE);
      // `--now` enchaîne l'action correspondante — c'est la forme la plus
      // courante pour poser un timer (`enable --now mon.timer`).
      if (withNow) {
        const verb = sub === 'enable' ? 'start' : 'stop';
        const jobs = unitJobsOutcome(sm, units.map((each) => ({ unit: each, verb, result: sm[verb](each) })));
        if (jobs.exitCode !== 0) return { output: [...changes, jobs.output].join('\n'), exitCode: jobs.exitCode };
        if (jobs.stderr !== undefined) return { output: changes.join('\n'), exitCode: 0, stderr: jobs.stderr };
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
        }));
      const kept = states.length > 0
        ? rows.filter((r) => states.includes(r.load) || states.includes(r.active) || states.includes(r.sub))
        : rows.filter((r) => showAll || r.sub !== 'dead');
      const lines = unitTable(kept, request.legend, args.includes('--plain'), palette);
      if (request.legend) lines.push(...listUnitsLegend(kept.length, showAll || states.includes('inactive'), states.length > 0, palette));
      return { output: lines.join('\n'), exitCode: 0 };
    }

    case 'is-system-running': {
      const state = sm.systemState();
      return { output: quiet ? '' : state, exitCode: state === 'running' ? 0 : 1 };
    }

    case 'list-jobs':
      return { output: args.includes('--no-legend') ? '' : 'No jobs running.', exitCode: 0 };

    case 'show-environment':
      return { output: Object.entries(sm.environment.entries()).map(([name, value]) => `${name}=${quoteForShell(value)}`).join('\n'), exitCode: 0 };

    case 'set-environment':
    case 'unset-environment': {
      if (operands.length === 0) return { output: 'Too few arguments.', exitCode: 1 };
      const accepted = sub === 'set-environment' ? sm.environment.set(operands) : sm.environment.unset(operands);
      if (accepted) return { output: '', exitCode: 0 };
      return { output: `Failed to set environment: Invalid environment ${sub === 'set-environment' ? 'assignments' : 'variable names or assignments'}`, exitCode: 1 };
    }

    case 'reenable': {
      if (!unit) return { output: 'Too few arguments.', exitCode: 1 };
      const removed = cmdSystemctl(['disable', '--no-reload', ...operands], sm);
      if (removed.exitCode !== 0) return { ...removed, output: removed.output.replace('Failed to disable', 'Failed to reenable') };
      const added = cmdSystemctl(['enable', ...args.slice(1)], sm);
      return { ...added, output: [removed.output, added.output].filter((part) => part !== '').join('\n') };
    }

    case 'preset': {
      if (!unit) return { output: 'Too few arguments.', exitCode: 1 };
      const enabled = cmdSystemctl(['enable', '--quiet', ...args.slice(1)], sm);
      return { ...enabled, output: enabled.output.replace('Failed to enable', 'Failed to preset') };
    }

    case 'revert':
    case 'link':
    case 'add-wants':
    case 'add-requires':
    case 'set-default':
      return installerVerb(sub, operands, args, sm);

    case 'daemon-reload':
    case 'daemon-reexec':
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
      if (!unit) return { output: 'Too few arguments.', exitCode: 1 };
      const r = sub === 'mask' ? sm.mask(unit) : sm.unmask(unit);
      if (!r.ok) return { output: r.verbatim ? r.error ?? '' : `Failed to ${sub} unit: ${r.error}`, exitCode: 1 };
      if (!args.includes('--no-reload')) sm.daemonReload();
      return { output: [...(r.notice === undefined ? [] : [r.notice]), ...(r.changes ?? []).map(describeUnitFileChange)].join('\n'), exitCode: 0 };
    }

    case 'reset-failed':
      sm.resetFailed(unit || undefined);
      return { output: '', exitCode: 0 };

    case 'show': {
      const props: string[] = [];
      let target = '';
      let valueOnly = false;
      for (let i = 1; i < args.length; i++) {
        const a = args[i];
        if (a === '-p' || a === '--property' || a === '-P') {
          valueOnly ||= a === '-P';
          props.push(...(args[++i] ?? '').split(',').filter(Boolean));
        } else if (a === '--value') {
          valueOnly = true;
        } else if (a.startsWith('--property=')) {
          props.push(...a.slice('--property='.length).split(',').filter(Boolean));
        } else if (a === '-a' || a === '--all') {
          /* show all: ignored, we print the default set */
        } else if (!a.startsWith('-')) {
          target = a.replace(/\.service$/, '');
        }
      }
      if (!target) {
        return {
          output: [
            `Version=249`,
            `Architecture=x86-64`,
            `NNames=1`,
            `DefaultTimeoutStartUSec=1min 30s`,
          ].join('\n'),
          exitCode: 0,
        };
      }
      const u = sm.status(target);
      if (!u) {
        // systemd prints empty values for unknown units, exit 0.
        return { output: props.map(p => (valueOnly ? '' : `${p}=`)).join('\n'), exitCode: 0 };
      }
      const keys = props.length > 0 ? props : LinuxService.DEFAULT_SHOW_KEYS;
      const valueOf = (key: string): string => (key === 'NeedDaemonReload' ? (sm.needsDaemonReload(u.name) ? 'yes' : 'no') : key === 'TasksMax' ? sm.tasksMaxOf(u) : u.effectiveProp(key));
      return {
        output: keys.map(k => (valueOnly ? valueOf(k) : `${k}=${valueOf(k)}`)).join('\n'),
        exitCode: 0,
      };
    }

    case 'set-property': {
      if (!unit) return { output: 'Too few arguments.', exitCode: 1 };
      const u = sm.status(unit);
      if (!u) return { output: `Unit ${unit}.service not loaded.`, exitCode: 1 };
      const pairs = args.slice(2).filter(a => a.includes('='));
      if (pairs.length === 0) return { output: 'Too few arguments.', exitCode: 1 };
      for (const pair of pairs) {
        const eq = pair.indexOf('=');
        const key = pair.slice(0, eq);
        const val = pair.slice(eq + 1);
        const err = validateUnitProperty(key, val);
        if (err) return { output: err, exitCode: 1 };
        u.setProperty(key, val);
      }
      return { output: '', exitCode: 0 };
    }

    case 'list-timers': {
      const now = sm.nowUsec();
      // `list-timers mon.timer` ne montre que celui-là — l'argument était
      // accepté puis ignoré, et la commande répondait toute la table.
      const wanted = operands.map((o) => (o.includes('.') ? o : `${o}.timer`));
      const timers = sm.timerEntries()
        .filter((t) => wanted.length === 0 || wanted.includes(t.unit));
      const rows = timers.map((t) => [
        timerTimestamp(t.next, sm.zone()), timerRelativeTimestamp(t.next, now), timerTimestamp(t.last, sm.zone()), timerRelativeTimestamp(t.last, now), t.unit, fullUnitName(t.activates),
      ].map((text) => coloredCell(text)));
      const lines = tableLines(['next', 'left', 'last', 'passed', 'unit', 'activates'], rows, true, palette);
      return { output: [...lines, '', listedCount(timers.length, 'timers', palette)].join('\n'), exitCode: 0 };
    }

    case 'list-sockets': {
      const sockets = sm.socketEntries();
      const rows = sockets.map((s) => [s.listen, s.unit, fullUnitName(s.service)].map((text) => coloredCell(text)));
      const lines = tableLines(['listen', 'unit', 'activates'], rows, true, palette);
      return { output: [...lines, '', listedCount(sockets.length, 'sockets', palette)].join('\n'), exitCode: 0 };
    }

    case 'list-dependencies': {
      const root = unit || sm.defaultTarget();
      if (!sm.status(root)) {
        return { output: `Failed to get dependencies: Unit ${fullUnitName(root)} not found.`, exitCode: 1 };
      }
      return { output: renderDependencyTree(root, sm.dependencyGraph(), { stateOf: (name) => sm.status(name)?.state ?? null, palette }), exitCode: 0 };
    }

    case 'cat': {
      if (operands.length === 0) return { output: 'Too few arguments.', exitCode: 1 };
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
        if (sm.needsDaemonReload(each)) warnings.push(outdatedCatWarning(each));
        files.files.forEach((file, index) => printed.push(`${index > 0 ? '\n' : ''}${palette.highlightBlue}# ${file.path}${palette.normal}`, ...file.content.replace(/\n$/, '').split('\n')));
      }
      return withWarnings({ output: printed.join('\n'), exitCode: missing ? 1 : 0 }, warnings);
    }

    default:
      return { output: `Unknown command verb ${sub}.`, exitCode: 1 };
  }
}

// ─── service (SysV-style wrapper) ─────────────────────────────────────

export function serviceStatusAll(sm: LinuxServiceManager): SysCtlResult {
  return { output: sm.list().map((u) => ` [ ${u.state === 'active' ? '+' : '-'} ]  ${u.name}`).join('\n'), exitCode: 0 };
}

/**
 * JobCommands — jobs / bg / fg / wait / disown / nohup / pstree builtins.
 *
 * All commands operate against a {@link LinuxJobTable} and the owning
 * {@link LinuxProcessManager}. Output formatting matches GNU bash /
 * util-linux closely enough for the dump-driven tests to parse it.
 */

import { signalDescription } from '@/bash/runtime/Signals';
import type { LinuxProcessManager, ProcessInfo } from '../LinuxProcessManager';
import type { LinuxJobTable, JobEntry } from './LinuxJobTable';
import { legalNumber } from '@/bash/runtime/ExitStatus';
import { builtinCall } from '@/bash/runtime/BuiltinOptions';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';

export interface JobCmdContext {
  pm: LinuxProcessManager;
  jobs: LinuxJobTable;
  followStates(): void;
}

export interface JobResult { output: string; stderr?: string; exitCode: number; }

const NO_SUCH_JOB = (cmd: string, spec: string): JobResult => ({
  output: '', stderr: `bash: ${cmd}: ${spec}: no such job\n`,
  exitCode: 1,
});

/** Format the current/previous marker for a job. */
function marker(table: LinuxJobTable, j: JobEntry): string {
  if (table.isCurrent(j.id)) return '+';
  if (table.isPrevious(j.id)) return '-';
  return ' ';
}

const LONGEST_SIGNAL_DESC = 24;

const STOP_REASONS: Readonly<Record<string, string>> = {
  SIGSTOP: 'Stopped (signal)', SIGTTIN: 'Stopped (tty input)', SIGTTOU: 'Stopped (tty output)',
};

function printableStatus(j: JobEntry, long: boolean): string {
  if (j.state === 'Continued') return 'Running';
  if (j.state === 'Killed') return signalDescription(j.signal ?? 'SIGKILL');
  if (long && j.state === 'Stopped') return STOP_REASONS[j.signal ?? ''] ?? 'Stopped';
  return j.state === 'Exit' ? `Exit ${j.exitCode ?? 1}` : j.state;
}

export function formatJob(table: LinuxJobTable, j: JobEntry, long: boolean): string {
  const state = padToWidth(printableStatus(j, long), LONGEST_SIGNAL_DESC);
  const head = long ? `${marker(table, j)} ${padToWidth(String(j.pid), 5, 'right')} ` : `${marker(table, j)}  `;
  const command = j.isRunning() ? j.command : j.command.replace(/\s*&\s*$/, '');
  j.notified = true;
  return `[${j.id}]${head}${state}${command}`;
}

// ─── jobs ─────────────────────────────────────────────────────────────

export function cmdJobs(args: string[], ctx: JobCmdContext): JobResult {
  let long = false;
  let pidsOnly = false;
  let onlyChanged = false;
  let wanted: ((job: JobEntry) => boolean) | null = null;
  const parsed = builtinCall('jobs', args);
  for (const { letter } of parsed.options) {
    if (letter === 'l') long = true;
    else if (letter === 'p') pidsOnly = true;
    else if (letter === 'n') onlyChanged = true;
    else if (letter === 'r') wanted = (job) => job.isRunning();
    else if (letter === 's') wanted = (job) => job.isStopped();
  }
  const specs = parsed.operands;

  let entries: JobEntry[] = [];
  let stderr = '';
  if (specs.length > 0) {
    for (const spec of specs) {
      const job = ctx.jobs.resolve(spec);
      if (job === null) stderr += `bash: jobs: ${spec}: no such job\n`;
      else entries.push(job);
    }
  } else {
    entries = ctx.jobs.list().filter((job) => !job.retired && (wanted === null || wanted(job)) && !(onlyChanged && job.notified));
  }

  const listed = entries.map((job) => (pidsOnly ? String(job.pid) : formatJob(ctx.jobs, job, long)));
  return { output: listed.join('\n'), exitCode: stderr === '' ? 0 : 1, ...(stderr === '' ? {} : { stderr }) };
}

// ─── fg ───────────────────────────────────────────────────────────────

/**
 * `fg` brings a job to the foreground. In this synchronous simulator we
 * don't actually block on the process; instead we print the command (as
 * bash does) and remove the job from the table.
 */
export function cmdFg(args: string[], ctx: JobCmdContext): JobResult {
  const spec = args[0] ?? '%+';
  const j = ctx.jobs.resolve(spec);
  if (!j) {
    if (args.length === 0) return NO_SUCH_JOB('fg', 'current');
    return NO_SUCH_JOB('fg', spec);
  }
  const lines: string[] = [];
  // bash echoes the command line being resumed.
  lines.push(j.command.replace(/\s*&\s*$/, ''));
  const written = ctx.jobs.output.takeOf(new Set([j.pid])).map(({ text }) => text).join('');
  if (written !== '') lines.push(written.replace(/\n$/, ''));
  const exit = j.exitCode ?? 0;
  ctx.jobs.remove(j.id);
  return { output: lines.join('\n'), exitCode: exit };
}

// ─── bg ───────────────────────────────────────────────────────────────

export function cmdBg(args: string[], ctx: JobCmdContext): JobResult {
  const { operands } = builtinCall('bg', args);
  const specs = operands.length === 0 ? [null] : operands;
  const lines: string[] = [];
  let stderr = '';
  let exitCode = 0;
  for (const spec of specs) {
    const job = ctx.jobs.resolve(spec ?? '%+');
    if (job === null) {
      stderr += `bash: bg: ${spec ?? 'current'}: no such job\n`;
      exitCode = 1;
    } else if (!job.isStopped()) stderr += `bash: bg: job ${job.id} already in background\n`;
    else {
      lines.push(`[${job.id}]${marker(ctx.jobs, job)} ${job.command.endsWith('&') ? job.command : `${job.command} &`}`);
      ctx.pm.kill(job.pid, 'SIGCONT');
      ctx.followStates();
      ctx.jobs.resetCurrent();
    }
  }
  return { output: lines.join('\n'), exitCode, ...(stderr === '' ? {} : { stderr }) };
}

export function cmdDisown(args: string[], ctx: JobCmdContext): JobResult {
  const { operands, letters } = builtinCall('disown', args);
  const release = (job: JobEntry): void => {
    if (letters.has('h')) job.nohup = true;
    else ctx.jobs.abandon(job.id);
  };
  if (operands.length === 0 && (letters.has('a') || letters.has('r'))) {
    ctx.jobs.list().filter((job) => !letters.has('r') || job.isRunning()).forEach(release);
    return { output: '', exitCode: 0 };
  }
  let stderr = '';
  for (const spec of operands.length === 0 ? [null] : operands) {
    const pid = spec === null ? null : legalNumber(spec);
    const job = pid === null ? ctx.jobs.resolve(spec ?? '%+') : ctx.jobs.findByPid(Number(pid)) ?? null;
    if (job === null) stderr += `bash: disown: ${spec ?? 'current'}: no such job\n`;
    else release(job);
  }
  return { output: '', exitCode: stderr === '' ? 0 : 1, ...(stderr === '' ? {} : { stderr }) };
}

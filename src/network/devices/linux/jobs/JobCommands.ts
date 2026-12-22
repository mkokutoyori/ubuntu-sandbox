/**
 * JobCommands — jobs / bg / fg / wait / disown / nohup / pstree builtins.
 *
 * All commands operate against a {@link LinuxJobTable} and the owning
 * {@link LinuxProcessManager}. Output formatting matches GNU bash /
 * util-linux closely enough for the dump-driven tests to parse it.
 */

import type { LinuxProcessManager, ProcessInfo } from '../LinuxProcessManager';
import type { LinuxJobTable, JobEntry } from './LinuxJobTable';
import { internalGetopt } from '@/bash/runtime/InternalGetopt';
import { builtinOptionFailure, optionStringOf } from '@/bash/runtime/HelpBuiltin';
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

const KILL_REASONS: Readonly<Record<string, string>> = {
  SIGHUP: 'Hangup', SIGINT: 'Interrupt', SIGQUIT: 'Quit', SIGKILL: 'Killed', SIGTERM: 'Terminated', SIGUSR1: 'User defined signal 1',
};

function printableStatus(j: JobEntry, long: boolean): string {
  if (j.state === 'Continued') return 'Running';
  if (j.state === 'Killed') return KILL_REASONS[j.signal ?? ''] ?? 'Killed';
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
  const refusal = builtinOptionFailure('jobs', args);
  if (refusal !== null) return refusal;
  const parsed = internalGetopt(args, optionStringOf('jobs'));
  if (parsed.kind !== 'options') return { output: '', exitCode: 2 };
  for (const { letter } of parsed.options) {
    if (letter === 'l') long = true;
    else if (letter === 'p') pidsOnly = true;
    else if (letter === 'n') onlyChanged = true;
    else if (letter === 'r') wanted = (job) => job.isRunning();
    else if (letter === 's') wanted = (job) => job.isStopped();
  }
  const specs = parsed.operands;

  let entries: JobEntry[];
  if (specs.length > 0) {
    entries = [];
    for (const s of specs) {
      const j = ctx.jobs.resolve(s);
      if (!j) return NO_SUCH_JOB('jobs', s);
      entries.push(j);
    }
  } else {
    entries = ctx.jobs.list().filter((job) => (wanted === null || wanted(job)) && !(onlyChanged && job.notified));
  }

  if (entries.length === 0) return { output: '', exitCode: 0 };
  if (pidsOnly) return { output: entries.map(j => String(j.pid)).join('\n'), exitCode: 0 };
  return { output: entries.map(j => formatJob(ctx.jobs, j, long)).join('\n'), exitCode: 0 };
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
  // The simulator runs background jobs eagerly during `cmd &`, so by the
  // time fg picks them up the captured stdout is already buffered on the
  // job. Re-emit it so the user sees what the resumed command produced
  // (matches the bytes that would have hit the terminal had the command
  // been started in the foreground).
  if (j.capturedOutput) lines.push(j.capturedOutput.replace(/\n$/, ''));
  const exit = j.exitCode ?? 0;
  ctx.jobs.remove(j.id);
  return { output: lines.join('\n'), exitCode: exit };
}

// ─── bg ───────────────────────────────────────────────────────────────

export function cmdBg(args: string[], ctx: JobCmdContext): JobResult {
  const spec = args[0] ?? '%+';
  const j = ctx.jobs.resolve(spec);
  if (!j) {
    if (args.length === 0) return NO_SUCH_JOB('bg', 'current');
    return NO_SUCH_JOB('bg', spec);
  }
  if (!j.isStopped()) return { output: '', stderr: `bash: bg: job ${j.id} already in background\n`, exitCode: 0 };
  const cmd = j.command.endsWith('&') ? j.command : `${j.command} &`;
  const output = `[${j.id}]${marker(ctx.jobs, j)} ${cmd}`;
  ctx.pm.kill(j.pid, 'SIGCONT');
  ctx.followStates();
  ctx.jobs.resetCurrent();
  return { output, exitCode: 0 };
}

// ─── disown ───────────────────────────────────────────────────────────

export function cmdDisown(args: string[], ctx: JobCmdContext): JobResult {
  if (args.length === 0) {
    for (const j of ctx.jobs.list()) ctx.jobs.remove(j.id);
    return { output: '', exitCode: 0 };
  }
  // -a → all jobs; -r → running only (sim: all)
  for (const a of args) {
    if (a === '-a' || a === '-r' || a === '-h') {
      for (const j of ctx.jobs.list()) ctx.jobs.remove(j.id);
      continue;
    }
    const j = ctx.jobs.resolve(a);
    if (!j) return NO_SUCH_JOB('disown', a);
    ctx.jobs.remove(j.id);
  }
  return { output: '', exitCode: 0 };
}

// ─── wait ─────────────────────────────────────────────────────────────

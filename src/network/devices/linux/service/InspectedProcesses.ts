import { isKernelThread } from '../LinuxProcessManager';
import type { LinuxProcess } from '../process/LinuxProcess';
import type { InspectedProcess } from '../systemd/properties/UnitInspector';

const NEEDS_QUOTES = /[\x00-\x20\x7f"\\`$*?['()<>|&;!]/;
const NEEDS_ESCAPE = /["\\`$]/g;

function maybeQuoted(argument: string): string {
  if (argument === '') return '""';
  return NEEDS_QUOTES.test(argument) ? `"${argument.replace(NEEDS_ESCAPE, '\\$&')}"` : argument;
}

export function quotedCommandOf(process: LinuxProcess): string {
  return process.argv.map(maybeQuoted).join(' ');
}

export function inspectedProcess(process: LinuxProcess, group: string): InspectedProcess {
  return {
    pid: process.pid, command: quotedCommandOf(process), group, kernelThread: isKernelThread(process),
    rssKib: process.rss, cpuMs: process.cpuTime, threads: process.numThreads,
  };
}

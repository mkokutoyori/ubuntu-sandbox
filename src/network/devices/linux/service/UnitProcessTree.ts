import type { LinuxProcess } from '../process/LinuxProcess';

const NEEDS_QUOTES = /[\x00-\x20\x7f"\\`$*?['()<>|&;!]/;
const NEEDS_ESCAPE = /["\\`$]/g;

function maybeQuoted(argument: string): string {
  if (argument === '') return '""';
  return NEEDS_QUOTES.test(argument) ? `"${argument.replace(NEEDS_ESCAPE, '\\$&')}"` : argument;
}

export function quotedCommandOf(process: LinuxProcess): string {
  return process.argv.map(maybeQuoted).join(' ');
}

export function unitProcessTree(processes: readonly LinuxProcess[]): string[] {
  const width = Math.max(0, ...processes.map((process) => String(process.pid).length));
  return processes.map((process, index) => {
    const branch = index === processes.length - 1 ? '└─' : '├─';
    return `${branch}${String(process.pid).padStart(width)} ${quotedCommandOf(process)}`;
  });
}

export function taskCount(processes: readonly LinuxProcess[]): number {
  return processes.reduce((total, process) => total + process.numThreads, 0);
}

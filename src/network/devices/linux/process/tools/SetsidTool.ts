import type { LinuxProcess } from '../LinuxProcess';
import { flagOption, helpTail, HELP_AND_VERSION, ProcessTool, type ToolOutcome } from './ProcessTool';

const LONG_OPTIONS = [flagOption('ctty', 'c'), flagOption('fork', 'f'), flagOption('wait', 'w'), ...HELP_AND_VERSION];

const USAGE = `
Usage:
 setsid [options] <program> [arguments ...]

Run a program in a new session.

Options:
 -c, --ctty     set the controlling terminal to the current one
 -f, --fork     always fork
 -w, --wait     wait program to exit, and use the same return

${helpTail(16, 'setsid(1)')}`;

export interface SetsidRequest {
  readonly outcome: ToolOutcome;
  readonly keepsTerminal: boolean;
  readonly forks: boolean;
  readonly waits: boolean;
}

export function planSetsid(args: readonly string[]): SetsidRequest {
  const given = new Set<string>();
  const outcome = ProcessTool.run('setsid', (tool) => {
    const { options, operands } = tool.options(args, '+Vhcfw', LONG_OPTIONS, USAGE);
    options.forEach(({ letter }) => given.add(letter));
    if (operands.length === 0) {
      tool.warnx('no command specified');
      return tool.tryHelp();
    }
    return operands;
  });
  return { outcome, keepsTerminal: given.has('c'), forks: given.has('f'), waits: given.has('w') };
}

export function enterNewSession(process: LinuxProcess, terminal: string): void {
  process.sid = process.pid;
  process.pgid = process.pid;
  process.tty = terminal;
}

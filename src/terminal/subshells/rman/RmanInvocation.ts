import { unquoted } from './core/pureUtils';
export interface RmanInvocation {
  readonly commandFile: string | null;
  readonly catalogScript?: string;
  readonly logFile: string | null;
  readonly appendToLog: boolean;
}

const OPTION = /^(cmdfile|log|script)\s*=\s*(.*)$/i;

export function parseRmanInvocation(args: readonly string[]): RmanInvocation {
  let commandFile: string | null = null;
  let catalogScript: string | undefined;
  let logFile: string | null = null;
  let appendToLog = false;
  for (const [index, arg] of args.entries()) {
    const option = OPTION.exec(arg);
    if (option !== null) {
      const value = unquoted(option[2]);
      if (option[1].toLowerCase() === 'cmdfile') commandFile = value;
      else if (option[1].toLowerCase() === 'script') catalogScript = value;
      else logFile = value;
    } else if (arg.toLowerCase() === 'script' && index + 1 < args.length) {
      catalogScript = unquoted(args[index + 1]);
    } else if (arg.startsWith('@') && arg.length > 1) {
      commandFile = arg.slice(1);
    } else if (arg.toLowerCase() === 'append') {
      appendToLog = true;
    }
  }
  return { commandFile, catalogScript, logFile, appendToLog };
}

export function isBatchRmanLine(line: string): boolean {
  const { commandFile, catalogScript } = parseRmanInvocation(line.trim().split(/\s+/).slice(1));
  return commandFile !== null || catalogScript !== undefined;
}

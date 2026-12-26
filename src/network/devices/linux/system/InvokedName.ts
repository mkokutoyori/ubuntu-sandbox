import { packageOfCommand } from '../commands/LinuxCommandPackages';

const NAMED_AS_TYPED: ReadonlySet<string> = new Set([
  'coreutils', 'diffutils', 'findutils', 'grep', 'iputils-arping', 'iputils-ping', 'iputils-tracepath', 'sed', 'tar',
]);
const NAMED_BY_FILE: ReadonlySet<string> = new Set(['bsdextrautils', 'bsdutils', 'gzip', 'login', 'mount', 'netcat-openbsd', 'passwd', 'procps', 'util-linux']);

const FIXED_NAME_IN_HELP: ReadonlySet<string> = new Set(['grep']);

interface PrintedStreams {
  readonly output: string;
  readonly exitCode: number;
  readonly stderr?: string;
  readonly interleaved?: string;
}

const escaped = (word: string): string => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function namePrintedBy(command: string, typed: string): { readonly diagnostics: string; readonly help: string } | null {
  const owner = packageOfCommand(command);
  if (owner === undefined) return null;
  const file = typed.slice(typed.lastIndexOf('/') + 1);
  if (NAMED_AS_TYPED.has(owner)) return { diagnostics: typed, help: FIXED_NAME_IN_HELP.has(owner) ? file : typed };
  return NAMED_BY_FILE.has(owner) ? { diagnostics: file, help: file } : null;
}

export function underTypedName<T extends PrintedStreams>(result: T, command: string, typed: string): T {
  const printed = namePrintedBy(command, typed);
  if (printed === null) return result;
  const name = escaped(command);
  const inHelp = (text: string): string => text
    .replace(new RegExp(`^(Usage: +|  or: +|Usage:\\n )${name}(?=\\s|$)`, 'gm'), (_, lead: string) => `${lead}${printed.help}`)
    .replace(new RegExp(`Try '${name} --help'`, 'g'), () => `Try '${printed.help} --help'`);
  const inDiagnostics = (text: string): string => inHelp(text).replace(new RegExp(`^${name}: `, 'gm'), () => `${printed.diagnostics}: `);
  const output = result.exitCode !== 0 && !result.stderr ? inDiagnostics(result.output) : /^Usage:/.test(result.output) ? inHelp(result.output) : result.output;
  return {
    ...result, output,
    ...(result.stderr === undefined ? {} : { stderr: inDiagnostics(result.stderr) }),
    ...(result.interleaved === undefined ? {} : { interleaved: inDiagnostics(result.interleaved) }),
  };
}

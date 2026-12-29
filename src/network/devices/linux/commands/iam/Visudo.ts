import type { LinuxCommand } from '../LinuxCommand';
import { getoptDiagnostic, shortOptions, type LongOption } from '../Getopt';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { checkSudoersFile } from '../../iam/VisudoCheck';
import { SUDOERS_PATH } from '../../iam/SudoPolicyEngine';
import { kernelHostname } from '../../KernelHostname';

const USAGE = 'usage: visudo [-chqsV] [[-f] sudoers ]';
const HELP = [
  'visudo - safely edit the sudoers file', '', USAGE, '', 'Options:',
  '  -c, --check              check-only mode', '  -f, --file=sudoers       specify sudoers file location',
  '  -h, --help               display help message and exit', '  -q, --quiet              less verbose (quiet) syntax error messages',
  '  -s, --strict             strict syntax checking', '  -V, --version            display version information and exit', '',
].join('\n');
const VERSION = 'visudo version 1.9.9\nvisudo grammar version 48';

const LONG_OPTIONS: readonly LongOption[] = [
  { name: 'check', letter: 'c', takesArgument: false }, { name: 'export', letter: 'x', takesArgument: true },
  { name: 'file', letter: 'f', takesArgument: true }, { name: 'help', letter: 'h', takesArgument: false },
  { name: 'owner', letter: 'O', takesArgument: false }, { name: 'perms', letter: 'P', takesArgument: false },
  { name: 'quiet', letter: 'q', takesArgument: false }, { name: 'strict', letter: 's', takesArgument: false },
  { name: 'version', letter: 'V', takesArgument: false },
];

export interface VisudoInvocation {
  readonly flags: ReadonlySet<string>;
  readonly file: string | null;
}

type ParsedVisudo = { readonly ok: true; readonly invocation: VisudoInvocation } | { readonly ok: false; readonly message: string };

export function parseVisudoArguments(args: readonly string[]): ParsedVisudo {
  const flags = new Set<string>();
  const operands: string[] = [];
  let file: string | null = null;
  for (const option of shortOptions(args, 'cf:hOPqsVx:', LONG_OPTIONS)) {
    if (option.kind === 'operand') { operands.push(option.value); continue; }
    if (option.kind !== 'option') return { ok: false, message: `${getoptDiagnostic('visudo', option)}\n${USAGE}` };
    flags.add(option.letter);
    if (option.letter === 'f') file = option.argument ?? null;
  }
  if (operands.length > 1) return { ok: false, message: USAGE };
  return { ok: true, invocation: { flags, file: file ?? operands[0] ?? null } };
}

function runVisudo(ctx: LinuxCommandContext, args: string[]): { output: string; exitCode: number; stderr?: string } {
  const parsed = parseVisudoArguments(args);
  if (parsed.ok === false) return { output: '', stderr: `${parsed.message}\n`, exitCode: 1 };
  const { flags, file } = parsed.invocation;
  if (flags.has('V')) return { output: VERSION, exitCode: 0 };
  if (flags.has('h')) return { output: HELP, exitCode: 0 };
  if (!flags.has('c')) {
    const refusal = ctx.executor.writeRefusal(ctx.executor.vfs.normalizePath(file ?? SUDOERS_PATH, ctx.executor.getCwd()), true);
    if (refusal !== null) return { output: '', stderr: `visudo: ${file ?? SUDOERS_PATH}: ${refusal}\n`, exitCode: 1 };
    return { output: '', stderr: 'visudo: no terminal available for interactive editing; use -c to check syntax\n', exitCode: 1 };
  }
  const vfs = ctx.executor.fileAccess();
  const path = vfs.normalizePath(file ?? SUDOERS_PATH, ctx.executor.getCwd());
  const checked = checkSudoersFile(vfs, path, kernelHostname(vfs), {
    quiet: flags.has('q'), strict: flags.has('s'), checksOwner: file === null || flags.has('O'), checksMode: file === null || flags.has('P'),
  });
  const asTyped = (lines: readonly string[]): string => lines.map((line) => `${file === null ? line : line.replaceAll(path, file)}\n`).join('');
  return {
    output: asTyped(checked.stdout).trimEnd(), exitCode: checked.exitCode,
    ...(checked.stderr.length === 0 ? {} : { stderr: asTyped(checked.stderr) }),
  };
}

export const visudoCommand: LinuxCommand = {
  name: 'visudo',
  needsNetworkContext: true,
  usage: 'visudo [-chqsV] [[-f] sudoers ]',
  help: 'Edit or check the sudoers file(s) safely.',
  run(ctx: LinuxCommandContext, args: string[]): string {
    return runVisudo(ctx, args).output;
  },
  runWithStatusSync: (ctx: LinuxCommandContext, args: string[]) => runVisudo(ctx, args),
  async runWithStatus(ctx: LinuxCommandContext, args: string[]) {
    return runVisudo(ctx, args);
  },
};

import { emit, outputOf, type ToolOutput } from '../kerberos/Krb5ToolOutput';
import { getoptDiagnostic, shortOptions, type LongOption } from '../commands/Getopt';

export interface AaExecPlan {
  readonly profile: string | null;
  readonly command: readonly string[];
  readonly debugs: boolean;
  readonly verbose: boolean;
  readonly immediate: boolean;
}

export type LabelChange = 'changed' | 'ENOENT' | 'EACCES';

const LONG_OPTIONS: readonly LongOption[] = [
  { name: 'debug', letter: 'd', takesArgument: false }, { name: 'help', letter: 'h', takesArgument: false }, { name: 'profile', letter: 'p', takesArgument: true },
  { name: 'namespace', letter: 'n', takesArgument: true }, { name: 'immediate', letter: 'i', takesArgument: false }, { name: 'verbose', letter: 'v', takesArgument: false },
];

const USAGE = `USAGE: aa-exec [OPTIONS] <prog> <args>

Confine <prog> with the specified PROFILE.

OPTIONS:
  -p PROFILE, --profile=PROFILE		PROFILE to confine <prog> with
  -n NAMESPACE, --namespace=NAMESPACE	NAMESPACE to confine <prog> in
  -d, --debug				show messages with debugging information
  -i, --immediate			change profile immediately instead of at exec
  -v, --verbose				show messages with stats
  -h, --help				display this help

`;

function ended(stream: 'stdout' | 'stderr', text: string, exitCode: number): ToolOutput {
  const out = outputOf();
  emit(out, stream, text);
  out.exitCode = exitCode;
  return out;
}

export const aaExecFailure = (pid: number, text: string): ToolOutput => ended('stderr', `[${pid}] aa-exec: ERROR: ${text}\n`, 1);

export function planAaExec(args: readonly string[], pid: number): AaExecPlan | ToolOutput {
  let profile: string | null = null;
  let namespace: string | null = null;
  const chosen = { debugs: false, verbose: false, immediate: false };
  const command: string[] = [];
  for (const item of shortOptions(args, '+dhp:n:iv', LONG_OPTIONS)) {
    if (item.kind === 'operand') command.push(item.value);
    else if (item.kind !== 'option') return ended('stderr', `${getoptDiagnostic('aa-exec', item)}\n${USAGE}`, 1);
    else if (item.letter === 'h') return ended('stdout', USAGE, 0);
    else if (item.letter === 'p') {
      if (profile !== null) return aaExecFailure(pid, 'Multiple -p/--profile parameters given');
      profile = item.argument ?? '';
    } else if (item.letter === 'n') {
      if (namespace !== null) return aaExecFailure(pid, 'Multiple -n/--namespace parameters given');
      namespace = item.argument ?? '';
    } else if (item.letter === 'd') chosen.debugs = true;
    else if (item.letter === 'i') chosen.immediate = true;
    else chosen.verbose = true;
  }
  if (command.length === 0) return ended('stderr', USAGE, 1);
  if (namespace !== null) return aaExecFailure(pid, `${profile === null ? 'namespace' : 'profile'} ':${namespace}://${profile ?? ''}' does not exist`);
  return { profile, command, ...chosen };
}

export function narrated(plan: AaExecPlan, pid: number): string {
  const call = plan.immediate ? 'aa_change_profile' : 'aa_change_onexec';
  const lines = [
    ...(plan.verbose && plan.profile !== null ? [`[${pid}] ${call}("${plan.profile}")`] : []),
    ...(plan.debugs && plan.profile !== null ? [`[${pid}] aa-exec: DEBUG: 0 = ${call}("${plan.profile}")`] : []),
    ...(plan.verbose ? [`[${pid}] exec ${plan.command.join(' ')}`] : []),
  ];
  return lines.map((line) => `${line}\n`).join('');
}

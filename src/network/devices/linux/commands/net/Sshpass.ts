import type { LinuxCommand } from '../LinuxCommand';
import { runSsh } from './Ssh';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { makeArgCompleter } from '../completionHelpers';
import type { SshClientOutcome, SshPasswordDriver, SshpassTerminal } from '../../network/LinuxSshClient';
import { OPENSSH_PASSWORD_RETRY_NOTICE } from '@/network/protocols/ssh/auth/ClientUserauth';

const SSHPASS_HELP = [
  'Usage: sshpass [-f|-d|-p|-e] [-hV] command parameters',
  '   -f filename   Take password to use from file',
  '   -d number     Use number as file descriptor for getting password',
  '   -p password   Provide password as argument (security unwise)',
  '   -e            Password is passed as env-var "SSHPASS"',
  '   With no parameters - password will be taken from stdin',
  '',
  '   -P prompt     Which string should sshpass search for to detect a password prompt',
  "   -v            Be verbose about what you're doing",
  '   -h            Show help (this screen)',
  '   -V            Print version information',
  'At most one of -f, -d, -p or -e should be used',
  '',
].join('\n');
const SSHPASS_VERSION = [
  'sshpass 1.09',
  '(C) 2006-2011 Lingnu Open Source Consulting Ltd.',
  '(C) 2015-2016, 2021 Shachar Shemesh',
  'This program is free software, and can be distributed under the terms of the GPL',
  'See the COPYING file for more information.',
  '',
  'Using "assword" as the default password prompt indicator.',
  '',
].join('\n');
const SSHPASS_RETURN_INVALID_ARGUMENTS = 1;
const SSHPASS_RETURN_CONFLICTING_ARGUMENTS = 2;
const STDIN_DESCRIPTOR = '0';
const SSHPASS_RETURN_INCORRECT_PASSWORD = 5;
const SSHPASS_RETURN_HOST_KEY_UNKNOWN = 6;

const SSHPASS_TTY: SshPasswordDriver = {
  promptedAgain: (notices) => ({
    output: [...notices, OPENSSH_PASSWORD_RETRY_NOTICE].map((line) => `${line}\n`).join(''),
    exitCode: SSHPASS_RETURN_INCORRECT_PASSWORD,
  }),
};

interface Outcome { readonly output: string; readonly exitCode: number }
interface Parsed { readonly password?: string; readonly wrapped: readonly string[]; readonly fromStdin?: boolean }

const helped = (exitCode: number, message = ''): Outcome => ({ output: `${message}${SSHPASS_HELP}`, exitCode });
const firstLine = (text: string): string => text.split('\n', 1)[0];

function parse(ctx: LinuxCommandContext, args: readonly string[], stdin: string | undefined): Parsed | Outcome {
  let password: string | undefined;
  let sources = 0;
  let at = 0;
  for (; at < args.length && args[at].startsWith('-') && args[at] !== '-'; at++) {
    if (args[at] === '--') { at++; break; }
    const letters = args[at].slice(1);
    for (let index = 0; index < letters.length; index++) {
      const letter = letters[index];
      if ('fdpP'.includes(letter)) {
        const value = letters.slice(index + 1) || args[++at];
        if (value === undefined) return helped(SSHPASS_RETURN_INVALID_ARGUMENTS, `sshpass: option requires an argument -- '${letter}'\n`);
        if (letter === 'P') break;
        if (++sources > 1) return helped(SSHPASS_RETURN_CONFLICTING_ARGUMENTS, 'Conflicting password source\n');
        if (letter === 'p') password = value;
        else if (letter === 'f') password = firstLine(ctx.executor.readFile(value) ?? '');
        else password = value === STDIN_DESCRIPTOR ? firstLine(stdin ?? '') : '';
        break;
      }
      if (letter === 'e') {
        if (++sources > 1) return helped(SSHPASS_RETURN_CONFLICTING_ARGUMENTS, 'Conflicting password source\n');
        password = ctx.executor.commandEnvironment().SSHPASS;
        if (password === undefined) return helped(SSHPASS_RETURN_INVALID_ARGUMENTS, 'SSHPASS: -e option given but SSHPASS environment variable not set\n');
      } else if (letter === 'h') return helped(0);
      else if (letter === 'V') return { output: SSHPASS_VERSION, exitCode: 0 };
      else if (letter !== 'v') return helped(SSHPASS_RETURN_INVALID_ARGUMENTS, `sshpass: invalid option -- '${letter}'\n`);
    }
  }
  const wrapped = args.slice(at);
  if (wrapped.length === 0) return helped(0);
  return sources > 0 ? { password, wrapped } : { password: firstLine(stdin ?? ''), wrapped, fromStdin: true };
}

export const sshpassCommand: LinuxCommand = {
  name: 'sshpass',
  needsNetworkContext: true,
  opensWireSession: true,
  readsStdin: true,
  manSection: 1,
  usage: '[-f|-d|-p|-e] [-hV] command parameters',
  help: 'Run a command with a non-interactive ssh password.',
  complete: makeArgCompleter({ flags: ['-p', '-f', '-e', '-d', '-P', '-v', '-h', '-V'] }),
  options: [
    { flag: '-f', description: 'Take password to use from file.', takesArg: true, argName: 'filename' },
    { flag: '-d', description: 'Use number as file descriptor for getting password.', takesArg: true, argName: 'number' },
    { flag: '-p', description: 'Provide password as argument (security unwise).', takesArg: true, argName: 'password' },
    { flag: '-e', description: 'Password is passed as env-var "SSHPASS".' },
    { flag: '-P', description: 'Which string should sshpass search for to detect a password prompt.', takesArg: true, argName: 'prompt' },
    { flag: '-v', description: "Be verbose about what you're doing." },
    { flag: '-h', description: 'Show help.' },
    { flag: '-V', description: 'Print version information.' },
  ],

  async run(ctx: LinuxCommandContext, args: string[], stdin?: string): Promise<string> {
    return (await this.runWithStatus!(ctx, args, stdin)).output;
  },

  async runWithStatus(ctx: LinuxCommandContext, args: string[], stdin?: string) {
    const parsed = parse(ctx, args, stdin);
    if ('output' in parsed) return parsed;
    const terminal: SshpassTerminal = { hostKeyAsked: false };
    const outcome = await ctx.executor.underSshpass(terminal, () => runWrapped(ctx, parsed, stdin));
    return terminal.hostKeyAsked ? { output: '', exitCode: SSHPASS_RETURN_HOST_KEY_UNKNOWN } : outcome;
  },
};

function runWrapped(
  ctx: LinuxCommandContext, { password, wrapped, fromStdin }: Parsed, stdin: string | undefined,
): Promise<SshClientOutcome> {
  const input = fromStdin === true ? undefined : stdin;
  const [verb, ...args] = wrapped;
  if (verb === 'ssh') return runSsh(ctx, args, input, password, SSHPASS_TTY);
  if (verb === 'scp' || verb === 'sftp') return ctx.executor.runSshTransportAsync(verb, args, password ?? '', input);
  if (verb === 'rsync') return ctx.executor.runRsyncAsync(args, password);
  return ctx.executor.runSshpassWrapped([...wrapped], password, input);
}

import type { LinuxCommand } from '../../LinuxCommand';
import type { LinuxCommandContext } from '../../LinuxCommandContext';
import { makeArgCompleter } from '../../completionHelpers';
import { kernelHostname } from '../../../KernelHostname';
import { POSTFIX_MAIN_CF, PostfixParameters, editMainCf } from '../../../mail/PostfixConfig';

const EVALUATED_OPTIONS = 'dehHnxv';

interface Result { readonly output: string; readonly exitCode: number }

const fatal = (message: string): Result => ({ output: `postconf: fatal: ${message}`, exitCode: 1 });

function assignmentsOf(operands: readonly string[]): Map<string, string> | string {
  const changes = new Map<string, string>();
  for (const operand of operands) {
    const text = operand.trimStart();
    if (operand.includes('\n')) return '-e, -X, or -# accepts no multi-line input';
    if (text.startsWith('#')) return '-e, -X, or -# accepts no comment input';
    const equals = text.indexOf('=');
    if (equals === 0 || text === '') return `missing attribute name: "${text}"`;
    if (equals < 0) return `missing '=' after attribute name: "${text}"`;
    changes.set(text.slice(0, equals).trim(), text.slice(equals + 1).trim());
  }
  return changes;
}

function edit(ctx: LinuxCommandContext, text: string, operands: readonly string[]): Result {
  if (operands.length === 0) return fatal('-e requires name=value argument');
  const changes = assignmentsOf(operands);
  if (typeof changes === 'string') return fatal(changes);
  if (ctx.executor.userMgr.currentUid !== 0) return fatal(`open ${POSTFIX_MAIN_CF}.tmp: Permission denied`);
  ctx.executor.vfs.writeFile(POSTFIX_MAIN_CF, editMainCf(text, changes), 0, 0, 0o022);
  return { output: '', exitCode: 0 };
}

function run(ctx: LinuxCommandContext, args: readonly string[]): Result {
  const flags = new Set<string>();
  let at = 0;
  for (; at < args.length && /^-./.test(args[at]); at++) {
    for (const letter of args[at].slice(1)) {
      if (!EVALUATED_OPTIONS.includes(letter)) return fatal(`usage: postconf [-${EVALUATED_OPTIONS}] [name...]`);
      flags.add(letter);
    }
  }
  const operands = args.slice(at);
  const text = ctx.executor.vfs.readFile(POSTFIX_MAIN_CF);
  if (text === null) return fatal(`open ${POSTFIX_MAIN_CF}: No such file or directory`);
  if (flags.has('e') || operands[0]?.includes('=')) return edit(ctx, text, operands);

  const hostname = kernelHostname(ctx.executor.vfs);
  const parameters = new PostfixParameters(flags.has('d') ? '' : text, hostname);
  const lines: string[] = [];
  const names = operands.length > 0 ? operands : flags.has('n') ? parameters.names() : parameters.knownNames();
  for (const name of names) {
    const value = flags.has('x') ? parameters.value(name) : parameters.raw(name);
    if (parameters.raw(name) === undefined) { lines.push(`postconf: warning: ${name}: unknown parameter`); continue; }
    if (flags.has('n') && !parameters.isConfigured(name)) continue;
    if (flags.has('H')) lines.push(name);
    else lines.push(flags.has('h') ? value! : `${name} = ${value}`);
  }
  return { output: lines.join('\n'), exitCode: 0 };
}

export const postconfCommand: LinuxCommand = {
  name: 'postconf',
  package: 'postfix',
  needsNetworkContext: true,
  manSection: 1,
  usage: '[-dehHnvx] [name | name=value ...]',
  help: 'Postfix configuration utility: display the parameters of /etc/postfix/main.cf, or change them with -e.',
  options: [
    { flag: '-d', description: 'Print main.cf default parameter settings instead of actual settings.' },
    { flag: '-e', description: 'Edit the main.cf configuration file, and update parameter settings with the "name=value" pairs.' },
    { flag: '-h', description: 'Show main.cf parameter values without the "name = " label.' },
    { flag: '-H', description: 'Show main.cf parameter names without the " = value".' },
    { flag: '-n', description: 'Show only configuration parameters that have explicit name=value settings in main.cf.' },
    { flag: '-v', description: 'Enable verbose logging for debugging purposes.' },
    { flag: '-x', description: 'Expand $name in main.cf parameter values.' },
  ],
  run: (ctx, args) => run(ctx, args).output,
  runWithStatusSync: (ctx, args) => run(ctx, args),
  complete: makeArgCompleter({ flags: ['-d', '-e', '-h', '-H', '-n', '-v', '-x'] }),
};

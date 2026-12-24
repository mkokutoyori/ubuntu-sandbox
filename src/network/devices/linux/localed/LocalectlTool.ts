import { getoptDiagnostic, shortOptions, type LongOption } from '../commands/Getopt';
import { resolveVerb, type SystemdVerb } from '../commands/system/SystemdVerbs';
import { emit, outputOf, type ToolOutput } from '../kerberos/Krb5ToolOutput';
import type { BusError } from '../systemd/BusError';
import { systemdVersionText } from '../systemd/SystemdVersion';
import type { Localed } from './Localed';

export interface LocalectlHost {
  readonly daemon: Localed;
  readonly locales: readonly string[];
  readonly keymaps: readonly string[];
  status(): string;
}

const HELP = [
  'localectl [OPTIONS...] COMMAND ...',
  '',
  'Query or change system locale and keyboard settings.',
  '',
  'Commands:',
  '  status                   Show current locale settings',
  '  set-locale LOCALE...     Set system locale',
  '  list-locales             Show known locales',
  '  set-keymap MAP [MAP]     Set console and X11 keyboard mappings',
  '  list-keymaps             Show known virtual console keyboard mappings',
  '  set-x11-keymap LAYOUT [MODEL [VARIANT [OPTIONS]]]',
  '                           Set X11 and console keyboard mappings',
  '  list-x11-keymap-models   Show known X11 keyboard mapping models',
  '  list-x11-keymap-layouts  Show known X11 keyboard mapping layouts',
  '  list-x11-keymap-variants [LAYOUT]',
  '                           Show known X11 keyboard mapping variants',
  '  list-x11-keymap-options  Show known X11 keyboard mapping options',
  '',
  'Options:',
  '  -h --help                Show this help',
  '     --version             Show package version',
  '     --no-pager            Do not pipe output into a pager',
  '     --no-ask-password     Do not prompt for password',
  '  -H --host=[USER@]HOST    Operate on remote host',
  '  -M --machine=CONTAINER   Operate on local container',
  "     --no-convert          Don't convert keyboard mappings",
  '',
  'See the localectl(1) man page for details.',
  '',
].join('\n');

const LONG_OPTIONS: readonly LongOption[] = [
  { name: 'help', letter: 'h', takesArgument: false },
  { name: 'version', letter: 'V', takesArgument: false },
  { name: 'no-pager', letter: 'P', takesArgument: false },
  { name: 'host', letter: 'H', takesArgument: true },
  { name: 'machine', letter: 'M', takesArgument: true },
  { name: 'no-ask-password', letter: 'N', takesArgument: false },
  { name: 'no-convert', letter: 'C', takesArgument: false },
];

const XKB_RULES_ARE_MISSING = 'Failed to open keyboard mapping list. No such file or directory';

interface Verb extends SystemdVerb {
  readonly run: (words: readonly string[]) => number;
}

export function runLocalectl(argv0: string, args: readonly string[], host: LocalectlHost): ToolOutput {
  const out = outputOf();
  const print = (lines: readonly string[]): number => { emit(out, 'stdout', `${lines.join('\n')}\n`); return 0; };
  const fail = (text: string): number => { emit(out, 'stderr', `${text}\n`); return 1; };
  const finish = (status: number): ToolOutput => { out.exitCode = status; return out; };

  let askPassword = true;
  let remote = false;
  const operands: string[] = [];
  for (const item of shortOptions(args, 'hH:M:', LONG_OPTIONS)) {
    if (item.kind === 'operand') {
      operands.push(item.value);
      continue;
    }
    if (item.kind !== 'option') return finish(fail(getoptDiagnostic(argv0, item)));
    switch (item.letter) {
      case 'h': emit(out, 'stdout', HELP); return finish(0);
      case 'V': return finish(print([systemdVersionText()]));
      case 'H':
      case 'M': remote = true; break;
      case 'N': askPassword = false; break;
    }
  }
  if (remote) return finish(fail('Failed to connect to bus: Host is down'));

  const answered = (what: string, error: BusError | null): number => (error === null ? 0 : fail(`Failed to ${what}: ${error.message}`));
  const listX11 = (): number => fail(XKB_RULES_ARE_MISSING);
  const verbs: readonly Verb[] = [
    { name: 'status', maxArguments: 1, isDefault: true, run: () => print([host.status()]) },
    { name: 'set-locale', minArguments: 2, maxArguments: null, run: ([, ...words]) => answered('issue method call', host.daemon.setLocale(words, askPassword)) },
    { name: 'list-locales', maxArguments: 1, run: () => print(host.locales) },
    { name: 'set-keymap', minArguments: 2, maxArguments: 3, run: ([, name]) => answered('set keymap', host.daemon.setKeymap(name, askPassword)) },
    { name: 'list-keymaps', maxArguments: 1, run: () => print(host.keymaps) },
    {
      name: 'set-x11-keymap', minArguments: 2, maxArguments: 5,
      run: ([, layout, model = '', variant = '', options = '']) => answered('set keymap', host.daemon.setX11Keyboard({ layout, model, variant, options }, askPassword)),
    },
    { name: 'list-x11-keymap-models', maxArguments: 1, run: listX11 },
    { name: 'list-x11-keymap-layouts', maxArguments: 1, run: listX11 },
    { name: 'list-x11-keymap-variants', maxArguments: 2, run: listX11 },
    { name: 'list-x11-keymap-options', maxArguments: 1, run: listX11 },
    { name: 'help', maxArguments: null, run: () => { emit(out, 'stdout', HELP); return 0; } },
  ];
  const resolution = resolveVerb(operands, verbs);
  if ('error' in resolution) return finish(fail(resolution.error));
  return finish(resolution.verb.run(operands));
}

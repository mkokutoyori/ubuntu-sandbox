import type { LinuxCommand } from '../LinuxCommand';
import type { LongOption } from '../Getopt';
import { instanceOf, templateNameOf, unitNamePathEscape, unitNamePathUnescape, withInstance } from '../../systemd/UnitInstance';
import { isUnitType, unitNameEscape, unitNameIsValid, unitNameMangle, unitNameUnescape } from '../../systemd/UnitName';
import { answersItself, readOptions, systemdToolCommand, ToolFailure, type SystemdToolDescription, type SystemdToolRun } from './SystemdTool';

const PROGRAM = 'systemd-escape';
const EINVAL = 'Invalid argument';

const LONG_OPTIONS: readonly LongOption[] = [
  { name: 'help', letter: 'h', takesArgument: false },
  { name: 'version', letter: '', takesArgument: false },
  { name: 'suffix', letter: '', takesArgument: true },
  { name: 'template', letter: '', takesArgument: true },
  { name: 'unescape', letter: 'u', takesArgument: false },
  { name: 'mangle', letter: 'm', takesArgument: false },
  { name: 'path', letter: 'p', takesArgument: false },
  { name: 'instance', letter: 'i', takesArgument: false },
];

const HELP = `${PROGRAM} [OPTIONS...] [NAME...]

Escape strings for usage in systemd unit names.

  -h --help               Show this help
     --version            Show package version
     --suffix=SUFFIX      Unit suffix to append to escaped strings
     --template=TEMPLATE  Insert strings as instance into template
     --instance           With --unescape, show just the instance part
  -u --unescape           Unescape strings
  -m --mangle             Mangle strings
  -p --path               When escaping/unescaping assume the string is a path

See the systemd-escape(1) man page for details.
`;

interface EscapeRequest {
  action: 'escape' | 'unescape' | 'mangle';
  suffix: string | null;
  template: string | null;
  asPath: boolean;
  instanceOnly: boolean;
}

function orFail<T>(value: T | null, message: string): T {
  if (value === null) throw new ToolFailure(message);
  return value;
}

function checkCombination({ action, suffix, template, asPath, instanceOnly }: EscapeRequest, names: readonly string[]): void {
  if (names.length === 0) throw new ToolFailure('Not enough arguments.');
  if (template !== null && suffix !== null) throw new ToolFailure('--suffix= and --template= may not be combined.');
  if ((template !== null || suffix !== null) && action === 'mangle') throw new ToolFailure('--suffix= and --template= are not compatible with --mangle.');
  if (suffix !== null && action === 'unescape') throw new ToolFailure('--suffix is not compatible with --unescape.');
  if (asPath && action === 'mangle') throw new ToolFailure('--path may not be combined with --mangle.');
  if (instanceOnly && action !== 'unescape') throw new ToolFailure('--instance must be used in conjunction with --unescape.');
  if (instanceOnly && template !== null) throw new ToolFailure('--instance may not be combined with --template.');
}

function escaped(name: string, { asPath, template, suffix }: EscapeRequest): string {
  const value = asPath ? orFail(unitNamePathEscape(name), `Failed to escape string: ${EINVAL}`) : unitNameEscape(name);
  if (template !== null) return orFail(withInstance(template, value), `Failed to replace instance: ${EINVAL}`);
  return suffix === null ? value : `${value}.${suffix}`;
}

function instancePart(name: string, template: string | null): string {
  const instance = orFail(instanceOf(name), `Failed to extract instance: ${EINVAL}`);
  if (instance === '') throw new ToolFailure(`Unit ${name} is missing the instance name.`);
  const own = orFail(templateNameOf(name), `Failed to extract template: ${EINVAL}`);
  if (template !== null && template !== own) throw new ToolFailure(`Unit ${name} template ${own} does not match specified template ${template}.`);
  return instance;
}

function unescaped(name: string, { asPath, template, instanceOnly }: EscapeRequest): string {
  const part = template !== null || instanceOnly ? instancePart(name, template) : name;
  return orFail(asPath ? unitNamePathUnescape(part) : unitNameUnescape(part), `Failed to unescape string: ${EINVAL}`);
}

function converted(name: string, request: EscapeRequest): string {
  if (request.action === 'escape') return escaped(name, request);
  if (request.action === 'unescape') return unescaped(name, request);
  return orFail(unitNameMangle(name, { glob: false, warn: false }).name, `Failed to mangle name: ${EINVAL}`);
}

function execute(run: SystemdToolRun, args: readonly string[]): number {
  const request: EscapeRequest = { action: 'escape', suffix: null, template: null, asPath: false, instanceOnly: false };
  const names: string[] = [];
  const invocation = readOptions(PROGRAM, args, 'hump', LONG_OPTIONS, ({ letter, long, argument = '' }) => {
    if (letter === 'u') request.action = 'unescape';
    else if (letter === 'm') request.action = 'mangle';
    else if (letter === 'p') request.asPath = true;
    else if (letter === 'i') request.instanceOnly = true;
    else if (long === 'suffix') {
      if (!isUnitType(argument)) throw new ToolFailure(`Invalid unit suffix type "${argument}".`);
      request.suffix = argument;
    } else {
      if (!unitNameIsValid(argument, { template: true })) throw new ToolFailure(`Template name ${argument} is not valid.`);
      request.template = argument;
    }
  }, (name) => { names.push(name); });
  if (answersItself(run, systemdEscape, invocation)) return 0;
  checkCombination(request, names);
  names.forEach((name, index) => run.print(`${index === 0 ? '' : ' '}${converted(name, request)}`));
  run.print('\n');
  return 0;
}

const systemdEscape: SystemdToolDescription = {
  name: PROGRAM, usage: `${PROGRAM} [OPTIONS...] [NAME...]`, summary: 'Escape strings for usage in systemd unit names', helpText: () => HELP, execute,
};

export const systemdEscapeCommand: LinuxCommand = systemdToolCommand(systemdEscape);

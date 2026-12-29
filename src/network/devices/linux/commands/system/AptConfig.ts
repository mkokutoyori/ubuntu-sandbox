import { errnoNumber, strerror } from '@/network/core/Errno';
import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { AptConfiguration, AptConfigurationError, readAptConfiguration } from '../../packages/AptConfiguration';
import { deriveAptSettings, type AptEnvironment } from '../../packages/AptDerivedSettings';
import { APT_BANNER, aptHelpText, readAptCommandLine, type AptProgramHelp } from '../../packages/AptProgram';

interface AptResult {
  readonly output: string;
  readonly stderr?: string;
  readonly exitCode: number;
}

const APT_CONFIG_HELP: AptProgramHelp = {
  usage: [
    'Usage: apt-config [options] command', '',
    'apt-config is an interface to the configuration settings used by',
    'all APT tools, mainly intended for debugging and shell scripting.',
  ],
  verbs: [
    { name: 'shell', help: 'get configuration values via shell evaluation' },
    { name: 'dump', help: 'show the active configuration setting' },
  ],
  manual: 'apt-config(8)', powers: null,
};

const APT_COLOUR_DEFAULTS: ReadonlyArray<readonly [name: string, value: string]> = [
  ['APT::Cache::Show::Version', '2'], ['APT::Cache::AllVersions', '0'], ['APT::Cache::ShowVirtuals', '1'], ['APT::Cache::Search::Version', '2'],
  ['APT::Cache::ShowDependencyType', '1'], ['APT::Cache::ShowVersion', '1'], ['APT::Get::Upgrade-Allow-New', '1'], ['APT::Cmd::Show-Update-Stats', '1'],
  ['DPkg::Progress-Fancy', '1'], ['APT::Keep-Downloaded-Packages', '0'], ['APT::Get::Update::InteractiveReleaseInfoChanges', '1'], ['APT::Cmd::Pattern-Only', '1'],
];

const APT_HELPER_HELP: AptProgramHelp = {
  usage: [
    'Usage: apt-helper [options] command',
    '       apt-helper [options] cat-file file ...',
    '       apt-helper [options] download-file uri target-path', '',
    'apt-helper bundles a variety of commands for shell scripts to use',
    'e.g. the same proxy configuration or acquire system as APT would.',
  ],
  verbs: [
    { name: 'download-file', help: 'download the given uri to the target-path' },
    { name: 'srv-lookup', help: 'lookup a SRV record (e.g. _http._tcp.ftp.debian.org)' },
    { name: 'cat-file', help: 'concatenate files, with automatic decompression' },
    { name: 'auto-detect-proxy', help: 'detect proxy using apt.conf' },
    { name: 'wait-online', help: 'wait for system to be online' },
    { name: 'drop-privs', help: 'drop privileges before running given command' },
    { name: 'analyze-pattern', help: 'analyse a pattern' },
  ],
  manual: null, powers: 'This APT helper has Super Meep Powers.',
};

const refused = (message: string): AptResult => ({ output: '', stderr: `E: ${message}`, exitCode: 100 });
const quoted = (value: string, bad: string): string => [...value]
  .map((character) => (bad.includes(character) || character === '%' || character <= ' ' && character !== ' ' || character > '~' ? `%${character.charCodeAt(0).toString(16).padStart(2, '0')}` : character)).join('');

function environmentOf(ctx: LinuxCommandContext): AptEnvironment {
  const variables = ctx.executor.environmentOfCommand();
  return { exists: (path) => ctx.executor.vfs.exists(path), variable: (name) => variables[name] };
}

function shellAssignments(configuration: AptConfiguration, operands: readonly string[]): AptResult {
  const lines: string[] = [];
  const answered = (exitCode: number, stderr?: string): AptResult => ({ output: lines.join('\n'), exitCode, ...(stderr === undefined ? {} : { stderr }) });
  for (let index = 0; index < operands.length; index += 2) {
    const name = operands[index + 1];
    if (name === undefined || name === '') return answered(100, 'E: Arguments not in pairs');
    const key = name.endsWith('/') ? `${name}d` : name;
    if (configuration.existsAny(key)) lines.push(`${operands[index]}='${configuration.findAny(key).replace(/'/g, `'\\''`)}'`);
  }
  return answered(0);
}

function dump(configuration: AptConfiguration, names: readonly string[]): AptResult {
  const showsEmpty = configuration.findBoolean('APT::Config::Dump::EmptyValue', true);
  const format = configuration.find('APT::Config::Dump::Format', '%F "%v";%n');
  const entries = names.length === 0 ? configuration.entries() : names.flatMap((name) => configuration.entries(name));
  const render = ({ name, value }: { name: string; value: string }): string => format.replace(/%(.)/g, (whole, type: string) => {
    const tag = name.slice(name.lastIndexOf('::') + (name.includes('::') ? 2 : 1));
    switch (type) {
      case 'f': return name;
      case 't': return tag;
      case 'v': return value;
      case 'F': return quoted(name, '="\n');
      case 'T': return quoted(tag, '="\n');
      case 'V': return quoted(value, '="\n');
      case 'n': return '\n';
      case 'N': return '\t';
      case '%': return '%';
      default: return whole;
    }
  });
  return { output: entries.filter((entry) => showsEmpty || entry.value !== '').map(render).join('').replace(/\n$/, ''), exitCode: 0 };
}

function configurationFor(ctx: LinuxCommandContext, program: string, args: readonly string[], settings: ReadonlyArray<readonly [string, string]>, files: readonly string[]): AptConfiguration {
  const { vfs } = ctx.executor;
  const configuration = readAptConfiguration(vfs);
  if (program === 'apt-config') {
    if (ctx.executor.environmentOfCommand().NO_COLOR === undefined) configuration.set('Binary::apt::APT::Color', '1');
    for (const [name, value] of APT_COLOUR_DEFAULTS) configuration.set(`Binary::apt::${name}`, value);
    configuration.set('Binary::apt::Dpkg::Lock::Timeout', ctx.outputPiped === true ? '120' : '-1');
  }
  configuration.set('Binary', program);
  for (const path of files) {
    const absolute = vfs.normalizePath(path, ctx.executor.getCwd());
    const text = vfs.readFile(absolute);
    if (text === null) {
      const errno = vfs.path(absolute).absenceErrno();
      throw new AptConfigurationError(`Opening configuration file ${path} - ifstream::ifstream (${errnoNumber(errno)}: ${strerror(errno)})`);
    }
    configuration.read({ path, text }, vfs);
  }
  for (const [name, value] of settings) configuration.set(name, value);
  configuration.set('CommandLine::AsString', [program, ...args].join(' '));
  return configuration;
}

function run(ctx: LinuxCommandContext, program: 'apt-config' | 'apt-helper', args: string[], help: AptProgramHelp, perform: (configuration: AptConfiguration, operands: string[]) => AptResult): AptResult {
  const line = readAptCommandLine(args);
  if (line.kind === 'refused') return refused(line.message);
  if (line.kind === 'version') return { output: APT_BANNER, exitCode: 0 };
  if (line.kind === 'help' || line.operands[0] === 'help') return { output: aptHelpText(help), exitCode: 0 };
  if (line.operands.length === 0) return { output: aptHelpText(help), exitCode: 1 };
  if (!help.verbs.some((verb) => verb.name === line.operands[0]) && line.operands[0] !== 'quote-string') return refused(`Invalid operation ${line.operands[0]}`);
  try {
    return perform(configurationFor(ctx, program, args, line.settings, line.files), line.operands);
  } catch (error) {
    if (error instanceof AptConfigurationError) return refused(error.message);
    throw error;
  }
}

function runAptConfig(ctx: LinuxCommandContext, args: string[]): AptResult {
  return run(ctx, 'apt-config', args, APT_CONFIG_HELP, (configuration, [verb, ...operands]) => {
    deriveAptSettings(configuration, environmentOf(ctx));
    return verb === 'shell' ? shellAssignments(configuration, operands) : dump(configuration, operands);
  });
}

function runAptHelper(ctx: LinuxCommandContext, args: string[]): AptResult {
  return run(ctx, 'apt-helper', args, APT_HELPER_HELP, (_configuration, [verb, ...operands]) => {
    if (verb === 'wait-online') return { output: '', exitCode: 0 };
    if (verb === 'quote-string') {
      return operands.length === 2 ? { output: quoted(operands[0], operands[1]), exitCode: 0 }
        : refused('Expect two arguments, a string to quote and a string of additional characters to quote');
    }
    return refused(`Invalid operation ${verb}`);
  });
}

export const aptConfigCommand: LinuxCommand = {
  name: 'apt-config',
  package: 'apt',
  needsNetworkContext: true,
  ownsHelpOption: true,
  manSection: 8,
  usage: 'apt-config [options] command',
  help: 'APT Configuration Query program.',
  run: (ctx, args) => runAptConfig(ctx, args).output,
  runWithStatusSync: (ctx, args) => runAptConfig(ctx, args),
};

export const aptHelperCommand: LinuxCommand = {
  name: 'apt-helper',
  package: 'apt',
  needsNetworkContext: true,
  ownsHelpOption: true,
  manSection: 8,
  usage: 'apt-helper [options] command',
  help: 'APT helper program.',
  run: (ctx, args) => runAptHelper(ctx, args).output,
  runWithStatusSync: (ctx, args) => runAptHelper(ctx, args),
};

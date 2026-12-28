import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { getoptDiagnostic, shortOptions, type LongOption } from '../Getopt';
import { commandFor, configurationLines, softdepOf } from '../../kernel/KmodConfig';
import { ModuleProbe, errorText, withCommandLineOptions, type FoundModule, type ProbeFailure, type ProbeFlags } from '../../kernel/ModuleProbe';
import { kmodUsage, type KmodProgram } from './KmodUsage';
import { lsmodCommand } from './Lsmod';

interface Outcome {
  readonly output: string;
  readonly stderr?: string;
  readonly exitCode: number;
}

const VERSION = 'kmod version 29\n+ZSTD +XZ -ZLIB +LIBCRYPTO -EXPERIMENTAL';

const LOG = { emergency: 0, critical: 2, error: 3, warning: 4, notice: 5 } as const;
const PRIORITY_NAMES: Readonly<Record<number, string>> = { [LOG.critical]: 'FATAL', [LOG.error]: 'ERROR', [LOG.warning]: 'WARNING' };

class ProgramExit extends Error {}

class Conversation {
  readonly printed: string[] = [];
  readonly complained: string[] = [];
  private syslog: string[] = [];

  constructor(private readonly program: string, private readonly ctx: LinuxCommandContext, public verbosity: number, public toSyslog = false) {}

  print(line: string): void {
    this.printed.push(line);
  }

  log(priority: number, message: string): void {
    if (priority > this.verbosity) return;
    const line = `${PRIORITY_NAMES[priority]}: ${message}`;
    if (this.toSyslog) this.syslog.push(line);
    else this.complained.push(`${this.program}: ${line}`);
    if (priority <= LOG.critical) throw new ProgramExit();
  }

  readonly fromLibrary = (site: string, message: string): void => this.log(LOG.error, `${site} ${message}`);

  end(succeeded: boolean): Outcome {
    for (const line of this.syslog) this.ctx.executor.logMgr.logService('kmod', this.program, line, 0);
    return {
      output: this.printed.join('\n'), exitCode: succeeded ? 0 : 1,
      ...(this.complained.length === 0 ? {} : { stderr: this.complained.join('\n') }),
    };
  }
}

function probeOn(ctx: LinuxCommandContext, said: Conversation, configurationPaths?: readonly string[], directory?: string): ModuleProbe {
  const { executor } = ctx;
  return new ModuleProbe({
    files: executor.vfs, table: executor.kernelModules, privileged: executor.userMgr.currentUid === 0,
    report: said.fromLibrary, configurationPaths, directory,
    runCommand: (command, module) => {
      const { output, stderr, exitCode } = executor.runInnerCommandSync(['env', `MODPROBE_MODULE=${module}`, 'sh', '-c', command]);
      if (output !== '') said.print(output.replace(/\n$/, ''));
      if (stderr) said.complained.push(stderr.replace(/\n$/, ''));
      return exitCode;
    },
  });
}

const flag = (name: string, letter = ''): LongOption => ({ name, letter, takesArgument: false });
const valued = (name: string, letter: string): LongOption => ({ name, letter, takesArgument: true });

const MODPROBE_LONG: readonly LongOption[] = [
  flag('all', 'a'), flag('remove', 'r'), flag('remove-dependencies'), flag('resolve-alias', 'R'), flag('first-time'), flag('ignore-install', 'i'),
  flag('ignore-remove', 'i'), flag('use-blacklist', 'b'), flag('force', 'f'), flag('force-modversion'), flag('force-vermagic'), flag('show-depends', 'D'),
  flag('showconfig', 'c'), flag('show-config', 'c'), flag('show-modversions'), flag('dump-modversions'), flag('show-exports'), flag('dry-run', 'n'),
  flag('show', 'n'), valued('config', 'C'), valued('dirname', 'd'), valued('set-version', 'S'), flag('syslog', 's'), flag('quiet', 'q'),
  flag('verbose', 'v'), flag('version', 'V'), flag('help', 'h'),
];

interface ModprobeRequest {
  readonly given: Set<string>;
  readonly names: string[];
  readonly configurationPaths: string[];
  root: string | null;
  release: string | null;
  verbosity: number;
}

function parseModprobe(args: readonly string[]): ModprobeRequest | Outcome {
  const request: ModprobeRequest = { given: new Set(), names: [], configurationPaths: [], root: null, release: null, verbosity: LOG.warning };
  for (const item of shortOptions(args, 'arRibfDcnC:d:S:sqvVh', MODPROBE_LONG)) {
    if (item.kind === 'operand') { request.names.push(item.value); continue; }
    if (item.kind !== 'option') return { output: '', stderr: getoptDiagnostic('modprobe', item), exitCode: 1 };
    const letter = item.letter === '' ? item.long ?? '' : item.letter;
    request.given.add(letter);
    if (letter === 'V') return { output: VERSION, exitCode: 0 };
    if (letter === 'h') return { output: kmodUsage('modprobe'), exitCode: 0 };
    if (letter === 'C') request.configurationPaths.push(item.argument ?? '');
    else if (letter === 'd') request.root = item.argument ?? '';
    else if (letter === 'S') request.release = item.argument ?? '';
    else if (letter === 'q') request.verbosity = LOG.emergency;
    else if (letter === 'v') request.verbosity++;
  }
  return request;
}

function joinedOptions(settings: readonly string[]): string {
  return settings.map((setting) => {
    const [, key, value] = /^([^=]*=)([\s\S]*)$/.exec(setting) ?? [];
    return value !== undefined && !/^["']/.test(value) && value.includes(' ') ? `${key}"${value}"` : setting;
  }).join(' ');
}

class Modprobe {
  private readonly shows: boolean;
  private readonly narrates: boolean;
  private readonly dryRun: boolean;
  private readonly plainPriority: number;

  constructor(private readonly request: ModprobeRequest, private readonly said: Conversation, private readonly probe: ModuleProbe) {
    const { given, verbosity } = request;
    this.shows = given.has('D');
    this.narrates = this.shows || verbosity > LOG.warning;
    this.dryRun = given.has('n') || given.has('D');
    this.plainPriority = given.has('a') ? LOG.warning : LOG.critical;
  }

  private complain(message: string): void {
    this.said.log(this.plainPriority, message);
  }

  run(): boolean {
    const { given, names } = this.request;
    if (given.has('c')) {
      for (const line of configurationLines(this.probe.config)) this.said.print(line);
      this.said.print('\n# End of configuration files. Dumping indexes now:\n');
      return true;
    }
    if (given.has('show-modversions') || given.has('dump-modversions') || given.has('show-exports')) {
      this.complain(`Module ${names[0]} not found.`);
      return false;
    }
    if (given.has('r')) return names.map((name) => this.remove(name)).every(Boolean);
    if (given.has('a')) return names.map((name) => this.insert(name, '')).every(Boolean);
    return this.insert(names[0], joinedOptions(names.slice(1)));
  }

  private insert(name: string, options: string): boolean {
    const { given } = this.request;
    const found = this.probe.lookup(name);
    if (found === null || found.length === 0) {
      this.complain(`Module ${name} not found in directory ${this.probe.directory}`);
      return false;
    }
    const flags: ProbeFlags = {
      ignoreCommands: given.has('i'), ignoreLoaded: this.shows, dryRun: this.dryRun, blacklistAliases: true, blacklist: given.has('b'), failOnLoaded: given.has('first-time'),
      ...(this.narrates ? { shown: (install, target, given) => this.said.print(`${install ? 'install' : 'insmod'} ${target} ${given}`) } : {}),
    };
    let succeeded = true;
    for (const module of found) {
      if (given.has('R')) { this.said.print(module.name); continue; }
      const failure = this.probe.insert(module, flags, options);
      succeeded = failure === null || failure === 'blacklisted';
      if (!succeeded) this.said.log(LOG.error, `could not insert '${module.name}': ${insertionError(failure as ProbeFailure)}`);
    }
    return succeeded;
  }

  private remove(name: string): boolean {
    const found = this.probe.lookup(name);
    if (found === null) return false;
    if (found.length === 0) this.complain(`Module ${name} not found.`);
    return found.length > 0 && found.every((module) => this.removeModule(module, true));
  }

  private removeModule({ name }: FoundModule, withDependencies: boolean): boolean {
    const { given } = this.request;
    const command = given.has('i') ? null : commandFor(this.probe.config.removeCommands, name);
    const softdep = given.has('i') ? null : softdepOf(this.probe.config, name);
    if (command === null && !this.probe.isLoaded(name)) {
      if (!given.has('first-time')) return true;
      this.complain(`Module ${name} is not in kernel.`);
      return false;
    }
    this.removeEach(softdep?.post ?? []);
    if (withDependencies && given.has('remove-dependencies') && !this.removeEach(this.probe.dependenciesOf(name))) return false;
    if (command === null && this.referencesTo(name) > 0) {
      this.complain(`Module ${name} is in use.`);
      return false;
    }
    if (!(command === null ? this.unload(name) : this.runRemoveCommand(command, name))) return false;
    this.removeEach(softdep?.pre ?? []);
    return true;
  }

  private removeEach(names: readonly string[]): boolean {
    return [...names].reverse().flatMap((typed) => this.probe.lookup(typed) ?? []).every((module) => this.removeModule(module, false));
  }

  private referencesTo(name: string): number {
    const { table } = this.probe.host;
    const module = table.get(name);
    return module === undefined ? 0 : table.referencesTo(module);
  }

  private unload(name: string): boolean {
    if (this.narrates) this.said.print(`rmmod ${name}`);
    if (this.dryRun) return true;
    const removed = this.probe.removeFromKernel(name) === null;
    for (const dependency of this.probe.host.table.describe(name)?.depends ?? []) {
      if (this.probe.isLoaded(dependency) && this.referencesTo(dependency) === 0) this.unload(dependency);
    }
    return removed;
  }

  private runRemoveCommand(command: string, name: string): boolean {
    const text = withCommandLineOptions(command, '');
    if (this.narrates) this.said.print(`remove ${text}`);
    if (this.dryRun || this.probe.host.runCommand(text, name) === 0) return true;
    this.complain(`Error running remove command for ${name}`);
    return false;
  }
}

function insertionError(failure: ProbeFailure): string {
  if (failure === 'EEXIST') return 'Module already in kernel';
  if (failure === 'ENOENT') return 'Unknown symbol in module, or unknown parameter (see dmesg)';
  return errorText(failure);
}

function concluded(said: Conversation, work: () => boolean): Outcome {
  try {
    return said.end(work());
  } catch (error) {
    if (error instanceof ProgramExit) return said.end(false);
    throw error;
  }
}

function modprobe(ctx: LinuxCommandContext, args: readonly string[]): Outcome {
  const request = parseModprobe(args);
  if ('exitCode' in request) return request;
  const said = new Conversation('modprobe', ctx, request.verbosity, request.given.has('s'));
  return concluded(said, () => {
    if (!request.given.has('c') && request.names.length === 0) {
      said.log(LOG.error, 'missing parameters. See -h.');
      return false;
    }
    const { root, release, configurationPaths } = request;
    const directory = root === null && release === null ? undefined : `${root ?? ''}/lib/modules/${release ?? ctx.executor.identity.kernel.release}`;
    return new Modprobe(request, said, probeOn(ctx, said, configurationPaths.length === 0 ? undefined : configurationPaths, directory)).run();
  });
}

const RMMOD_LONG: readonly LongOption[] = [flag('force', 'f'), flag('syslog', 's'), flag('verbose', 'v'), flag('version', 'V'), flag('help', 'h')];

interface PlainRequest {
  readonly letters: ReadonlySet<string>;
  readonly operands: readonly string[];
}

function parsePlain(program: KmodProgram, args: readonly string[], letters: string, long: readonly LongOption[]): PlainRequest | Outcome {
  const given = new Set<string>();
  const operands: string[] = [];
  for (const item of shortOptions(args, letters, long)) {
    if (item.kind === 'operand') { operands.push(item.value); continue; }
    if (item.kind !== 'option') return { output: '', stderr: getoptDiagnostic(program, item), exitCode: 1 };
    if (item.letter === 'h') return { output: kmodUsage(program), exitCode: 0 };
    if (item.letter === 'V') return { output: VERSION, exitCode: 0 };
    given.add(item.letter);
  }
  return { letters: given, operands };
}

const moduleNamed = (path: string): string => (path.split('/').pop() ?? '').split('.')[0].replace(/-/g, '_');

function rmmod(ctx: LinuxCommandContext, args: readonly string[]): Outcome {
  const request = parsePlain('rmmod', args, 'fsvVwh', RMMOD_LONG);
  if ('exitCode' in request) return request;
  const said = new Conversation('rmmod', ctx, request.letters.has('v') ? LOG.warning : LOG.error, request.letters.has('s'));
  return concluded(said, () => {
    if (request.operands.length === 0) {
      said.log(LOG.error, 'missing module name.');
      return false;
    }
    const probe = probeOn(ctx, said, []);
    const { vfs, kernelModules: table } = ctx.executor;
    const unload = (typed: string): boolean => {
      const name = vfs.exists(vfs.normalizePath(typed, ctx.executor.getCwd())) ? moduleNamed(typed) : typed.replace(/-/g, '_');
      const module = table.get(name);
      if (!request.letters.has('f')) {
        if (module === undefined) { said.log(LOG.error, `Module ${name} is not currently loaded`); return false; }
        if (module.usedBy.length > 0) { said.log(LOG.error, `Module ${name} is in use by: ${module.usedBy.join(' ')}`); return false; }
        if (table.referencesTo(module) > 0) { said.log(LOG.error, `Module ${name} is in use`); return false; }
      }
      const failure = probe.removeFromKernel(name);
      if (failure !== null) said.log(LOG.error, `could not remove module ${typed}: ${errorText(failure)}`);
      return failure === null;
    };
    return request.operands.map(unload).every(Boolean);
  });
}

function insmod(ctx: LinuxCommandContext, args: readonly string[]): Outcome {
  const request = parsePlain('insmod', args, 'psfVh', [flag('version', 'V'), flag('help', 'h')]);
  if ('exitCode' in request) return request;
  const said = new Conversation('insmod', ctx, LOG.error);
  return concluded(said, () => {
    const [filename, ...settings] = request.operands;
    const refused = (message: string): boolean => { said.log(LOG.error, message); return false; };
    if (filename === undefined) return refused('missing filename.');
    if (filename === '-') return refused('this tool does not support loading from stdin!');
    const { vfs, kernelModules: table, identity } = ctx.executor;
    const path = vfs.realpath(vfs.normalizePath(filename, ctx.executor.getCwd()));
    if (path === null || !vfs.exists(path)) return refused(`could not load module ${filename}: ${vfs.absenceOf(vfs.normalizePath(filename, ctx.executor.getCwd()))}`);
    const module = table.describe(moduleNamed(path));
    if (module === undefined || path.replace(/^\/usr/, '') !== table.filenameOf(module)) return refused(`could not insert module ${filename}: Invalid module format`);
    const missing = module.depends.filter((name) => !table.has(name));
    if (missing.length > 0) return refused(`could not insert module ${filename}: Unknown symbol in module`);
    const failure = probeOn(ctx, said, []).insertModule(module.name, settings.join(' '));
    if (failure === null) return true;
    return refused(`could not insert module ${filename}: ${failure === 'EINVAL' ? 'Invalid parameters' : errorText(failure)}`);
  });
}

const KMOD_HELP = [
  'kmod - Manage kernel modules: list, load, unload, etc', 'Usage:', '\tkmod [options] command [command_options]', '', 'Options:',
  '\t-V, --version     show version', '\t-h, --help        show this help', '', 'Commands:', '  help         Show help message',
  '  list         list currently loaded modules',
  '  static-nodes outputs the static-node information installed with the currently running kernel', '',
  'kmod also handles gracefully if called from following symlinks:', '  lsmod        compat lsmod command', '  rmmod        compat rmmod command',
  '  insmod       compat insmod command', '  modinfo      compat modinfo command', '  modprobe     compat modprobe command',
  '  depmod       compat depmod command',
].join('\n');

function kmod(ctx: LinuxCommandContext, args: readonly string[]): Outcome {
  let command: string | null = null;
  for (const item of shortOptions(args, '+hV', [flag('help', 'h'), flag('version', 'V')])) {
    if (item.kind === 'operand') { command = item.value; break; }
    if (item.kind !== 'option') return { output: '', stderr: getoptDiagnostic('kmod', item), exitCode: 1 };
    return { output: item.letter === 'V' ? VERSION : KMOD_HELP, exitCode: 0 };
  }
  if (command === 'help') return { output: KMOD_HELP, exitCode: 0 };
  if (command === 'list') return { output: lsmodCommand.run(ctx, []) as string, exitCode: 0 };
  return { output: KMOD_HELP, stderr: command === null ? 'missing command' : `invalid command '${command}'`, exitCode: 1 };
}

const kmodProgram = (name: string, usage: string, help: string, work: (ctx: LinuxCommandContext, args: readonly string[]) => Outcome): LinuxCommand => ({
  name, usage, help, manSection: 8, needsNetworkContext: true, ownsHelpOption: true, binaryPath: name === 'kmod' ? '/usr/bin/kmod' : `/usr/sbin/${name}`,
  run: (ctx, args) => work(ctx, args).output,
  runWithStatusSync: work,
});

export const modprobeCommand = kmodProgram('modprobe', 'modprobe [options] [-i] [-b] modulename', 'Add and remove modules from the Linux Kernel.', modprobe);
export const rmmodCommand = kmodProgram('rmmod', 'rmmod [options] modulename ...', 'Simple program to remove a module from the Linux Kernel.', rmmod);
export const insmodCommand = kmodProgram('insmod', 'insmod [options] filename [args]', 'Simple program to insert a module into the Linux Kernel.', insmod);
export const kmodCommand = kmodProgram('kmod', 'kmod [options] command [command_options]', 'Program to manage Linux Kernel modules.', kmod);

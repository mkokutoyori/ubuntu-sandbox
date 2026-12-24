import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { getoptDiagnostic, shortOptions, type LongOption } from '../Getopt';
import { discoverDropIns } from '../../systemd/ConfigFiles';
import { expandSpecifiers } from '../../systemd/UnitSpecifiers';
import { systemdVersionText } from '../../systemd/SystemdVersion';
import { TmpfilesConfig } from '../../tmpfiles/TmpfilesConfig';
import { OPERATION_CLEAN, OPERATION_CREATE, OPERATION_REMOVE, TmpfilesRun } from '../../tmpfiles/TmpfilesRun';

const PROGRAM = 'systemd-tmpfiles';
const EX_DATAERR = 65;
const EX_CANTCREAT = 73;
const CONFIGURATION_DIRECTORIES = ['/etc/tmpfiles.d', '/run/tmpfiles.d', '/usr/local/lib/tmpfiles.d', '/usr/lib/tmpfiles.d'];
const VIRTUAL_PREFIXES = ['/dev', '/proc', '/run', '/sys'];

const HELP = [
  `${PROGRAM} [OPTIONS...] [CONFIGURATION FILE...]`,
  '',
  'Creates, deletes and cleans up volatile and temporary files and directories.',
  '',
  '  -h --help                 Show this help',
  '     --user                 Execute user configuration',
  '     --version              Show package version',
  '     --cat-config           Show configuration files',
  '     --create               Create marked files/directories',
  '     --clean                Clean up marked directories',
  '     --remove               Remove marked files/directories',
  '     --boot                 Execute actions only safe at boot',
  '     --prefix=PATH          Only apply rules with the specified prefix',
  '     --exclude-prefix=PATH  Ignore rules with the specified prefix',
  '  -E                        Ignore rules prefixed with /dev, /proc, /run, /sys',
  '     --root=PATH            Operate on an alternate filesystem root',
  '     --image=PATH           Operate on disk image as filesystem root',
  '     --replace=PATH         Treat arguments as replacement for PATH',
  '     --no-pager             Do not pipe output into a pager',
  '',
  'See the systemd-tmpfiles(8) man page for details.',
].join('\n');

const option = (name: string, takesArgument = false): LongOption => ({ name, letter: '', takesArgument });

const LONG_OPTIONS: readonly LongOption[] = [
  { name: 'help', letter: 'h', takesArgument: false }, option('user'), option('version'), option('cat-config'), option('create'), option('clean'),
  option('remove'), option('boot'), option('prefix', true), option('exclude-prefix', true), option('root', true), option('image', true),
  option('replace', true), option('no-pager'),
];

const OPERATIONS: Readonly<Record<string, number>> = { create: OPERATION_CREATE, clean: OPERATION_CLEAN, remove: OPERATION_REMOVE };

interface Request {
  operations: number;
  boot: boolean;
  catConfig: boolean;
  user: boolean;
  replace: string | null;
  readonly includePrefixes: string[];
  readonly excludePrefixes: string[];
  readonly files: string[];
}

interface Result {
  readonly output: string;
  readonly stderr?: string;
  readonly exitCode: number;
}

const refused = (message: string): Result => ({ output: '', stderr: message, exitCode: 1 });

function parseRequest(args: readonly string[]): Request | Result {
  const request: Request = { operations: 0, boot: false, catConfig: false, user: false, replace: null, includePrefixes: [], excludePrefixes: [], files: [] };
  for (const item of shortOptions(args, 'hE', LONG_OPTIONS)) {
    if (item.kind === 'operand') { request.files.push(item.value); continue; }
    if (item.kind !== 'option') return refused(getoptDiagnostic(PROGRAM, item));
    const name = item.long ?? item.letter;
    const value = item.argument ?? '';
    if (name in OPERATIONS) { request.operations |= OPERATIONS[name]; continue; }
    switch (name) {
      case 'h':
      case 'help': return { output: HELP, exitCode: 0 };
      case 'version': return { output: systemdVersionText().replace(/\n$/, ''), exitCode: 0 };
      case 'cat-config': request.catConfig = true; break;
      case 'user': request.user = true; break;
      case 'boot': request.boot = true; break;
      case 'prefix': request.includePrefixes.push(value); break;
      case 'exclude-prefix': request.excludePrefixes.push(value); break;
      case 'E': request.excludePrefixes.push(...VIRTUAL_PREFIXES); break;
      case 'replace':
        if (!value.startsWith('/') || !value.endsWith('.conf')) return refused('The argument to --replace= must an absolute path to a config file');
        request.replace = value;
        break;
      case 'root':
      case 'image': return refused(`Failed to open directory ${value}: Operation not supported`);
    }
  }
  if (request.operations === 0 && !request.catConfig) return refused('You need to specify at least one of --clean, --create or --remove.');
  if (request.replace !== null && request.catConfig) return refused('Option --replace= is not supported with --cat-config');
  if (request.replace !== null && request.files.length === 0) return refused('When --replace= is given, some configuration items must be specified');
  return request;
}

function configurationDirectories(ctx: LinuxCommandContext, request: Request): string[] {
  if (!request.user) return CONFIGURATION_DIRECTORIES;
  const home = ctx.executor.environmentOfCommand().HOME ?? '/root';
  return [`${home}/.config/user-tmpfiles.d`, `/run/user/${ctx.executor.userMgr.currentUid}/user-tmpfiles.d`, `${home}/.local/share/user-tmpfiles.d`, '/usr/share/user-tmpfiles.d'];
}

function catConfiguration(ctx: LinuxCommandContext, paths: readonly string[]): Result {
  const { vfs } = ctx.executor;
  return { output: paths.map((path) => `# ${path}\n${vfs.readFile(path) ?? ''}`).join('\n').replace(/\n$/, ''), exitCode: 0 };
}

function runTmpfiles(ctx: LinuxCommandContext, args: string[]): Result {
  const request = parseRequest(args);
  if (!('operations' in request)) return request;
  const { executor } = ctx;
  const { vfs, userMgr } = executor;
  const directories = configurationDirectories(ctx, request);
  const discovered = discoverDropIns(vfs, directories).map(({ path }) => path);
  if (request.catConfig) return catConfiguration(ctx, discovered);
  const reported: string[] = [];
  const report = (line: string): void => { reported.push(line); };
  const numeric = (name: string): number | null => (/^\d+$/.test(name) ? Number(name) : null);
  const config = new TmpfilesConfig({
    readFile: (path) => vfs.readFile(path),
    uidOf: (name) => numeric(name) ?? userMgr.getUser(name)?.uid ?? null,
    gidOf: (name) => numeric(name) ?? userMgr.getGroup(name)?.gid ?? null,
    specifiers: (text) => expandSpecifiers(text, '', executor.serviceMgr.specifierHost()) ?? text,
    boot: request.boot, includePrefixes: request.includePrefixes, excludePrefixes: request.excludePrefixes, report,
  });
  const readArguments = (): string | null => {
    for (const typed of request.files) {
      const path = [vfs.normalizePath(typed, executor.getCwd()), ...directories.map((directory) => `${directory}/${typed}`)].find((candidate) => vfs.exists(candidate));
      if (path === undefined) return `Failed to open '${typed}': No such file or directory`;
      config.read(path, vfs.readFile(path) ?? '');
    }
    return null;
  };
  const failure = request.files.length > 0 && request.replace === null ? readArguments() : null;
  if (failure !== null) return refused(failure);
  if (request.files.length === 0 || request.replace !== null) {
    const paths = request.replace === null || discovered.includes(request.replace) ? discovered : [...discovered, request.replace].sort((a, b) => (a.split('/').pop()! < b.split('/').pop()! ? -1 : 1));
    for (const path of paths) {
      if (path !== request.replace) { config.read(path, vfs.readFile(path) ?? ''); continue; }
      const missing = readArguments();
      if (missing !== null) return refused(missing);
    }
  }
  const run = new TmpfilesRun(config, {
    vfs, report,
    nowMs: () => executor.simulatedDate().getTime(),
    isMountPoint: (path) => executor.mountTable.has(path),
    socketAlive: (path) => executor.localDatagramSockets.rows().some((row) => row.path === path),
    run: (argv) => executor.runAsUserSync('root', () => executor.runInnerCommandSync([...argv])),
  });
  run.perform(request.operations);
  const exitCode = config.invalid ? EX_DATAERR : run.failed ? EX_CANTCREAT : 0;
  return { output: '', exitCode, ...(reported.length === 0 ? {} : { stderr: reported.join('\n') }) };
}

export const systemdTmpfilesCommand: LinuxCommand = {
  name: PROGRAM,
  package: 'systemd',
  binaryPath: '/bin/systemd-tmpfiles',
  needsNetworkContext: true,
  ownsHelpOption: true,
  manSection: 8,
  usage: `${PROGRAM} [OPTIONS...] [CONFIGURATION FILE...]`,
  help: 'Creates, deletes and cleans up volatile and temporary files and directories.',
  run: (ctx, args) => runTmpfiles(ctx, args).output,
  runWithStatusSync: (ctx, args) => runTmpfiles(ctx, args),
};

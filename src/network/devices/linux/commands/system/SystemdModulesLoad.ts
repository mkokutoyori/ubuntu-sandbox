import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { discoverDropIns } from '../../systemd/ConfigFiles';
import { ModuleProbe, errorText } from '../../kernel/ModuleProbe';
import { IS_DIRECTORY, assignedLines, configurationDirectories, parseProgram, reportedResult, searchedFile, type ProgramResult } from './SystemdProgram';

const PROGRAM = 'systemd-modules-load';
const DIRECTORIES = configurationDirectories('modules-load.d');

const HELP = [
  `${PROGRAM} [OPTIONS...] [CONFIGURATION FILE...]`, '', 'Loads statically configured kernel modules.', '',
  '  -h --help             Show this help', '     --version          Show package version', '',
  'See the systemd-modules-load.service(8) man page for details.',
].join('\n');

function commandLineModules(commandLine: string): string[] {
  return commandLine.trim().split(/\s+/).flatMap((word) => /^(?:rd\.)?modules[-_]load=(.+)$/.exec(word)?.[1].split(',').filter(Boolean) ?? []);
}

class ConfiguredModules {
  readonly reported: string[] = [];
  failed = false;

  constructor(private readonly probe: ModuleProbe) {}

  load(typed: string): void {
    const found = this.probe.lookup(typed);
    if (found === null) {
      this.reported.push(`Failed to look up module alias '${typed}': Invalid argument`);
      this.failed = true;
      return;
    }
    if (found.length === 0) this.reported.push(`Failed to find module '${typed}'`);
    for (const module of found) {
      if (this.probe.isLoaded(module.name)) continue;
      const outcome = this.probe.insert(module, { blacklist: true });
      if (outcome === null) this.reported.push(`Inserted module '${module.name}'`);
      else if (outcome === 'blacklisted') this.reported.push(`Module '${module.name}' is deny-listed`);
      else {
        this.reported.push(`Failed to insert module '${module.name}': ${errorText(outcome)}`);
        if (outcome !== 'ENOENT') this.failed = true;
      }
    }
  }
}

function loadConfiguredModules({ executor }: LinuxCommandContext, args: readonly string[]): ProgramResult {
  const { vfs } = executor;
  const request = parseProgram(PROGRAM, HELP, args, []);
  if ('exitCode' in request) return request;
  const modules = new ConfiguredModules(new ModuleProbe({
    files: vfs, table: executor.kernelModules, privileged: executor.userMgr.currentUid === 0, report: () => undefined,
    runCommand: (command, module) => executor.runInnerCommandSync(['env', `MODPROBE_MODULE=${module}`, 'sh', '-c', command]).exitCode,
  }));
  if (request.files.length === 0) commandLineModules(vfs.readFile('/proc/cmdline') ?? '').forEach((module) => modules.load(module));
  for (const typed of request.files.length === 0 ? discoverDropIns(vfs, DIRECTORIES).map(({ path }) => path) : request.files) {
    const found = searchedFile(vfs, typed, DIRECTORIES);
    if ('path' in found) assignedLines(vfs.readFile(found.path) ?? '').forEach(({ line }) => modules.load(line));
    else if (request.files.length > 0) {
      modules.reported.push(found.failure === IS_DIRECTORY ? `Failed to read file '${typed}': ${found.failure}` : `Failed to open ${typed}: ${found.failure}`);
      modules.failed = true;
    }
  }
  return reportedResult('', modules.reported, modules.failed);
}

export const systemdModulesLoadCommand: LinuxCommand = {
  name: PROGRAM,
  package: 'systemd',
  binaryPath: '/lib/systemd/systemd-modules-load',
  needsNetworkContext: true,
  ownsHelpOption: true,
  manSection: 8,
  usage: `${PROGRAM} [OPTIONS...] [CONFIGURATION FILE...]`,
  help: 'Load kernel modules at boot.',
  run: (ctx, args) => loadConfiguredModules(ctx, args).output,
  runWithStatusSync: loadConfiguredModules,
};

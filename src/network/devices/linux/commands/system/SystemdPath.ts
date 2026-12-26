import type { LongOption } from '../Getopt';
import type { LinuxCommand } from '../LinuxCommand';
import { lookupPath, wellKnownPaths, type PathLookupHost } from '../../systemd/WellKnownPaths';
import { answersItself, readOptions, systemdToolCommand, type SystemdToolDescription, type SystemdToolRun } from './SystemdTool';

const PROGRAM = 'systemd-path';
const NOTHING_CONFIGURED = 'No such device or address';

const LONG_OPTIONS: readonly LongOption[] = [
  { name: 'help', letter: 'h', takesArgument: false },
  { name: 'version', letter: '', takesArgument: false },
  { name: 'suffix', letter: '', takesArgument: true },
];

const HELP = `${PROGRAM} [OPTIONS...] [NAME...]

Show system and user paths.

  -h --help             Show this help
     --version          Show package version
     --suffix=SUFFIX    Suffix to append to paths

See the systemd-path(1) man page for details.
`;

function hostOf({ ctx: { executor } }: SystemdToolRun): PathLookupHost {
  const environment = executor.commandEnvironment();
  return {
    environment, machine: executor.identity.kernel.machine,
    home: environment.HOME?.startsWith('/') === true ? environment.HOME : executor.homeDirectoryOf(executor.userMgr.currentUser),
    isDirectory: (path) => executor.vfs.getType(path) === 'directory',
  };
}

function execute(run: SystemdToolRun, args: readonly string[]): number {
  let suffix: string | null = null;
  const names: string[] = [];
  const invocation = readOptions(PROGRAM, args, 'h', LONG_OPTIONS, ({ argument = '' }) => { suffix = argument; }, (name) => { names.push(name); });
  if (answersItself(run, systemdPath, invocation)) return 0;
  const host = hostOf(run);
  const known = wellKnownPaths((path) => run.ctx.executor.vfs.readFile(path));
  if (names.length === 0) {
    for (const entry of known) {
      const path = lookupPath(entry, host, suffix);
      if (path !== null) run.print(`${entry.name}: ${path}\n`);
    }
    return 0;
  }
  let status = 0;
  for (const name of names) {
    const entry = known.find((candidate) => candidate.name === name);
    const path = entry === undefined ? null : lookupPath(entry, host, suffix);
    if (path !== null) run.print(`${path}\n`);
    else {
      run.complain(entry === undefined ? `Path ${name} not known.` : `Failed to query ${name}: ${NOTHING_CONFIGURED}`);
      status = 1;
    }
  }
  return status;
}

const systemdPath: SystemdToolDescription = {
  name: PROGRAM, usage: `${PROGRAM} [OPTIONS...] [NAME...]`, summary: 'List and query system and user paths', helpText: () => HELP, execute,
};

export const systemdPathCommand: LinuxCommand = systemdToolCommand(systemdPath);

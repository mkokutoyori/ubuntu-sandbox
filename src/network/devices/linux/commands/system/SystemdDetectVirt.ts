import type { LinuxCommand } from '../LinuxCommand';
import type { LongOption } from '../Getopt';
import { isContainerTechnology, isVmTechnology, NO_VIRTUALIZATION, VIRTUALIZATION_KINDS } from '../../systemd/VirtualizationKinds';
import { answersItself, readOptions, systemdToolCommand, ToolFailure, type SystemdToolDescription, type SystemdToolRun } from './SystemdTool';

const PROGRAM = 'systemd-detect-virt';

const LONG_OPTIONS: readonly LongOption[] = [
  { name: 'help', letter: 'h', takesArgument: false },
  { name: 'version', letter: '', takesArgument: false },
  { name: 'container', letter: 'c', takesArgument: false },
  { name: 'vm', letter: 'v', takesArgument: false },
  { name: 'chroot', letter: 'r', takesArgument: false },
  { name: 'private-users', letter: '', takesArgument: false },
  { name: 'quiet', letter: 'q', takesArgument: false },
  { name: 'list', letter: '', takesArgument: false },
];

const HELP = `${PROGRAM} [OPTIONS...]

Detect execution in a virtualized environment.

  -h --help             Show this help
     --version          Show package version
  -c --container        Only detect whether we are run in a container
  -v --vm               Only detect whether we are run in a VM
  -r --chroot           Detect whether we are run in a chroot() environment
     --private-users    Only detect whether we are running in a user namespace
  -q --quiet            Don't output anything, just set return value
     --list             List all known and detectable types of virtualization

See the systemd-detect-virt(1) man page for details.
`;

type Mode = 'any' | 'vm' | 'container' | 'chroot' | 'private-users';

const IDENTITY_UID_MAP = /^\s*0\s+0\s+4294967295\s*$/;

function detected(mode: Mode, technology: string): string {
  const wanted = mode === 'vm' ? isVmTechnology(technology) : mode === 'container' ? isContainerTechnology(technology) : true;
  return wanted && technology !== '' ? technology : NO_VIRTUALIZATION;
}

function inPrivateUserNamespace(run: SystemdToolRun): boolean {
  const map = run.ctx.executor.vfs.readFile('/proc/self/uid_map');
  return map !== null && !IDENTITY_UID_MAP.test(map);
}

function execute(run: SystemdToolRun, args: readonly string[]): number {
  let mode: Mode = 'any';
  let quiet = false;
  let listing = false;
  const operands: string[] = [];
  const invocation = readOptions(PROGRAM, args, 'hqcvr', LONG_OPTIONS, ({ letter, long }) => {
    if (letter === 'q') quiet = true;
    else if (letter === 'c') mode = 'container';
    else if (letter === 'v') mode = 'vm';
    else if (letter === 'r') mode = 'chroot';
    else if (long === 'private-users') mode = 'private-users';
    else listing = true;
  }, (word) => { operands.push(word); });
  if (answersItself(run, systemdDetectVirt, invocation)) return 0;
  if (listing) {
    run.print(`${VIRTUALIZATION_KINDS.join('\n')}\n`);
    return 0;
  }
  if (operands.length > 0) throw new ToolFailure(`${PROGRAM} takes no arguments.`);
  if ((mode as Mode) === 'chroot') return 1;
  if ((mode as Mode) === 'private-users') return inPrivateUserNamespace(run) ? 0 : 1;
  const technology = detected(mode, run.ctx.executor.identity.virtualization);
  if (!quiet) run.print(`${technology}\n`);
  return technology === NO_VIRTUALIZATION ? 1 : 0;
}

const systemdDetectVirt: SystemdToolDescription = {
  name: PROGRAM, usage: `${PROGRAM} [OPTIONS...]`, summary: 'Detect execution in a virtualized environment', helpText: () => HELP, execute,
};

export const systemdDetectVirtCommand: LinuxCommand = systemdToolCommand(systemdDetectVirt);

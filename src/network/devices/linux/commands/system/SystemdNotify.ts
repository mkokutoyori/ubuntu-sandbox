import { strerror } from '@/network/core/Errno';
import type { LinuxCommand } from '../LinuxCommand';
import type { LongOption } from '../Getopt';
import type { SystemdPalette } from '../../systemd/SystemdColors';
import { answersItself, readOptions, systemdToolCommand, ToolFailure, type SystemdToolDescription, type SystemdToolRun } from './SystemdTool';

const PROGRAM = 'systemd-notify';

const LONG_OPTIONS: readonly LongOption[] = [
  { name: 'help', letter: 'h', takesArgument: false },
  { name: 'version', letter: '', takesArgument: false },
  { name: 'ready', letter: '', takesArgument: false },
  { name: 'pid', letter: '', takesArgument: false, optionalArgument: true },
  { name: 'status', letter: '', takesArgument: true },
  { name: 'booted', letter: '', takesArgument: false },
  { name: 'uid', letter: '', takesArgument: true },
  { name: 'no-block', letter: '', takesArgument: false },
];

const helpText = ({ highlight, normal }: SystemdPalette): string => `${PROGRAM} [OPTIONS...] [VARIABLE=VALUE...]

${highlight}Notify the init system about service status updates.${normal}

  -h --help            Show this help
     --version         Show package version
     --ready           Inform the init system about service start-up completion
     --pid[=PID]       Set main PID of daemon
     --uid=USER        Set user to send from
     --status=TEXT     Set status text
     --booted          Check if the system was booted up with systemd
     --no-block        Do not wait until operation finished

See the systemd-notify(1) man page for details.
`;

const VALID_PID = /^[1-9]\d*$/;
const WHOLE_NUMBER = /^\d+$/;

interface Processes {
  readonly own: number;
  readonly parent: number;
}

function mainPidOf(wanted: string, { own, parent }: Processes): number {
  if (wanted === '' || wanted === 'auto') return parent <= 1 ? own : parent;
  if (wanted === 'parent') return parent;
  if (wanted === 'self') return own;
  if (!VALID_PID.test(wanted)) throw new ToolFailure(`Failed to parse PID ${wanted}.`);
  return Number(wanted);
}

function senderUid({ ctx }: SystemdToolRun, wanted: string): number {
  const account = ctx.executor.userMgr.getUser(wanted);
  if (account !== undefined) return account.uid;
  if (WHOLE_NUMBER.test(wanted)) return Number(wanted);
  throw new ToolFailure(`Can't resolve user ${wanted}: ${strerror('EINVAL')}`);
}

const mergedByName = (assignments: readonly string[]): string[] => {
  const byName = new Map(assignments.map((assignment) => [assignment.split('=', 1)[0], assignment]));
  return [...byName.values()];
};

function execute(run: SystemdToolRun, args: readonly string[]): number {
  const { executor } = run.ctx;
  const parent = executor.currentBashPid();
  const current = executor.currentPid();
  const processes: Processes = { own: current, parent };
  const said: string[] = [];
  const operands: string[] = [];
  let status: string | null = null;
  let ready = false;
  let booted = false;
  let mainPid = 0;
  let uid = executor.userMgr.currentUid;
  const invocation = readOptions(PROGRAM, args, 'h', LONG_OPTIONS, ({ long, argument }) => {
    if (long === 'ready') ready = true;
    else if (long === 'pid') mainPid = mainPidOf(argument ?? '', processes);
    else if (long === 'status') status = argument ?? '';
    else if (long === 'booted') booted = true;
    else if (long === 'uid') uid = senderUid(run, argument ?? '');
  }, (word) => { operands.push(word); });
  if (answersItself(run, systemdNotify, invocation)) return 0;
  if (operands.length === 0 && !ready && status === null && mainPid === 0 && !booted) {
    run.print(helpText(run.palette));
    return 1;
  }
  if (booted) return 0;
  if (ready) said.push('READY=1');
  if (status !== null) said.push(`STATUS=${status as string}`);
  if (mainPid > 0) said.push(`MAINPID=${mainPid}`);
  const tags = mergedByName([...said, ...operands]);
  if (tags.length === 0) return 0;
  if ((executor.commandEnvironment().NOTIFY_SOCKET ?? '') === '') throw new ToolFailure('No status data could be sent: $NOTIFY_SOCKET was not set');
  executor.serviceMgr.notified({ pid: mainPid > 0 ? mainPid : parent, uid }, tags);
  return 0;
}

const systemdNotify: SystemdToolDescription = {
  name: PROGRAM, usage: `${PROGRAM} [OPTIONS...] [VARIABLE=VALUE...]`, summary: 'Notify service manager about start-up completion and other daemon status changes', helpText, execute,
};

export const systemdNotifyCommand: LinuxCommand = systemdToolCommand(systemdNotify);

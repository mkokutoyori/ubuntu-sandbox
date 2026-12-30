import type { LinuxProcess } from '../LinuxProcess';
import { flagOption, helpTail, HELP_AND_VERSION, ProcessTool, valuedOption, type ProcessToolHost, type ToolOutcome } from './ProcessTool';
import { PRIORITY_RANGES, setScheduler, type SchedulingPolicy } from './SchedulingCalls';

const LONG_OPTIONS = [
  flagOption('all-tasks', 'a'), flagOption('batch', 'b'), flagOption('deadline', 'd'), flagOption('fifo', 'f'), flagOption('idle', 'i'),
  flagOption('pid', 'p'), flagOption('max', 'm'), flagOption('other', 'o'), flagOption('rr', 'r'),
  valuedOption('sched-runtime', 'T'), valuedOption('sched-period', 'P'), valuedOption('sched-deadline', 'D'),
  flagOption('reset-on-fork', 'R'), flagOption('verbose', 'v'), ...HELP_AND_VERSION,
];

const POLICIES: Readonly<Record<string, SchedulingPolicy>> = {
  b: 'SCHED_BATCH', d: 'SCHED_DEADLINE', f: 'SCHED_FIFO', i: 'SCHED_IDLE', o: 'SCHED_OTHER', r: 'SCHED_RR',
};

const USAGE = `Show or change the real-time scheduling attributes of a process.

Set policy:
 chrt [options] <priority> <command> [<arg>...]
 chrt [options] --pid <priority> <pid>

Get policy:
 chrt [options] -p <pid>

Policy options:
 -b, --batch          set policy to SCHED_BATCH
 -d, --deadline       set policy to SCHED_DEADLINE
 -f, --fifo           set policy to SCHED_FIFO
 -i, --idle           set policy to SCHED_IDLE
 -o, --other          set policy to SCHED_OTHER
 -r, --rr             set policy to SCHED_RR (default)

Scheduling options:
 -R, --reset-on-fork       set reset-on-fork flag
 -T, --sched-runtime <ns>  runtime parameter for DEADLINE
 -P, --sched-period <ns>   period parameter for DEADLINE
 -D, --sched-deadline <ns> deadline parameter for DEADLINE

Other options:
 -a, --all-tasks      operate on all the tasks (threads) for a given pid
 -m, --max            show min and max valid priorities
 -p, --pid            operate on existing given pid
 -v, --verbose        display status information

${helpTail(22, 'chrt(1)')}`;

function show(tool: ProcessTool, process: LinuxProcess | undefined, pid: number, altered: boolean): void {
  if (process === undefined) return tool.err(`failed to get pid ${pid}'s policy`, 'ESRCH');
  const age = altered ? 'new' : 'current';
  tool.print(`pid ${process.pid}'s ${age} scheduling policy: ${process.schedPolicy}${process.schedResetOnFork ? '|SCHED_RESET_ON_FORK' : ''}\n`);
  tool.print(`pid ${process.pid}'s ${age} scheduling priority: ${process.rtPriority}\n`);
  if (process.schedDeadline === null) return;
  const { runtime, deadline, period } = process.schedDeadline;
  tool.print(`pid ${process.pid}'s ${age} runtime/deadline/period parameters: ${runtime}/${deadline}/${period}\n`);
}

function showRanges(tool: ProcessTool): void {
  for (const [policy, [min, max]] of Object.entries(PRIORITY_RANGES)) tool.print(`${policy} min/max priority\t: ${min}/${max}\n`);
}

export function runChrt(args: readonly string[], host: ProcessToolHost): ToolOutcome {
  return ProcessTool.run('chrt', (tool) => {
    const { options, operands } = tool.options(args, '+abdD:fiphmoP:T:rRvV', LONG_OPTIONS, USAGE);
    let policy: SchedulingPolicy = 'SCHED_RR';
    let pid: number | null = null;
    let verbose = false;
    let resetOnFork = false;
    let runtime = 0;
    let deadline = 0;
    let period = 0;
    for (const { letter, argument } of options) {
      switch (letter) {
        case 'm': return showRanges(tool);
        case 'p': pid = tool.int32(args[args.length - 1], 'invalid PID argument'); break;
        case 'v': verbose = true; break;
        case 'R': resetOnFork = true; break;
        case 'T': runtime = tool.unsigned(argument, 'invalid runtime argument'); break;
        case 'P': period = tool.unsigned(argument, 'invalid period argument'); break;
        case 'D': deadline = tool.unsigned(argument, 'invalid deadline argument'); break;
        default: policy = POLICIES[letter] ?? policy;
      }
    }
    if (operands.length < (pid === null || pid < 0 ? 2 : 1)) {
      tool.warnx('bad usage');
      return tool.tryHelp();
    }
    const process = pid === null || pid <= 0 ? host.own() : host.find(pid);
    if (pid !== null && (verbose || operands.length === 1)) {
      show(tool, process, pid, false);
      if (operands.length === 1) return;
    }
    const priority = tool.int32(operands[0], 'invalid priority argument');
    if ((runtime !== 0 || deadline !== 0 || period !== 0) && policy !== 'SCHED_DEADLINE') {
      tool.errx('--sched-{runtime,deadline,period} options are supported for SCHED_DEADLINE only');
    }
    if (deadline === 0) deadline = period;
    if (runtime === 0) runtime = deadline;
    const [min, max] = PRIORITY_RANGES[policy];
    if (priority < min || priority > max) {
      tool.errx(`unsupported priority value for the policy: ${priority}: see --max for valid range`);
    }
    const errno = setScheduler(host.uid, process, { policy, priority, resetOnFork, deadline: { runtime, deadline, period: period === 0 ? deadline : period } });
    if (errno !== null) tool.err(`failed to set pid ${pid ?? 0}'s policy`, errno);
    if (verbose) show(tool, process, pid ?? 0, true);
    if (pid === null || pid <= 0) return operands.slice(1);
  });
}

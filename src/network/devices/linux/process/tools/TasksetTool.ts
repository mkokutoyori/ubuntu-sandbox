import type { LinuxProcess } from '../LinuxProcess';
import { affinityOf, cpuListText, cpuMaskText, parseCpuList, parseCpuMask } from './CpuSet';
import { flagOption, helpTail, HELP_AND_VERSION, ProcessTool, type ProcessToolHost, type ToolOutcome } from './ProcessTool';
import { setAffinity } from './SchedulingCalls';

const LONG_OPTIONS = [flagOption('all-tasks', 'a'), flagOption('pid', 'p'), flagOption('cpu-list', 'c'), ...HELP_AND_VERSION];

const USAGE = `Usage: taskset [options] [mask | cpu-list] [pid|cmd [args...]]


Show or change the CPU affinity of a process.

Options:
 -a, --all-tasks         operate on all the tasks (threads) for a given pid
 -p, --pid               operate on existing given pid
 -c, --cpu-list          display and specify cpus in list format
${helpTail(25, 'taskset(1)').replace('\nFor more', `
The default behavior is to run a new command:
    taskset 03 sshd -b 1024
You can retrieve the mask of an existing task:
    taskset -p 700
Or set it:
    taskset -p 03 700
List format uses a comma-separated list instead of a mask:
    taskset -pc 0,3,7-11 700
Ranges in list format can take a stride argument:
    e.g. 0-31:2 is equivalent to mask 0x55555555

For more`)}`;

export function runTaskset(args: readonly string[], host: ProcessToolHost): ToolOutcome {
  return ProcessTool.run('taskset', (tool) => {
    const { options, operands } = tool.options(args, '+apchV', LONG_OPTIONS, USAGE);
    const given = new Set(options.map(({ letter }) => letter));
    const pid = given.has('p') ? tool.int32(args[args.length - 1], 'invalid PID argument') : 0;
    if (pid === 0 ? operands.length < 2 : operands.length < 1 || operands.length > 2) {
      tool.warnx('bad usage');
      return tool.tryHelp();
    }
    const asList = given.has('c');
    const [wantedText] = operands;
    const wanted = operands.length === 1 ? null : asList ? parseCpuList(wantedText, host.cpuCount) : parseCpuMask(wantedText);
    if (operands.length > 1 && wanted === null) tool.errx(`failed to parse CPU ${asList ? 'list' : 'mask'}: ${wantedText}`);

    const process = pid === 0 ? host.own() : host.find(pid);
    const shown = pid === 0 ? host.own().pid : pid;
    const print = (age: 'current' | 'new', subject: LinuxProcess): void => {
      const cpus = affinityOf(subject, host.cpuCount);
      tool.print(`pid ${shown}'s ${age} affinity ${asList ? 'list' : 'mask'}: ${asList ? cpuListText(cpus) : cpuMaskText(cpus)}\n`);
    };
    if (process === undefined) return tool.err(`failed to set pid ${shown}'s affinity`, 'ESRCH');
    if (pid !== 0) print('current', process);
    if (wanted === null) return;
    const errno = setAffinity(host.uid, process, wanted, host.cpuCount);
    if (errno !== null) tool.err(`failed to set pid ${shown}'s affinity`, errno);
    if (pid === 0) return operands.slice(1);
    print('new', process);
  });
}

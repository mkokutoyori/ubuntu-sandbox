import type { LinuxProcess } from '../LinuxProcess';
import { flagOption, helpTail, HELP_AND_VERSION, ProcessTool, valuedOption, type ProcessToolHost, type ToolOutcome } from './ProcessTool';
import { IO_CLASSES, setIoPriority } from './SchedulingCalls';

const BEST_EFFORT = IO_CLASSES.indexOf('best-effort');
const IDLE = IO_CLASSES.indexOf('idle');
const DEFAULT_DATA = 4;
const IDLE_DATA = 7;

const LONG_OPTIONS = [
  valuedOption('classdata', 'n'), valuedOption('class', 'c'), flagOption('ignore', 't'),
  valuedOption('pid', 'p'), valuedOption('pgid', 'P'), valuedOption('uid', 'u'), ...HELP_AND_VERSION,
];

const USAGE = `
Usage:
 ionice [options] -p <pid>...
 ionice [options] -P <pgid>...
 ionice [options] -u <uid>...
 ionice [options] <command>

Show or change the I/O-scheduling class and priority of a process.

Options:
 -c, --class <class>    name or number of scheduling class,
                          0: none, 1: realtime, 2: best-effort, 3: idle
 -n, --classdata <num>  priority (0..7) in the specified scheduling class,
                          only for the realtime and best-effort classes
 -p, --pid <pid>...     act on these already running processes
 -P, --pgid <pgrp>...   act on already running processes in these groups
 -t, --ignore           ignore failures
 -u, --uid <uid>...     act on already running processes owned by these users

${helpTail(24, 'ionice(1)')}`;

const TARGETS: Readonly<Record<string, { readonly invalid: string; readonly matches: (process: LinuxProcess, id: number) => boolean }>> = {
  p: { invalid: 'invalid PID argument', matches: (process, id) => process.pid === id },
  P: { invalid: 'invalid PGID argument', matches: (process, id) => process.pgid === id },
  u: { invalid: 'invalid UID argument', matches: (process, id) => process.uid === id },
};

const rank = (process: LinuxProcess): number => {
  const position = IO_CLASSES.findIndex((name) => name === process.ioClass);
  return (position <= 0 ? BEST_EFFORT : position) * 8 + process.ioClassData;
};

function best(processes: readonly LinuxProcess[]): LinuxProcess | undefined {
  return processes.reduce<LinuxProcess | undefined>((found, process) => (found === undefined || rank(process) < rank(found) ? process : found), undefined);
}

function show(tool: ProcessTool, processes: readonly LinuxProcess[]): void {
  const process = best(processes);
  if (process === undefined) return tool.err('ioprio_get failed', 'ESRCH');
  tool.print(process.ioClass === 'idle' ? 'idle\n' : `${process.ioClass}: prio ${process.ioClassData}\n`);
}

export function runIonice(args: readonly string[], host: ProcessToolHost): ToolOutcome {
  return ProcessTool.run('ionice', (tool) => {
    const { options, operands } = tool.options(args, '+n:c:p:P:u:tVh', LONG_OPTIONS, USAGE);
    let ioClass = BEST_EFFORT;
    let data = DEFAULT_DATA;
    let classGiven = false;
    let dataGiven = false;
    let tolerant = false;
    let target: { readonly kind: typeof TARGETS[string]; readonly id: number } | null = null;
    for (const { letter, argument } of options) {
      if (letter === 't') tolerant = true;
      else if (letter === 'n') {
        data = tool.int32(argument, 'invalid class data argument');
        dataGiven = true;
      } else if (letter === 'c') {
        ioClass = /^\d/.test(argument) ? tool.int32(argument, 'invalid class argument') : IO_CLASSES.findIndex((name) => name === argument.toLowerCase());
        if (ioClass < 0) tool.errx(`unknown scheduling class: '${argument}'`);
        classGiven = true;
      } else {
        if (target !== null) tool.errx('can handle only one of pid, pgid or uid at once');
        const kind = TARGETS[letter];
        target = { kind, id: tool.int32(argument, kind.invalid) };
      }
    }
    if (ioClass === 0 || ioClass === IDLE) {
      if (dataGiven && !tolerant) tool.warnx(`ignoring given class data for ${IO_CLASSES[ioClass]} class`);
      data = ioClass === IDLE ? IDLE_DATA : 0;
    } else if (IO_CLASSES[ioClass] === undefined && !tolerant) tool.warnx(`unknown prio class ${ioClass}`);

    const setsPriority = classGiven || dataGiven;
    const apply = (processes: readonly LinuxProcess[]): void => {
      const errno = setIoPriority(host.uid, processes, ioClass, data);
      if (errno !== null && !tolerant) tool.err('ioprio_set failed', errno);
    };
    if (target !== null) {
      const { kind, id } = target;
      const act = (wanted: number): void => {
        const processes = host.list().filter((process) => kind.matches(process, wanted));
        if (setsPriority) apply(processes);
        else show(tool, processes);
      };
      act(id);
      for (const operand of operands) act(tool.int32(operand, kind.invalid));
      return;
    }
    if (!setsPriority && operands.length === 0) return show(tool, [host.own()]);
    if (operands.length === 0) {
      tool.warnx('bad usage');
      return tool.tryHelp();
    }
    apply([host.own()]);
    return operands;
  });
}

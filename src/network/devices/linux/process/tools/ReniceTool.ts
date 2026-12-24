import type { LinuxProcess } from '../LinuxProcess';
import { helpTail, ProcessTool, type ProcessToolHost, type ToolOutcome } from './ProcessTool';
import { setNice } from './SchedulingCalls';

const LOWEST_NICE = -20;
const HIGHEST_NICE = 19;
const DECIMAL = /^\s*[-+]?\d+$/;

const USAGE = `
Usage:
 renice [-n] <priority> [-p|--pid] <pid>...
 renice [-n] <priority>  -g|--pgrp <pgid>...
 renice [-n] <priority>  -u|--user <user>...

Alter the priority of running processes.

Options:
 -n, --priority <num>   specify the nice value
 -p, --pid              interpret arguments as process ID (default)
 -g, --pgrp             interpret arguments as process group ID
 -u, --user             interpret arguments as username or user ID

${helpTail(24, 'renice(1)')}`;

interface Selector {
  readonly title: string;
  readonly matches: (process: LinuxProcess, id: number) => boolean;
}

const BY_PROCESS: Selector = { title: 'process ID', matches: (process, id) => process.pid === id };
const BY_GROUP: Selector = { title: 'process group ID', matches: (process, id) => process.pgid === id };
const BY_USER: Selector = { title: 'user ID', matches: (process, id) => process.uid === id };

const SELECTORS: Readonly<Record<string, Selector>> = {
  '-p': BY_PROCESS, '--pid': BY_PROCESS, '-g': BY_GROUP, '--pgrp': BY_GROUP, '-u': BY_USER, '--user': BY_USER,
};

export function runRenice(args: readonly string[], host: ProcessToolHost): ToolOutcome {
  return ProcessTool.run('renice', (tool) => {
    if (args.length === 1 && (args[0] === '-h' || args[0] === '--help')) tool.help(USAGE);
    if (args.length === 1 && (args[0] === '-v' || args[0] === '-V' || args[0] === '--version')) tool.version();
    const words = args[0] === '-n' || args[0] === '--priority' ? args.slice(1) : args;
    if (words.length < 2) {
      tool.warnx('not enough arguments');
      tool.tryHelp();
    }
    const [priorityText, ...targets] = words;
    if (!DECIMAL.test(priorityText) && priorityText !== '') {
      tool.warnx(`invalid priority '${priorityText}'`);
      tool.tryHelp();
    }
    const wanted = Math.max(LOWEST_NICE, Math.min(HIGHEST_NICE, Number(priorityText)));
    let selector = BY_PROCESS;
    let failed = false;
    const niceOf = (id: number): number | null => {
      const processes = host.list().filter((process) => selector.matches(process, id === 0 ? ownId(host, selector) : id));
      if (processes.length > 0) return Math.min(...processes.map((process) => process.nice));
      tool.warn(`failed to get priority for ${id} (${selector.title})`, 'ESRCH');
      return null;
    };
    for (const word of targets) {
      const switched = SELECTORS[word];
      if (switched !== undefined) {
        selector = switched;
        continue;
      }
      const id = (selector === BY_USER ? host.uidOf(word) : null) ?? (DECIMAL.test(word) ? Number(word) : -1);
      if (id < 0) {
        tool.warnx(selector === BY_USER ? `unknown user ${word}` : `bad ${selector.title} value: ${word}`);
        failed = true;
        continue;
      }
      const before = niceOf(id);
      if (before === null) {
        failed = true;
        continue;
      }
      const targeted = id === 0 ? ownId(host, selector) : id;
      const errno = setNice(host.uid, host.list().filter((process) => selector.matches(process, targeted)), wanted, host.renice);
      if (errno !== null) {
        tool.warn(`failed to set priority for ${id} (${selector.title})`, errno);
        failed = true;
        continue;
      }
      tool.print(`${id} (${selector.title}) old priority ${before}, new priority ${niceOf(id)}\n`);
    }
    if (failed) tool.exit(1);
  });
}

function ownId(host: ProcessToolHost, selector: Selector): number {
  if (selector === BY_USER) return host.uid;
  return selector === BY_GROUP ? host.own().pgid : host.own().pid;
}

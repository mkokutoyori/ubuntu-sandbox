import type { LongOption } from '../Getopt';
import type { LinuxCommand } from '../LinuxCommand';
import { inspectedProcess } from '../../service/InspectedProcesses';
import { sliceDirectory } from '../../systemd/ControlGroups';
import type { InspectedProcess } from '../../systemd/properties/UnitInspector';
import { controlGroupLines } from '../../systemd/systemctl/ControlGroupTree';
import { pathIsNormalized } from '../../systemd/UnitInstance';
import { unitNameIsValid } from '../../systemd/UnitName';
import { userBusFailure } from '../../systemd/UserBus';
import { answersItself, readOptions, systemdToolCommand, ToolFailure, type SystemdToolDescription, type SystemdToolRun } from './SystemdTool';

const PROGRAM = 'systemd-cgls';
const CGROUP_MOUNT = '/sys/fs/cgroup';
const ENOENT = 'No such file or directory';
const EINVAL = 'Invalid argument';
const CONTROLLER = /^(?:_systemd|(?:name=)?[0-9a-zA-Z][0-9a-zA-Z_]*)$/;

const LONG_OPTIONS: readonly LongOption[] = [
  { name: 'help', letter: 'h', takesArgument: false },
  { name: 'version', letter: '', takesArgument: false },
  { name: 'no-pager', letter: '', takesArgument: false },
  { name: 'all', letter: 'a', takesArgument: false },
  { name: 'full', letter: 'l', takesArgument: false },
  { name: 'machine', letter: 'M', takesArgument: true },
  { name: 'unit', letter: 'u', takesArgument: false, optionalArgument: true },
  { name: 'user-unit', letter: '', takesArgument: false, optionalArgument: true },
];

const HELP = `${PROGRAM} [OPTIONS...] [CGROUP...]

Recursively show control group contents.

  -h --help           Show this help
     --version        Show package version
     --no-pager       Do not pipe output into a pager
  -a --all            Show all groups, including empty
  -u --unit           Show the subtrees of specified system units
     --user-unit      Show the subtrees of specified user units
  -l --full           Do not ellipsize output
  -k                  Include kernel threads in output
  -M --machine=       Show container

See the systemd-cgls(1) man page for details.
`;

interface CglsRequest {
  pager: boolean;
  all: boolean;
  full: boolean;
  kernelThreads: boolean;
  machine: string | null;
  units: 'none' | 'system' | 'user';
  names: string[];
}

class CgroupTreeView {
  private readonly processes: readonly InspectedProcess[];
  private readonly emptyGroups: readonly string[];
  private readonly columns: number;

  constructor(private readonly run: SystemdToolRun, private readonly request: CglsRequest) {
    const { executor, outputPiped } = run.ctx;
    this.processes = executor.processMgr.list().map((process) => ({ ...inspectedProcess(process, executor.cgroupPathFor(process.pid)), command: process.argv.join(' ') }));
    this.emptyGroups = request.all ? executor.serviceMgr.list().filter(({ state, runState }) => state === 'active' && runState === 'exited').map(({ name }) => executor.serviceMgr.controlGroupOf(name)) : [];
    const paged = outputPiped !== true && executor.terminalName() !== null && request.pager;
    this.columns = request.full || paged ? Number.POSITIVE_INFINITY : executor.terminalColumns();
  }

  exists(group: string): boolean {
    return group === '/' || [...this.processes.map((process) => process.group), ...this.emptyGroups].some((known) => known === group || known.startsWith(`${group}/`));
  }

  show(group: string): string | null {
    if (!this.exists(group)) return ENOENT;
    const { palette } = this.run;
    const lines = controlGroupLines(this.processes, group, '', { palette, columns: this.columns, kernelThreads: this.request.kernelThreads, emptyGroups: this.emptyGroups });
    if (lines.length > 0) this.run.print(`${lines.join('\n')}\n`);
    return null;
  }
}

function splitSpecification(text: string): string | null {
  const colon = text.indexOf(':');
  const path = text.startsWith('/') ? text : colon < 0 ? '' : text.slice(colon + 1);
  if (!text.startsWith('/') && !CONTROLLER.test(colon < 0 ? text : text.slice(0, colon))) return null;
  if (path === '') return '/';
  return path.startsWith('/') && (path === '/' || pathIsNormalized(path.replace(/\/$/, ''))) ? path.replace(/(.)\/$/, '$1') : null;
}

function rootOf(machine: string | null): string {
  if (machine === null) return '/';
  throw new ToolFailure(`Failed to load machine data: ${ENOENT}\nFailed to list cgroup tree: ${ENOENT}`);
}

function showUnit(run: SystemdToolRun, view: CgroupTreeView, name: string): string | null {
  if (!unitNameIsValid(name)) {
    run.complain(`Failed to query unit control group path: Unit name ${name} is not valid.`);
    return EINVAL;
  }
  const { serviceMgr } = run.ctx.executor;
  const group = name.endsWith('.slice') ? sliceDirectory(name) : serviceMgr.inspector().facts(name.replace(/\.service$/, ''), 'pretty').controlGroup;
  if (group === '' || !view.exists(group)) {
    run.complain(`Unit ${name} not found.`);
    return ENOENT;
  }
  run.print(`Unit ${name} (${group}):\n`);
  return view.show(group);
}

function showNamed(run: SystemdToolRun, view: CgroupTreeView, name: string, request: CglsRequest): string | null {
  if (request.units !== 'none') return showUnit(run, view, name);
  if (name === CGROUP_MOUNT || name.startsWith(`${CGROUP_MOUNT}/`)) {
    run.print(`Directory ${name}:\n`);
    return view.show(name.slice(CGROUP_MOUNT.length).replace(/\/+$/, '') || '/');
  }
  rootOf(request.machine);
  const path = splitSpecification(name);
  if (path === null) {
    run.complain(`Failed to split argument ${name}: ${EINVAL}`);
    return EINVAL;
  }
  run.print(`Control group ${path}:\n`);
  return view.show(path);
}

function showWholeTree(run: SystemdToolRun, view: CgroupTreeView, request: CglsRequest): string | null {
  const directory = run.ctx.executor.getCwd();
  if (request.machine === null && (directory === CGROUP_MOUNT || directory.startsWith(`${CGROUP_MOUNT}/`))) {
    run.print(`Working directory ${directory}:\n`);
    return view.show(directory.slice(CGROUP_MOUNT.length) || '/');
  }
  const root = rootOf(request.machine);
  run.print(`Control group ${root}:\n-.slice\n`);
  return view.show(root);
}

function execute(run: SystemdToolRun, args: readonly string[]): number {
  const request: CglsRequest = { pager: true, all: false, full: false, kernelThreads: false, machine: null, units: 'none', names: [] };
  const invocation = readOptions(PROGRAM, args, 'hkalM:u::', LONG_OPTIONS, ({ letter, long, argument }) => {
    if (long === 'no-pager') request.pager = false;
    else if (letter === 'a') request.all = true;
    else if (letter === 'l') request.full = true;
    else if (letter === 'k') request.kernelThreads = true;
    else if (letter === 'M') request.machine = argument ?? '';
    else {
      request.units = letter === 'u' ? 'system' : 'user';
      if (argument !== undefined) request.names.push(argument);
    }
  }, (name) => { request.names.push(name); });
  if (answersItself(run, systemdCgls, invocation)) return 0;
  if (request.machine !== null && request.units !== 'none') throw new ToolFailure('Cannot combine --unit or --user-unit with --machine=.');
  if (request.units === 'user' && request.names.length > 0) throw new ToolFailure(userBusFailure(run.ctx.executor.commandEnvironment()));
  const view = new CgroupTreeView(run, request);
  const failures = request.names.length === 0 ? [showWholeTree(run, view, request)] : request.names.map((name) => showNamed(run, view, name, request));
  const failure = failures.find((reason) => reason !== null) ?? null;
  if (failure === null) return 0;
  run.complain(`Failed to list cgroup tree: ${failure}`);
  return 1;
}

const systemdCgls: SystemdToolDescription = {
  name: PROGRAM, usage: `${PROGRAM} [OPTIONS...] [CGROUP...]`, summary: 'Recursively show control group contents', helpText: () => HELP, execute,
};

export const systemdCglsCommand: LinuxCommand = systemdToolCommand(systemdCgls);

import type { LinuxCommandExecutor } from '../../LinuxCommandExecutor';
import { Streams, type CoreutilsRun } from '../../coreutils/CoreutilsKit';
import { shellQuote } from '../../interaction/ShellWords';
import { DPKG_VERSION } from '../../packages/DpkgQuery';
import { DaemonUsageError, PROGRAM, parseDaemonOptions, type DaemonRequest } from './Options';
import { START_STOP_DAEMON_HELP } from './Usage';

type ProgramStatus = 'running' | 'dead-pidfile' | 'dead' | 'unknown';
const STATUS_CODES: Readonly<Record<ProgramStatus, number>> = { running: 0, 'dead-pidfile': 1, dead: 3, unknown: 4 };
const SHORT_COMMAND_LENGTH = 15;

class DaemonFailure extends Error {}

class StartStopDaemon {
  private readonly verbosity: number;
  private executable: number | null = null;
  private userId: number | null = null;

  constructor(private readonly executor: LinuxCommandExecutor, private readonly request: DaemonRequest, private readonly streams: Streams) {
    this.verbosity = request.flags.has('q') ? -1 : request.flags.has('v') ? 1 : 0;
  }

  run(): number {
    this.resolveOptions();
    switch (this.request.action) {
      case 'start': return this.start();
      case 'stop': return this.stop();
      case 'status': return STATUS_CODES[this.find().status];
    }
  }

  private get vfs() { return this.executor.fileAccess(); }
  private value(letter: string): string | undefined { return this.request.values.get(letter); }
  private get nothingDone(): number { return this.request.flags.has('o') ? 0 : 1; }
  private get testing(): boolean { return this.request.flags.has('t'); }

  private info(text: string): void { if (this.verbosity >= 0) this.streams.stdout(text); }

  private get programPath(): string | undefined {
    const path = this.value('x');
    return path === undefined || path.startsWith('/') ? path : `${this.value('d') ?? '/'}/${path}`;
  }

  private resolveOptions(): void {
    const path = this.programPath;
    if (path !== undefined) {
      const program = this.vfs.path(path).inode();
      if (program === null) throw new DaemonFailure(`unable to stat ${path} (${this.vfs.absenceOf(path)})`);
      this.executable = program.id;
    }
    const owner = this.value('u');
    if (owner !== undefined) this.userId = /^\d+$/.test(owner) ? Number(owner) : this.uidOf(owner);
    const account = this.value('c');
    if (account !== undefined && !/^\d+$/.test(account)) this.uidOf(account);
    const group = this.value('g');
    if (group !== undefined && !/^\d+$/.test(group) && this.executor.userMgr.getGroup(group) === undefined) {
      throw new DaemonFailure(`group '${group}' not found (Success)`);
    }
  }

  private uidOf(name: string): number {
    const account = this.executor.userMgr.getUser(name);
    if (account === undefined) throw new DaemonFailure(`user '${name}' not found (Success)`);
    return account.uid;
  }

  private matches(pid: number): boolean {
    const process = this.executor.processMgr.get(pid);
    if (process === undefined) return false;
    if (this.executable !== null) {
      const image = this.vfs.resolveInode(`/proc/${pid}/exe`, false)?.target.replace(/ \(deleted\)$/, '');
      if (image === undefined || this.vfs.resolveInode(image)?.id !== this.executable) return false;
    }
    const parent = this.value('ppid');
    if (parent !== undefined && process.ppid !== Number(parent)) return false;
    if (this.userId !== null && process.uid !== this.userId) return false;
    const name = this.value('n');
    if (name !== undefined && process.comm.slice(0, SHORT_COMMAND_LENGTH) !== name) return false;
    return this.request.action === 'stop' || process.state !== 'Z';
  }

  private find(): { readonly status: ProgramStatus; readonly pids: readonly number[] } {
    const checked = (pid: number, dead: ProgramStatus): { status: ProgramStatus; pids: number[] } =>
      (this.matches(pid) ? { status: 'running', pids: [pid] } : { status: dead, pids: [] });
    const asked = this.value('pid');
    if (asked !== undefined) return checked(Number(asked), 'dead');
    const pidfile = this.value('p');
    if (pidfile !== undefined) {
      const content = this.trustedPidfile(pidfile);
      if (content === null) return { status: 'dead', pids: [] };
      const pid = /^\s*(\d+)/.exec(content);
      return pid === null ? { status: 'unknown', pids: [] } : checked(Number(pid[1]), 'dead-pidfile');
    }
    const pids = this.executor.processMgr.list().map((process) => process.pid).filter((pid) => this.matches(pid));
    return { status: pids.length > 0 ? 'running' : 'dead', pids };
  }

  private trustedPidfile(path: string): string | null {
    if (path === '/dev/null') return '';
    const inode = this.vfs.resolveInode(path);
    if (inode === null) return null;
    const { currentUid, currentGid } = this.executor.userMgr;
    const alone = !['x', 'ppid', 'u', 'n'].some((letter) => this.request.values.has(letter));
    if (alone && ((inode.uid !== currentUid && inode.uid !== 0) || (inode.gid !== currentGid && inode.gid !== 0))) {
      throw new DaemonFailure(`matching only on non-root pidfile ${path} is insecure`);
    }
    if ((inode.permissions & 0o002) !== 0) throw new DaemonFailure(`matching on world-writable pidfile ${path} is insecure`);
    const content = this.vfs.readFile(path);
    if (content === null) throw new DaemonFailure(`unable to open pidfile ${path} (Permission denied)`);
    return content;
  }

  private start(): number {
    if (this.find().pids.length > 0) {
      this.info(`${this.programPath ?? 'process'} already running.\n`);
      return this.nothingDone;
    }
    const { startas, operands, flags } = this.request;
    const program = startas ?? '';
    if (this.testing) {
      const account = this.value('c');
      const group = this.value('g') ?? '';
      const identity = account === undefined ? '' : ` (as user ${account}[${this.executor.userMgr.getUser(account)?.uid ?? account}], and group ${group}[${this.groupIdOf(account, group)}])`;
      if (this.verbosity >= 0) this.streams.stdout(`Would start ${program} ${operands.map((word) => `${word} `).join('')}${identity}.\n`);
      return 0;
    }
    if (this.verbosity > 0) this.streams.stdout(`Starting ${program}...\n`);
    if ((this.vfs.resolveInode(program)?.permissions ?? 0) === 0) throw new DaemonFailure(`unable to start ${program} (${this.vfs.absenceOf(program)})`);
    const background = flags.has('b');
    const output = this.value('O') ?? '/dev/null';
    const account = this.value('c');
    const command = [program, ...operands].map(shellQuote).join(' ');
    const script = [
      `cd ${shellQuote(this.value('d') ?? '/')} || exit 2;`,
      this.value('k') === undefined ? '' : `umask ${this.value('k')};`,
      this.value('N') === undefined ? '' : `nice -n ${Number(this.value('N'))}`,
      account === undefined || this.runsAs(account) ? command : `runuser -u ${shellQuote(account)} -- ${command}`,
      background ? `< /dev/null >> ${shellQuote(output)} 2>&1 &` : '',
      background ? 'echo $!' : '',
    ].filter((part) => part !== '').join(' ');
    const ran = this.executor.executeChild(background ? `(${script})` : script);
    if (!background) {
      this.streams.stdout(ran.stdout ?? ran.output);
      if (ran.stderr !== undefined) this.streams.stderr(ran.stderr);
      return ran.status;
    }
    const pid = /(\d+)\s*$/.exec(ran.output)?.[1];
    if (flags.has('m') && pid !== undefined) this.vfs.writeFile(this.value('p')!, `${pid}\n`, 0, 0, 0o022);
    return 0;
  }

  private groupIdOf(account: string, group: string): number {
    if (group === '') return this.executor.userMgr.getUser(account)?.gid ?? 0;
    return /^\d+$/.test(group) ? Number(group) : this.executor.userMgr.getGroup(group)?.gid ?? 0;
  }

  private runsAs(account: string): boolean {
    const uid = /^\d+$/.test(account) ? Number(account) : this.executor.userMgr.getUser(account)?.uid;
    return uid === this.executor.userMgr.currentUid;
  }

  private get target(): string {
    const subject: ReadonlyArray<readonly [string | undefined, (value: string) => string]> = [
      [this.value('n'), (name) => name], [this.programPath, (path) => path], [this.value('p'), (path) => `process in pidfile '${path}'`],
      [this.value('pid'), (pid) => `process with pid ${pid}`], [this.value('ppid'), (pid) => `process(es) with parent pid ${pid}`],
      [this.value('u'), (name) => `process(es) owned by '${name}'`],
    ];
    const [value, describe] = subject.find(([known]) => known !== undefined)!;
    return describe(value!);
  }

  private signal(signal: number): { readonly reached: readonly number[]; readonly refused: number } {
    const reached: number[] = [];
    let refused = 0;
    for (const pid of this.find().pids) {
      if (this.testing) this.info(`Would send signal ${signal} to ${pid}.\n`);
      else if (this.executor.executeChild(`kill -${signal} ${pid}`).status !== 0) {
        if (signal !== 0) this.streams.stderr(`${PROGRAM}: warning: failed to kill ${pid}: Operation not permitted\n`);
        refused++;
        continue;
      }
      reached.push(pid);
    }
    return { reached, refused };
  }

  private summarize(pids: readonly number[], retry: number): void {
    if (this.verbosity <= 0 || pids.length === 0 || this.testing) return;
    this.streams.stdout(`Stopped ${this.target} (pid ${pids.join(' ')})${retry > 0 ? `, retry #${retry}` : ''}.\n`);
  }

  private finished(killed: boolean): number {
    if (this.request.flags.has('remove-pidfile') && !this.testing && this.vfs.exists(this.value('p')!)) this.vfs.deleteFile(this.value('p')!);
    if (killed) return 0;
    this.info(`No ${this.target} found running; none killed.\n`);
    return this.nothingDone;
  }

  private stop(): number {
    const { schedule, signal } = this.request;
    if (schedule.length === 0 || this.testing) {
      if (schedule.length > 0) this.info('Ignoring --retry in test mode\n');
      const { reached, refused } = this.signal(signal);
      this.summarize(reached, 0);
      if (refused > 0) this.info(`${refused} pids were not killed\n`);
      return this.finished(reached.length > 0);
    }
    let killed = false;
    let retry = 0;
    let remaining = 0;
    for (const item of schedule) {
      if (item.kind === 'goto') break;
      if (item.kind === 'timeout') {
        remaining = this.find().pids.length;
        if (remaining === 0) return this.finished(killed);
        continue;
      }
      const { reached } = this.signal(item.signal);
      this.summarize(reached, retry++);
      if (reached.length === 0) return this.finished(killed);
      killed = true;
    }
    this.info(`Program ${this.target}, ${remaining} process(es), refused to die.\n`);
    return 2;
  }
}

export function runStartStopDaemon(executor: LinuxCommandExecutor, args: readonly string[]): CoreutilsRun {
  const streams = new Streams();
  let asked: string | null = null;
  try {
    const request = parseDaemonOptions(args);
    if (request === 'help') streams.stdout(START_STOP_DAEMON_HELP);
    else if (request === 'version') {
      streams.stdout(`${PROGRAM} ${DPKG_VERSION} for Debian\n\nWritten by Marek Michalkiewicz, public domain.\n`);
    } else {
      asked = request.action;
      streams.exitCode = new StartStopDaemon(executor, request, streams).run();
    }
  } catch (error) {
    if (error instanceof DaemonUsageError) {
      if (error.message !== '') streams.stderr(`${error.message}\n`);
      streams.stderr(`Try '${PROGRAM} --help' for more information.\n`);
      streams.exitCode = error.action === 'status' ? 4 : 3;
    } else if (error instanceof DaemonFailure) {
      streams.stderr(`${PROGRAM}: ${error.message}\n`);
      streams.exitCode = asked === 'status' ? 4 : 2;
    } else throw error;
  }
  return streams.result();
}

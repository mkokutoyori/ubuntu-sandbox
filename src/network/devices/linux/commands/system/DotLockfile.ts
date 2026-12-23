import { createExclusiveFile } from '../../TemporaryFile';
import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { getoptDiagnostic, shortOptions } from '../Getopt';

const STATUS = { success: 0, temporaryLock: 2, maximumTries: 4, error: 5, orphaned: 7 } as const;
const STALE_AFTER_SECONDS = 300;
const LONGEST_WAIT_SECONDS = 60;
const WAIT_STEP_SECONDS = 5;
const FOR_EVER = 0x7ffffff0;
const MAIL_GROUP = 8;

const USAGE = 'Usage:  dotlockfile -l [-r retries] [-i interval] [-p] [-q] <-m|lockfile>\n'
  + '        dotlockfile -l [-r retries] [-i interval] [-p] [-q] <-m|lockfile> [-P] command args...\n'
  + '        dotlockfile -u|-t\n';

interface Request {
  retries: number;
  interval: number | null;
  verb: 'lock' | 'unlock' | 'check' | 'touch' | null;
  writesPid: boolean;
  passesStatus: boolean;
  quiet: boolean;
  lockfile: string | null;
  command: readonly string[];
}

interface Ran {
  readonly output: string;
  readonly stderr: string;
  readonly exitCode: number;
}

const failed = (exitCode: number, stderr = ''): Ran => ({ output: '', stderr, exitCode });

class DotLock {
  private readonly directory: string;

  constructor(private readonly ctx: LinuxCommandContext, private readonly path: string, private readonly pid: number) {
    this.directory = path.slice(0, path.lastIndexOf('/')) || '/';
  }

  private get vfs() {
    return this.ctx.executor.vfs;
  }

  private actor() {
    const { userMgr } = this.ctx.executor;
    return { uid: userMgr.currentUid, gid: this.isMailLock() ? MAIL_GROUP : userMgr.currentGid };
  }

  private isMailLock(): boolean {
    if (!this.path.endsWith('.lock')) return false;
    const mailbox = this.vfs.lstat(this.path.slice(0, -'.lock'.length));
    const directory = this.vfs.resolveInode(this.directory);
    return mailbox?.type === 'file' && mailbox.uid === this.ctx.executor.userMgr.currentUid
      && directory?.gid === MAIL_GROUP && (directory.permissions & 0o020) !== 0;
  }

  acquire(request: Request): number {
    const temporary = `${this.directory === '/' ? '' : this.directory}/.lk${String(this.pid).padStart(5, '0')}`;
    if (createExclusiveFile(this.vfs, temporary, this.actor(), 0o644) !== null) return STATUS.temporaryLock;
    this.vfs.writeFile(temporary, `${request.writesPid ? this.pid : 0}\n`, 0, 0, 0);
    let wait = request.interval ?? 0;
    let tries = request.retries + 1;
    let immediate = true;
    for (let attempt = 0; attempt < tries; attempt++) {
      if (!immediate) {
        if (request.interval === null) wait = Math.min(wait + WAIT_STEP_SECONDS, LONGEST_WAIT_SECONDS);
        this.ctx.executor.waitSeconds(wait);
      }
      immediate = false;
      if (this.vfs.lstat(this.path) === null && this.vfs.createHardLink(this.path, temporary)) {
        this.vfs.deleteFile(temporary);
        return STATUS.success;
      }
      if (this.isValid(request.writesPid)) continue;
      this.vfs.deleteFile(this.path);
      immediate = true;
      if (tries === 1) tries++;
    }
    this.vfs.deleteFile(temporary);
    return STATUS.maximumTries;
  }

  isValid(checksPid: boolean): boolean {
    const inode = this.vfs.resolveInode(this.path);
    if (inode === null) return false;
    const pid = checksPid ? parseInt(this.vfs.readFile(this.path) ?? '', 10) || 0 : 0;
    if (pid > 0) return this.ctx.executor.processMgr.get(pid) !== undefined;
    return this.ctx.executor.simulatedDate().getTime() < inode.mtime + STALE_AFTER_SECONDS * 1000;
  }

  release(): boolean {
    if (this.vfs.lstat(this.path) === null) return true;
    const { uid, gid } = this.actor();
    if (uid !== 0 && !this.vfs.path(this.directory, '/', { uid, gid }).isWritableDir()) return false;
    return this.vfs.deleteFile(this.path);
  }

  touch(): boolean {
    const nowMs = this.ctx.executor.simulatedDate().getTime();
    return this.vfs.lstat(this.path) !== null && this.vfs.setTimes(this.path, { atime: nowMs, mtime: nowMs });
  }
}

function mailLock(ctx: LinuxCommandContext): string {
  const mailbox = ctx.executor.environmentOfCommand().MAIL;
  return `${mailbox ?? `/var/mail/${ctx.executor.userMgr.currentUser}`}.lock`;
}

function readRequest(ctx: LinuxCommandContext, args: readonly string[]): Request | Ran {
  const request: Request = { retries: 5, interval: null, verb: null, writesPid: false, passesStatus: false, quiet: false, lockfile: null, command: [] };
  const operands: string[] = [];
  const verbs = new Set<string>();
  for (const item of shortOptions(args, '+qpNr:mluci:tP')) {
    if (item.kind === 'operand') { operands.push(item.value); continue; }
    if (item.kind !== 'option') return failed(1, `${getoptDiagnostic('dotlockfile', item)}\n${USAGE}`);
    const argument = item.argument ?? '';
    switch (item.letter) {
      case 'q': request.quiet = true; break;
      case 'p': request.writesPid = true; break;
      case 'P': request.passesStatus = true; break;
      case 'm': request.lockfile = mailLock(ctx); break;
      case 'l': verbs.add('lock'); break;
      case 'u': verbs.add('unlock'); break;
      case 'c': verbs.add('check'); break;
      case 't': verbs.add('touch'); break;
      case 'r': {
        const retries = parseInt(argument, 10) || 0;
        if (retries <= 0 && retries !== -1 && argument !== '0') {
          return failed(STATUS.error, request.quiet ? '' : `dotlockfile: -r ${argument}: invalid argument\n`);
        }
        request.retries = retries === -1 ? FOR_EVER : retries;
        break;
      }
      case 'i': {
        const interval = parseInt(argument, 10) || 0;
        if (interval <= 0 && argument !== '0') return failed(STATUS.error, 'dotlockfile: -i needs argument >= 0\n');
        request.interval = interval;
        break;
      }
    }
  }
  request.lockfile ??= operands.shift() ?? null;
  if (request.lockfile === null) return failed(1, USAGE);
  request.command = operands;
  const others = [...verbs].filter((verb) => verb !== 'lock');
  if ((operands.length > 0 || verbs.has('lock')) && others.length > 0) return failed(1, USAGE);
  request.verb = (['check', 'touch', 'unlock'] as const).find((verb) => verbs.has(verb)) ?? 'lock';
  return request;
}

function dotlockfile(ctx: LinuxCommandContext, args: readonly string[]): Ran {
  const request = readRequest(ctx, args);
  if ('exitCode' in request) return request;
  const { executor } = ctx;
  const lock = new DotLock(ctx, executor.vfs.normalizePath(request.lockfile as string, executor.getCwd()), executor.currentBashPid());
  if (request.verb === 'check') return failed(lock.isValid(request.writesPid) ? 0 : 1);
  if (request.verb === 'touch') return failed(lock.touch() ? 0 : 1);
  if (request.verb === 'unlock') return failed(lock.release() ? 0 : 1);
  const status = lock.acquire(request);
  if (status !== STATUS.success || request.command.length === 0) return failed(status);
  const ran = executor.runInnerCommandSync([...request.command]);
  lock.release();
  return { output: ran.output, stderr: ran.stderr ?? '', exitCode: request.passesStatus ? ran.exitCode : 0 };
}

export const dotlockfileCommand: LinuxCommand = {
  name: 'dotlockfile',
  package: 'liblockfile-bin',
  needsNetworkContext: true,
  binaryPath: '/usr/bin/dotlockfile',
  ownsHelpOption: true,
  manSection: 1,
  usage: 'dotlockfile -l [-r retries] [-i interval] [-p] [-q] <-m|lockfile>',
  help: 'Utility to manage lockfiles.',
  run: (ctx, args) => { const ran = dotlockfile(ctx, args); return ran.output + ran.stderr; },
  runWithStatusSync: (ctx, args) => dotlockfile(ctx, args),
};

import { getoptDiagnostic, shortOptions } from '../commands/Getopt';
import { formatCtime } from '../time/ctime';
import { formatLocalTime } from '../system/SystemInfo';
import type { TimeZone } from '../../../core/time/TimeZone';
import { atJobScript } from './AtJobScript';
import { RUNNING_QUEUE, type AtJobFile, type AtSpool } from './AtSpool';
import { parseAtTime, parsePosixTime } from './AtTime';

const VERSION = '3.2.5';

const USAGE = 'Usage: at [-V] [-q x] [-f file] [-u username] [-mMlbv] timespec ...\n'
  + '       at [-V] [-q x] [-f file] [-u username] [-mMlbv] -t time\n'
  + '       at -c job ...\n'
  + '       at [-V] -l [-o timeformat] [job ...]\n'
  + '       atq [-V] [-q x] [-o timeformat] [job ...]\n'
  + '       at [ -rd ] job ...\n'
  + '       atrm [-V] job ...\n'
  + '       batch\n';

export const AT_PROMPT = 'at> ';

const DEFAULT_TIME_FORMAT = '%a %b %e %T %Y';

type Program = 'at' | 'atq' | 'atrm' | 'batch' | 'cat';

export interface AtCaller {
  readonly uid: number;
  readonly gid: number;
  readonly loginName: string | null;
  readonly umask: number;
  readonly directory: string;
  readonly environment: Readonly<Record<string, string>>;
}

export interface AtHost {
  readonly spool: AtSpool;
  readonly caller: AtCaller;
  readonly now: number;
  readonly zone: TimeZone;
  userName(uid: number): string | null;
  hasUser(name: string): boolean;
  mayUse(): { readonly allowed: boolean; readonly complaint: string };
  input(): string;
  readonly typedAtTheTerminal: boolean;
  openInput(path: string): { readonly text: string } | { readonly refusal: string };
  signalDaemon(): string;
}

export interface AtResult {
  readonly output: string;
  readonly stderr: string;
  readonly exitCode: number;
}

export interface AtTyping {
  readonly said: string;
  finish(typed: string): AtResult;
}

type Dialogue<T> = Generator<void, T, string>;

class AtExit extends Error {
  constructor(readonly status: number) { super(`exit ${status}`); }
}

class AtRun {
  private out = '';
  private err = '';
  private program: Program;
  private options: string;
  private queue: string | null = null;
  private mailFlag = 0;
  private mailTo: string | null = null;
  private inputPath: string | null = null;
  private timeFormat = DEFAULT_TIME_FORMAT;
  private verify = false;
  private version = false;
  private at: number | null = null;
  private readonly operands: string[] = [];

  constructor(private readonly name: string, private readonly host: AtHost) {
    this.program = name === 'atq' || name === 'atrm' ? name : 'at';
    this.options = name === 'atq' ? 'hq:Vo:' : name === 'atrm' ? 'hV' : 'q:f:Mmu:bvlrdhVct:';
  }

  takeSaid(): string {
    const said = this.err;
    this.err = '';
    return said;
  }

  *run(args: readonly string[]): Dialogue<AtResult> {
    let exitCode = 0;
    try {
      this.readOptions(args);
      if (this.version) {
        this.say(`at version ${VERSION}\nPlease report bugs to the Debian bug tracking system (http://bugs.debian.org/)\nor contact the maintainers (at@packages.debian.org).\n`);
      } else {
        const permission = this.host.mayUse();
        this.say(permission.complaint);
        if (!permission.allowed) this.fail(`You do not have permission to use ${this.name}.\n`);
        exitCode = yield* this.perform();
      }
    } catch (left) {
      if (!(left instanceof AtExit)) throw left;
      exitCode = left.status;
    }
    return { output: this.out, stderr: this.err, exitCode };
  }

  private say(text: string): void { this.err += text; }

  private fail(text: string): never {
    this.say(text);
    throw new AtExit(1);
  }

  private usage(): never { return this.fail(USAGE); }

  private readOptions(args: readonly string[]): void {
    for (const option of shortOptions(args, () => this.options)) {
      if (option.kind === 'operand') this.operands.push(option.value);
      else if (option.kind === 'option') this.option(option.letter, option.argument ?? '');
      else this.fail(`${getoptDiagnostic(this.name, option)}\n${USAGE}`);
    }
  }

  private option(letter: string, argument: string): void {
    switch (letter) {
      case 'h': return this.usage();
      case 'v': this.verify = true; return;
      case 'm': this.mailFlag = 1; return;
      case 'M': this.mailFlag = -1; return;
      case 'u': this.mailTo = argument; return;
      case 'f': this.inputPath = argument; return;
      case 'q':
        if (!/^[A-Za-z=]$/.test(argument)) this.usage();
        this.queue = argument;
        return;
      case 'r':
      case 'd': return this.become('atrm', 'V');
      case 'l': return this.become('atq', 'q:V');
      case 'b': return this.become('batch', '');
      case 'c':
        this.program = 'cat';
        this.options = '';
        return;
      case 'V': this.version = true; return;
      case 't':
        this.at = parsePosixTime(argument, this.host.now, this.host.zone);
        if (this.at === null) this.fail(`invalid date format: ${argument}\n`);
        return;
      case 'o': this.timeFormat = argument; return;
    }
  }

  private become(program: Program, options: string): void {
    if (this.program !== 'at') this.usage();
    this.program = program;
    this.options = options;
  }

  private *perform(): Dialogue<number> {
    switch (this.program) {
      case 'atq': return this.listJobs();
      case 'atrm': return this.eachJob('\n', (job) => this.removeJob(job));
      case 'cat': return this.eachJob('', (job) => { this.out += this.host.spool.read(job); });
      case 'at': return yield* this.schedule(this.queue ?? 'a', null, 'warning: commands will be executed using /bin/sh\n');
      case 'batch': return yield* this.schedule(this.queue?.toUpperCase() ?? 'b', this.host.now, '');
    }
  }

  private listJobs(): number {
    const wanted = this.queue === null ? this.operands.map((typed) => this.jobNumber(typed)) : [];
    for (const job of this.host.spool.list()) {
      if (job.uid !== this.host.caller.uid && this.host.caller.uid !== 0) continue;
      if (wanted.length > 0 && !wanted.includes(job.number)) continue;
      if (this.queue !== null && job.queue !== this.queue) continue;
      const owner = this.host.userName(job.uid);
      this.out += `${job.number}\t${this.shownTime(job.runAt, this.timeFormat)} ${job.queue}${owner === null ? '' : ` ${owner}`}\n`;
    }
    return 0;
  }

  private jobNumber(typed: string): number {
    return /^\s*\+?\d+$/.test(typed) ? Number(typed) : this.fail(`${this.name}: invalid job number\n`);
  }

  private eachJob(lineEnd: string, act: (job: AtJobFile) => void): number {
    if (this.operands.length === 0) this.usage();
    const unknown = this.operands.find((typed) => !/^\d*$/.test(typed));
    if (unknown !== undefined) this.fail(`at: unknown jobid: ${unknown}${lineEnd}`);
    let status = 0;
    for (const typed of this.operands) {
      const job = this.host.spool.list().find(({ number }) => number === Number(typed));
      if (job === undefined) {
        this.say(`Cannot find jobid ${typed}\n`);
        status = 1;
        continue;
      }
      if (job.uid !== this.host.caller.uid && this.host.caller.uid !== 0) this.fail(`${typed}: Not owner\n`);
      act(job);
    }
    return status;
  }

  private removeJob(job: AtJobFile): void {
    if (job.queue === RUNNING_QUEUE) this.say('Warning: deleting running job\n');
    this.host.spool.remove(job);
  }

  private *schedule(queue: string, defaultTime: number | null, warning: string): Dialogue<number> {
    if (this.operands.length > 0) {
      if (this.at !== null) this.fail('Cannot give time twice.\n');
      this.at = this.spokenTime();
    }
    const runAt = this.at ?? defaultTime ?? this.fail('Garbled time\n');
    if (this.verify) this.say(`${formatCtime(new Date(runAt), this.host.zone.name)}\n\n`);
    this.say(warning);
    yield* this.writeJob(queue, runAt);
    return 0;
  }

  private spokenTime(): number {
    const spoken = parseAtTime(this.operands, this.host.now, this.host.zone);
    if (spoken.kind === 'time') return spoken.at;
    if (spoken.kind === 'past') return this.fail(`${this.name}: refusing to create job destined in the past\n`);
    return this.fail(`${spoken.complaints.join('\n')}\nGarbled time\n`);
  }

  private *writeJob(queue: string, runAt: number): Dialogue<void> {
    const { spool, caller } = this.host;
    const number = spool.nextNumber();
    const mailTo = this.mailRecipient();
    const typed = this.inputPath === null ? yield* this.standardInput(runAt) : this.fileInput(this.inputPath);
    spool.write(queue, number, runAt, caller.uid, atJobScript({
      uid: caller.uid, gid: caller.gid, mailTo, mailFlag: this.mailFlag, umask: caller.umask,
      environment: caller.environment, directory: caller.directory, commands: typed,
    }));
    this.say(`job ${number} at ${this.shownTime(runAt, DEFAULT_TIME_FORMAT)}\n`);
    this.say(this.host.signalDaemon());
  }

  private *standardInput(runAt: number): Dialogue<string> {
    if (!this.host.typedAtTheTerminal) return this.host.input();
    this.say(`at ${this.shownTime(runAt, DEFAULT_TIME_FORMAT)}\n${AT_PROMPT}`);
    const typed = yield;
    this.say('<EOT>\n');
    return typed;
  }

  private mailRecipient(): string {
    const { caller } = this.host;
    if (this.mailTo !== null) {
      return this.host.hasUser(this.mailTo) ? this.mailTo : this.fail(`${this.name}: Cannot find username ${this.mailTo}\n`);
    }
    const known = caller.loginName ?? caller.environment.LOGNAME ?? '';
    const name = this.host.hasUser(known) ? known : this.host.userName(caller.uid) ?? known;
    return name === '' ? this.fail(`${this.name}: Cannot find username to mail output to\n`) : name;
  }

  private fileInput(path: string): string {
    const opened = this.host.openInput(path);
    return 'text' in opened ? opened.text : this.fail(`Cannot open input file ${path}: ${opened.refusal}\n`);
  }

  private shownTime(at: number, format: string): string {
    return formatLocalTime(format, at, this.host.zone.name);
  }
}

export function runAt(name: 'at' | 'atq' | 'atrm', args: readonly string[], host: AtHost): AtResult {
  const run = new AtRun(name, host).run(args);
  const step = run.next('');
  return step.done === true ? step.value : finished(run, '');
}

function finished(run: Dialogue<AtResult>, typed: string): AtResult {
  const step = run.next(typed);
  if (step.done !== true) throw new Error('at reads its standard input once');
  return step.value;
}

export function typeAtJob(name: 'at' | 'batch', args: readonly string[], host: AtHost): AtResult | AtTyping {
  if (name === 'batch' && args.length > 0) return runBatch(args, host);
  const command = new AtRun('at', host);
  const run = command.run(name === 'batch' ? ['-qb', 'now'] : args);
  const step = run.next('');
  return step.done === true ? step.value : { said: command.takeSaid(), finish: (typed) => finished(run, typed) };
}

export function runBatch(args: readonly string[], host: AtHost): AtResult {
  if (args.length > 0) return { output: 'batch accepts no parameters\n', stderr: '', exitCode: 1 };
  return runAt('at', ['-qb', 'now'], host);
}

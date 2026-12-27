import { whenReady, type Eventual } from '@/events/Eventual';
import { splitCronCommand } from './CronCommandLine';
import type { CronJob } from './CronSchedule';

export interface CronRunResult {
  output: string;
  exitCode: number;
}

export interface CronRunContext {
  readonly user: string;
  readonly env: Record<string, string>;
  readonly input: string;
  readonly sessionPid?: number;
}

export interface CronSession {
  readonly pid: number;
  readonly environment: Readonly<Record<string, string>>;
  close(): void;
}

export interface CronSource {
  dueJobs(at: Date): CronJob[];
  rebootJobs(): CronJob[];
  reloadedTables?(): string[];
}

export interface CronEngineDeps {
  sources: CronSource[];
  runner(command: string, ctx: CronRunContext): Eventual<CronRunResult>;
  openSession?(user: string): CronSession | null;
  syslog(tag: string, message: string): void;
  sendmail(user: string, args: readonly string[], message: string): number | null;
  homeFor(user: string): string;
  hostname(): string;
  now(): Date;
}

export const MINUTE_MS = 60_000;
const MAILER_OPTIONS = ['-FCronDaemon', '-i', '-B8BITMIME', '-oem'] as const;

export class CronEngine {
  private running = false;
  private lastMinute = Number.NaN;

  constructor(private readonly deps: CronEngineDeps) {}

  get isRunning(): boolean { return this.running; }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastMinute = Number.NaN;
    for (const source of this.deps.sources) source.reloadedTables?.();
    this.fireReboot();
  }

  alignTo(now: Date): void {
    this.lastMinute = Math.floor(now.getTime() / MINUTE_MS);
  }

  stop(): void {
    this.running = false;
  }

  tick(now: Date = this.deps.now()): void {
    if (!this.running) return;
    const key = Math.floor(now.getTime() / MINUTE_MS);
    if (key === this.lastMinute) return;
    this.lastMinute = key;
    for (const source of this.deps.sources) {
      for (const user of source.reloadedTables?.() ?? []) this.deps.syslog('cron', `(${user}) RELOAD (crontabs/${user})`);
    }
    for (const source of this.deps.sources) {
      for (const job of source.dueJobs(now)) this.runJob(job);
    }
  }

  private fireReboot(): void {
    for (const source of this.deps.sources) {
      for (const job of source.rebootJobs()) this.runJob(job);
    }
  }

  private runJob(job: CronJob): void {
    const session = this.deps.openSession?.(job.user);
    if (session === null) return;
    const { command, input } = splitCronCommand(job.command);
    const entryEnv = this.entryEnvironment(job);
    this.deps.syslog('CRON', `(${job.user}) CMD (${command})`);
    const env = { ...session?.environment, ...entryEnv };
    whenReady(this.deps.runner(command, { user: job.user, env, input, sessionPid: session?.pid }), (result) => {
      this.maybeMail(job, command, entryEnv, result);
      session?.close();
    });
  }

  private entryEnvironment(job: CronJob): Record<string, string> {
    const env = { ...job.env };
    env.SHELL ??= '/bin/sh';
    env.HOME ??= this.deps.homeFor(job.user);
    env.PATH ??= '/usr/bin:/bin';
    env.LOGNAME = job.user;
    return env;
  }

  private maybeMail(job: CronJob, command: string, env: Readonly<Record<string, string>>, result: CronRunResult): void {
    if (result.output === '') return;
    const recipient = env.MAILTO ?? job.user;
    if (env.MAILTO !== undefined && (recipient === '' || !this.isSafeAddress(job.user, recipient))) return;
    const sender = env.MAILFROM === undefined || env.MAILFROM === '' || !this.isSafeAddress(job.user, env.MAILFROM) ? 'root (Cron Daemon)' : env.MAILFROM;
    const status = this.deps.sendmail(job.user, [...MAILER_OPTIONS, recipient], this.formatMail(job, command, sender, recipient, env, result));
    if (status === null) this.deps.syslog('CRON', '(CRON) info (No MTA installed, discarding output)');
    else if (status !== 0) {
      const bytes = new TextEncoder().encode(result.output).length;
      const waitStatus = (status << 8).toString(16).padStart(4, '0');
      this.deps.syslog('CRON', `(${job.user}) MAIL (mailed ${bytes} byte${bytes === 1 ? '' : 's'} of output but got status 0x${waitStatus} from MTA#012)`);
    }
  }

  private isSafeAddress(user: string, address: string): boolean {
    if (/^[A-Za-z0-9][A-Za-z0-9@!:%\-.,_+]*$/.test(address)) return true;
    this.deps.syslog('CRON', `(${user}) UNSAFE MAIL (${address})`);
    return false;
  }

  private formatMail(
    job: CronJob, command: string, sender: string, recipient: string, env: Readonly<Record<string, string>>, result: CronRunResult,
  ): string {
    const [shortHostname] = this.deps.hostname().split('.');
    const headers = [
      `From: ${sender}`,
      `To: ${recipient}`,
      `Subject: Cron <${job.user}@${shortHostname}> ${command}${result.exitCode === 0 ? '' : ' (failed)'}`,
      'MIME-Version: 1.0',
      `Content-Type: ${env.CONTENT_TYPE ?? 'text/plain; charset=UTF-8'}`,
      `Content-Transfer-Encoding: ${env.CONTENT_TRANSFER_ENCODING ?? '8bit'}`,
      ...Object.entries(env).map(([name, value]) => `X-Cron-Env: <${name}=${value}>`),
      '',
    ];
    return `${headers.join('\n')}\n${result.output}`;
  }
}

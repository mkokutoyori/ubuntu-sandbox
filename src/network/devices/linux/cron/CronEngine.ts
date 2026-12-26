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
  deliverMail(recipient: string, body: string): void;
  homeFor(user: string): string;
  hostname(): string;
  now(): Date;
}

export const MINUTE_MS = 60_000;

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
    if (env.MAILTO === '' || result.output === '') return;
    const recipient = env.MAILTO ?? job.user;
    this.deps.deliverMail(recipient, this.formatMail(job, command, recipient, env, result));
  }

  private formatMail(
    job: CronJob, command: string, recipient: string, env: Readonly<Record<string, string>>, result: CronRunResult,
  ): string {
    const [shortHostname] = this.deps.hostname().split('.');
    const headers = [
      'From: root (Cron Daemon)',
      `To: ${recipient}`,
      `Subject: Cron <${job.user}@${shortHostname}> ${command}${result.exitCode === 0 ? '' : ' (failed)'}`,
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=UTF-8',
      'Content-Transfer-Encoding: 8bit',
      ...Object.entries(env).map(([name, value]) => `X-Cron-Env: <${name}=${value}>`),
      '',
    ];
    return `${headers.join('\n')}\n${result.output}`;
  }
}

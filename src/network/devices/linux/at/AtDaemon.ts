import { whenReady, type Eventual } from '@/events/Eventual';
import { AT_DAEMON_PID_FILE, isBatchQueue, readJobHeader, type AtJobFile, type AtJobHeader, type AtSpool } from './AtSpool';

const HIGHEST_LOAD_AVERAGE = 1.5;
const BATCH_INTERVAL_MS = 60_000;

export interface AtAccount {
  readonly name: string;
  readonly uid: number;
  readonly gid: number;
}

export interface AtSession {
  readonly pid: number;
  close(): void;
}

export interface AtDaemonHost {
  readonly spool: AtSpool;
  loadAverage(): number;
  account(uid: number): AtAccount | null;
  openSession(account: AtAccount): AtSession | null;
  runScript(script: string, account: AtAccount, gid: number, niceness: number, sessionPid: number): Eventual<string>;
  sendmail(sender: AtAccount, args: readonly string[], message: string): number | null;
  log(message: string): void;
}

export class AtDaemon {
  private nextBatch = 0;

  constructor(private readonly host: AtDaemonHost) {}

  scan(now: number): void {
    const due = this.host.spool.list().filter((job) => /^[A-Za-z]$/.test(job.queue) && job.runAt <= now && this.host.spool.isReady(job));
    for (const job of due) {
      if (!isBatchQueue(job.queue)) this.run(job);
    }
    const [batch] = due.filter(({ queue }) => isBatchQueue(queue)).sort((left, right) => (left.name < right.name ? -1 : 1));
    if (batch === undefined || this.nextBatch > now) return;
    this.nextBatch = now + BATCH_INTERVAL_MS;
    if (this.host.loadAverage() < HIGHEST_LOAD_AVERAGE) this.run(batch);
  }

  private run(job: AtJobFile): void {
    const { spool } = this.host;
    const script = spool.read(job);
    const running = spool.startRunning(job);
    const account = this.host.account(job.uid);
    const header = readJobHeader(script);
    const refusal = this.refusal(job, account, header);
    if (refusal !== null) this.host.log(refusal);
    const session = account === null || header === null || refusal !== null ? null : this.host.openSession(account);
    if (account === null || header === null || session === null) {
      spool.remove(running);
      return;
    }
    whenReady(this.host.runScript(script, account, header.gid, (job.queue.toLowerCase().charCodeAt(0) - 'a'.charCodeAt(0)) * 2, session.pid), (output) => {
      session.close();
      if (header.mail === 'always' || (header.mail === 'on-output' && output !== '')) {
        const message = `Subject: Output from your job ${String(job.number).padStart(8)}\nTo: ${header.mailTo}\n\n${output}`;
        if (this.host.sendmail(account, ['-i', header.mailTo], message) === null) this.host.log('Exec failed for mail command: No such file or directory');
      }
      spool.remove(running);
    });
  }

  private refusal(job: AtJobFile, account: AtAccount | null, header: AtJobHeader | null): string | null {
    const number = String(job.number).padStart(8);
    if (account === null) return `Userid ${job.uid} not found - aborting job ${number} (${job.name})`;
    if (header === null) return `File ${job.name} is in wrong format - aborting`;
    if (header.mailTo.startsWith('-')) return `illegal mail name ${header.mailTo} in job ${number} (${job.name})`;
    if (header.uid !== job.uid) return `Job ${number} (${job.name}) - userid ${header.uid} does not match file uid ${job.uid}`;
    return null;
  }
}

export function signalAtDaemon(files: { readFile(path: string): string | null }, processes: { get(pid: number): unknown }, wake: () => void): string {
  const pid = files.readFile(AT_DAEMON_PID_FILE);
  if (pid === null) return `Can't open ${AT_DAEMON_PID_FILE} to signal atd. No atd running?\n`;
  if (!/^\s*\d+/.test(pid)) return '';
  if (processes.get(Number.parseInt(pid, 10)) === undefined) return 'Warning: at daemon not running\n';
  wake();
  return '';
}

export const AT_JOB_DIRECTORY = '/var/spool/cron/atjobs';
export const AT_OUTPUT_DIRECTORY = '/var/spool/cron/atspool';
export const AT_SEQUENCE_FILE = `${AT_JOB_DIRECTORY}/.SEQ`;
export const AT_DAEMON_PID_FILE = '/run/atd.pid';
export const RUNNING_QUEUE = '=';

const DAEMON_ID = 1;
const JOB_FILE_MODE = 0o700;
const JOB_NUMBERS = 0xfffff;
const MINUTE_MS = 60_000;

export interface AtFileSystem {
  readFile(path: string): string | null;
  createFileAt(path: string, content: string, permissions: number, uid: number, gid: number): unknown;
  listDirectory(path: string): ReadonlyArray<{ readonly name: string }> | null;
  lstat(path: string): { readonly uid: number; readonly gid: number; readonly type: string; readonly permissions: number } | null;
  deleteFile(path: string): boolean;
  rename(from: string, to: string): boolean;
}

export interface AtJobFile {
  readonly name: string;
  readonly queue: string;
  readonly number: number;
  readonly runAt: number;
  readonly uid: number;
}

export interface AtJobHeader {
  readonly uid: number;
  readonly gid: number;
  readonly mailTo: string;
  readonly mail: 'on-output' | 'always' | 'never';
}

const MAIL_POLICIES: Readonly<Record<string, AtJobHeader['mail']>> = { '0': 'on-output', '1': 'always', '-1': 'never' };

const hex = (value: number, width: number): string => value.toString(16).padStart(width, '0');

export class AtSpool {
  constructor(private readonly fs: AtFileSystem) {}

  nextNumber(): number {
    const last = Number.parseInt(/^\s*([0-9a-f]{1,5})/i.exec(this.fs.readFile(AT_SEQUENCE_FILE) ?? '')?.[1] ?? '0', 16);
    const number = (1 + last) % JOB_NUMBERS;
    this.fs.createFileAt(AT_SEQUENCE_FILE, `${hex(number, 5)}\n`, 0o600, DAEMON_ID, DAEMON_ID);
    return number;
  }

  write(queue: string, number: number, runAt: number, uid: number, script: string): void {
    const name = `${queue}${hex(number, 5)}${hex(Math.floor(runAt / MINUTE_MS), 8)}`;
    this.fs.createFileAt(`${AT_JOB_DIRECTORY}/${name}`, script, JOB_FILE_MODE, uid, DAEMON_ID);
  }

  list(): AtJobFile[] {
    return (this.fs.listDirectory(AT_JOB_DIRECTORY) ?? []).flatMap(({ name }) => {
      const shape = /^(.)([0-9a-f]{5})([0-9a-f]{8})/i.exec(name);
      const inode = shape === null ? null : this.fs.lstat(`${AT_JOB_DIRECTORY}/${name}`);
      if (shape === null || inode === null || inode.type !== 'file') return [];
      return [{ name, queue: shape[1], number: Number.parseInt(shape[2], 16), runAt: Number.parseInt(shape[3], 16) * MINUTE_MS, uid: inode.uid }];
    }).sort((left, right) => left.runAt - right.runAt || left.number - right.number);
  }

  isReady(job: AtJobFile): boolean {
    return ((this.fs.lstat(`${AT_JOB_DIRECTORY}/${job.name}`)?.permissions ?? 0) & 0o100) !== 0;
  }

  read(job: AtJobFile): string {
    return this.fs.readFile(`${AT_JOB_DIRECTORY}/${job.name}`) ?? '';
  }

  remove(job: AtJobFile): boolean {
    return this.fs.deleteFile(`${AT_JOB_DIRECTORY}/${job.name}`);
  }

  startRunning(job: AtJobFile): AtJobFile {
    const name = `${RUNNING_QUEUE}${job.name.slice(1)}`;
    this.fs.rename(`${AT_JOB_DIRECTORY}/${job.name}`, `${AT_JOB_DIRECTORY}/${name}`);
    return { ...job, name, queue: RUNNING_QUEUE };
  }
}

export function readJobHeader(script: string): AtJobHeader | null {
  const shape = /^#!\/bin\/sh\n# atrun uid=(\d+) gid=(\d+)\n# mail +(\S+) (-?\d+)/.exec(script);
  return shape === null ? null : { uid: Number(shape[1]), gid: Number(shape[2]), mailTo: shape[3], mail: MAIL_POLICIES[shape[4]] ?? 'on-output' };
}

export function isBatchQueue(queue: string): boolean {
  return /^[A-Z]$/.test(queue) || queue === 'b';
}

export const JOB_TYPE = 'System.Management.Automation.Job';

export interface JobOrigin {
  readonly typeName: 'BackgroundJob' | 'RemoteJob';
  readonly location: string;
  readonly command: string;
}

export interface Job {
  origin?: JobOrigin;
  id: number;
  name: string;
  output: unknown[];
  durationMs: number;
  startedAt: number;
  completesAt: number;
}

export class JobTable {
  private readonly jobs = new Map<number, Job>();
  private nextId = 1;
  private recording = false;
  private recordedMs = 0;

  beginRecording(): void {
    this.recording = true;
    this.recordedMs = 0;
  }

  isRecording(): boolean { return this.recording; }

  recordSleep(ms: number): void {
    if (this.recording && ms > 0) this.recordedMs += ms;
  }

  endRecording(): number {
    const total = this.recordedMs;
    this.recording = false;
    this.recordedMs = 0;
    return total;
  }

  add(name: string | undefined, output: unknown[], durationMs: number, now: number, origin?: JobOrigin): Job {
    const id = this.nextId++;
    const job: Job = {
      id,
      name: name && name.length > 0 ? name : `Job${id}`,
      output,
      durationMs,
      startedAt: now,
      completesAt: now + durationMs,
      ...(origin === undefined ? {} : { origin }),
    };
    this.jobs.set(id, job);
    return job;
  }

  list(): Job[] {
    return [...this.jobs.values()].sort((a, b) => a.id - b.id);
  }

  get(id: number): Job | undefined {
    return this.jobs.get(id);
  }

  getByName(name: string): Job | undefined {
    const lc = name.toLowerCase();
    return this.list().find((j) => j.name.toLowerCase() === lc);
  }

  remove(id: number): boolean {
    return this.jobs.delete(id);
  }
}

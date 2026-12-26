/**
 * LinuxJobTable — per-shell job control table.
 *
 * Tracks background jobs spawned with `cmd &`. Mirrors bash semantics:
 *   - Each job has a monotonically incremented id (1, 2, 3...).
 *   - The most recently spawned (or fg'd → bg'd) job is "current" (%+),
 *     the previous one is "previous" (%-).
 *   - Jobs are removed when killed, fg'd to completion, or disowned.
 *
 * The table does NOT execute commands itself; it is a registry. The
 * shell decides what to actually run and when to remove entries.
 */
import { BackgroundOutput } from './BackgroundOutput';
import { LinuxJob, type JobState, type LinuxJobInit } from './LinuxJob';

export { LinuxJob };
export type { JobState };

/**
 * Backwards-compatible alias: external consumers used to import
 * `JobEntry` from this module. The rich {@link LinuxJob} class now
 * fills the role; keep the name as a structural type export.
 */
export type JobEntry = LinuxJob;

export class LinuxJobTable {
  private jobs = new Map<number, LinuxJob>();
  private nextId = 1;
  readonly output = new BackgroundOutput((pid) => this.findByPid(pid));
  private currentId: number | null = null;
  private previousId: number | null = null;
  private orphans: LinuxJob[] = [];

  /** Register a freshly spawned background job. Returns the LinuxJob. */
  add(pid: number, command: string, state: JobState = 'Running', extra: Partial<LinuxJobInit> = {}): LinuxJob {
    for (const told of this.list()) if (told.isFinished() && told.notified) this.retire(told.id);
    const id = this.nextId++;
    const job = new LinuxJob({ id, pid, command, state, ...extra });
    this.jobs.set(id, job);
    if (this.currentId !== null && this.jobs.get(this.currentId)?.isStopped()) {
      this.previousId = id;
    } else {
      this.previousId = this.currentId;
      this.currentId = id;
    }
    return job;
  }

  get(id: number): LinuxJob | undefined {
    return this.jobs.get(id);
  }

  /** Find the job whose backing process has this PID, if any. */
  findByPid(pid: number): LinuxJob | undefined {
    for (const job of this.jobs.values()) {
      if (job.pid === pid) return job;
    }
    return undefined;
  }

  /** All jobs ordered by id. */
  list(): LinuxJob[] {
    return Array.from(this.jobs.values()).sort((a, b) => a.id - b.id);
  }

  /** Remove a job by id; updates current/previous. */
  remove(id: number): boolean {
    if (!this.jobs.delete(id)) return false;
    if (this.currentId === id) {
      this.currentId = this.previousId;
      this.previousId = this.peekPrevious();
    } else if (this.previousId === id) {
      this.previousId = this.peekPrevious();
    }
    this.nextId = Math.max(0, ...this.jobs.keys()) + 1;
    return true;
  }

  abandon(id: number): void {
    const job = this.jobs.get(id);
    if (job === undefined || !this.remove(id)) return;
    if (job.isRunning()) this.orphans.push(job);
  }

  adoptOrphansOf(ended: LinuxJobTable): void {
    this.orphans.push(...ended.orphans, ...ended.list().filter((job) => job.isRunning()));
  }

  takeOrphans(over: (job: LinuxJob) => boolean): readonly LinuxJob[] {
    const taken = this.orphans.filter(over);
    if (taken.length > 0) this.orphans = this.orphans.filter((job) => !taken.includes(job));
    return taken;
  }

  retire(id: number): void {
    const job = this.jobs.get(id);
    if (job === undefined || job.retired) return;
    this.remove(id);
    job.id = -job.pid;
    job.retired = true;
    this.jobs.set(job.id, job);
  }

  /** Make `id` the current job (used by fg/bg). */
  promote(id: number): void {
    if (!this.jobs.has(id) || this.currentId === id) return;
    this.previousId = this.currentId;
    this.currentId = id;
  }

  resetCurrent(): void {
    const newest = (accepts: (job: LinuxJob) => boolean, except: number | null = null): number | null =>
      this.list().reverse().find((job) => job.id !== except && accepts(job))?.id ?? null;
    const stopped = (job: LinuxJob): boolean => job.isStopped();
    const running = (job: LinuxJob): boolean => job.isRunning();
    const chosen = [this.currentId, this.previousId].find((id) => id !== null && this.jobs.get(id)?.isStopped())
      ?? newest(stopped) ?? newest(running);
    if (chosen === null) return;
    this.currentId = chosen;
    this.previousId = newest(stopped, chosen) ?? newest(running, chosen);
  }

  isCurrent(id: number): boolean { return this.currentId === id; }
  isPrevious(id: number): boolean { return this.previousId === id; }

  resolve(spec: string): JobEntry | null {
    const found = this.search(spec);
    return found === 'ambiguous' ? null : found;
  }

  search(spec: string): JobEntry | 'ambiguous' | null {
    if (spec === '') return null;
    const word = spec.startsWith('%') ? spec.slice(1) : spec;
    const at = (id: number | null): JobEntry | null => (id === null ? null : this.jobs.get(id) ?? null);
    if (/^\d+$/.test(word)) return at(Number(word));
    if (word === '' || word[0] === '%' || word[0] === '+') return at(this.currentId);
    if (word[0] === '-') return at(this.previousId);
    const text = word.slice(1).toLowerCase();
    const matches = this.list().filter((job) => (word[0] === '?' ? job.command.toLowerCase().includes(text) : job.command.startsWith(word)));
    return matches.length > 1 ? 'ambiguous' : matches[0] ?? null;
  }

  private peekPrevious(): number | null {
    // Pick the highest id that isn't the current one.
    const ids = Array.from(this.jobs.keys())
      .filter(i => i > 0 && i !== this.currentId)
      .sort((a, b) => b - a);
    return ids[0] ?? null;
  }
}

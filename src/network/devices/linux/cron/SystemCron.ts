import { CRONTABS_DIRECTORY } from './CronSpool';
import { CronJob } from './CronSchedule';
import { parseCrontab } from './CrontabParser';
import type { CronSource } from './CronEngine';
import { TimeZone } from '../../../core/time/TimeZone';
import { partsAt } from '../../../core/time/TimeZoneRegistry';

interface SystemCronFs {
  readFile(path: string): string | null;
  listDirectory(path: string): Array<{ name: string }> | null;
  modifiedAt?(path: string): number | null;
}

export class SystemCron implements CronSource {
  private readonly loadedTables = new Map<string, number>();

  constructor(
    private readonly vfs: SystemCronFs,
    private readonly zone: () => TimeZone,
  ) {}

  private zoneOf(job: CronJob): TimeZone {
    return TimeZone.parse(job.env.CRON_TZ ?? '') ?? this.zone();
  }

  private collect(): CronJob[] {
    const jobs: CronJob[] = [];
    this.addFile('/etc/crontab', jobs);
    const dir = this.vfs.listDirectory('/etc/cron.d');
    if (dir) {
      for (const entry of [...dir].sort((a, b) => a.name.localeCompare(b.name))) {
        if (entry.name.startsWith('.')) continue;
        this.addFile(`/etc/cron.d/${entry.name}`, jobs);
      }
    }
    // Per-user crontabs (`crontab -e` / `crontab -`), one file per user,
    // named after its owner — no user column in the file itself, unlike
    // /etc/crontab and /etc/cron.d/*.
    const userDir = this.vfs.listDirectory(CRONTABS_DIRECTORY);
    if (userDir) {
      for (const entry of [...userDir].sort((a, b) => a.name.localeCompare(b.name))) {
        if (entry.name.startsWith('.')) continue;
        this.addFile(`${CRONTABS_DIRECTORY}/${entry.name}`, jobs, entry.name);
      }
    }
    return jobs;
  }

  private addFile(path: string, out: CronJob[], fixedUser?: string): void {
    const content = this.vfs.readFile(path);
    if (content === null) return;
    const parsed = parseCrontab(content, { withUser: !fixedUser });
    for (const e of parsed.entries) {
      out.push(new CronJob(e.schedule, e.command, fixedUser ?? e.user ?? 'root', e.rawLine, e.env, path));
    }
  }

  reloadedTables(): string[] {
    const modifiedAt = this.vfs.modifiedAt;
    if (modifiedAt === undefined) return [];
    const present = new Map<string, number>();
    for (const entry of this.vfs.listDirectory(CRONTABS_DIRECTORY) ?? []) {
      if (entry.name.startsWith('.') || entry.name.startsWith('tmp.')) continue;
      const mtime = modifiedAt.call(this.vfs, `${CRONTABS_DIRECTORY}/${entry.name}`);
      if (mtime !== null) present.set(entry.name, mtime);
    }
    const reloaded = [...present].filter(([user, mtime]) => this.loadedTables.has(user) && this.loadedTables.get(user) !== mtime).map(([user]) => user);
    this.loadedTables.clear();
    for (const [user, mtime] of present) this.loadedTables.set(user, mtime);
    return reloaded.sort((a, b) => a.localeCompare(b));
  }

  dueJobs(at: Date): CronJob[] {
    return this.collect().filter((j) => !j.schedule.isReboot
      && j.schedule.isDue(partsAt(this.zoneOf(j), at.getTime())));
  }

  rebootJobs(): CronJob[] {
    return this.collect().filter((j) => j.schedule.isReboot);
  }
}

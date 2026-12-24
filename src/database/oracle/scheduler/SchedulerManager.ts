import type { OracleDatabase } from '../OracleDatabase';
import { OracleError } from '../../engine/types/DatabaseError';
import { instantMsOf } from '../functions/dateSupport';
import { hostZoneOf } from '../time/OracleHostClock';
import { nextOccurrenceAfter, parseCalendarExpression } from './CalendarExpression';
import { SchedulerJob, SchedulerJobRun, type SchedulerJobFields, type SchedulerJobInit, type JobType } from './SchedulerJob';

export interface SchedulerProgram {
  owner: string;
  name: string;
  type: JobType;
  action: string;
  numberOfArguments: number;
  enabled: boolean;
  comments: string;
}

export interface SchedulerSchedule {
  owner: string;
  name: string;
  startDate: Date | null;
  endDate: Date | null;
  repeatInterval: string | null;
  comments: string;
}

export interface SchedulerContents {
  programs: SchedulerProgram[];
  schedules: SchedulerSchedule[];
  jobs: SchedulerJobFields[];
  runs: SchedulerJobRun[];
}

export class SchedulerManager {
  private programs = new Map<string, SchedulerProgram>();
  private schedules = new Map<string, SchedulerSchedule>();

  private jobs = new Map<string, SchedulerJob>();
  private runs: SchedulerJobRun[] = [];
  private nextRunId = 1;
  private maxRunHistory = 2000;

  constructor(private readonly db: OracleDatabase) {}

  private nowMs(): number {
    return this.db.instance.hostClock().nowMs();
  }

  private now(): Date {
    return new Date(this.nowMs());
  }

  instantOf(text: string | null | undefined): Date | null {
    const trimmed = (text ?? '').trim();
    if (trimmed.length === 0) return null;
    if (/^(SYSDATE|SYSTIMESTAMP|CURRENT_DATE|CURRENT_TIMESTAMP)$/i.test(trimmed)) return this.now();
    const literal = /^(?:TIMESTAMP|DATE)\s+'([^']*)'$/i.exec(trimmed);
    const ms = instantMsOf(literal === null ? trimmed : literal[1], hostZoneOf(this.db.instance.hostClock()));
    return ms === null ? null : new Date(ms);
  }

  private nextRunFor(job: SchedulerJob, afterMs: number): Date | null {
    if (!job.enabled) return null;
    const referenceMs = (job.startDate ?? job.createdAt).getTime();
    if (job.repeatInterval === null || job.repeatInterval.trim().length === 0) {
      return job.runCount > 0 ? null : (job.startDate !== null && job.startDate.getTime() > afterMs ? job.startDate : this.now());
    }
    const expression = parseCalendarExpression(job.repeatInterval);
    if (expression === null) {
      throw new OracleError(27419, 'unable to determine valid execution date from repeat interval');
    }
    const notBefore = job.startDate !== null && job.startDate.getTime() > afterMs ? job.startDate.getTime() - 1 : afterMs;
    const next = nextOccurrenceAfter(expression, notBefore, referenceMs, hostZoneOf(this.db.instance.hostClock()));
    if (next === null) {
      throw new OracleError(27419, 'unable to determine valid execution date from repeat interval');
    }
    return job.endDate !== null && next > job.endDate.getTime() ? null : new Date(next);
  }

  private reschedule(job: SchedulerJob): void {
    job.nextRunDate = this.nextRunFor(job, this.nowMs());
  }

  createProgram(program: SchedulerProgram): SchedulerProgram {
    const key = `${program.owner}.${program.name}`;
    if (this.programs.has(key)) throw new OracleError(27477, `"${program.owner}"."${program.name}" already exists`);
    this.programs.set(key, program);
    return program;
  }

  getProgram(owner: string, name: string): SchedulerProgram | undefined {
    return this.programs.get(`${owner.toUpperCase()}.${name.toUpperCase()}`);
  }

  getAllPrograms(): readonly SchedulerProgram[] { return [...this.programs.values()]; }

  dropProgram(owner: string, name: string, force: boolean): void {
    const key = `${owner.toUpperCase()}.${name.toUpperCase()}`;
    if (!this.programs.has(key)) throw new OracleError(27476, `"${owner.toUpperCase()}"."${name.toUpperCase()}" does not exist`);
    const users = this.getAllJobs().filter(j => j.programOwner === owner.toUpperCase() && j.programName === name.toUpperCase());
    if (users.length > 0 && !force) throw new OracleError(27479, `Cannot drop "${owner.toUpperCase()}"."${name.toUpperCase()}" because other objects depend on it`);
    this.programs.delete(key);
  }

  createSchedule(schedule: SchedulerSchedule): SchedulerSchedule {
    const key = `${schedule.owner}.${schedule.name}`;
    if (this.schedules.has(key)) throw new OracleError(27477, `"${schedule.owner}"."${schedule.name}" already exists`);
    this.schedules.set(key, schedule);
    return schedule;
  }

  getSchedule(owner: string, name: string): SchedulerSchedule | undefined {
    return this.schedules.get(`${owner.toUpperCase()}.${name.toUpperCase()}`);
  }

  getAllSchedules(): readonly SchedulerSchedule[] { return [...this.schedules.values()]; }

  dropSchedule(owner: string, name: string, force: boolean): void {
    const key = `${owner.toUpperCase()}.${name.toUpperCase()}`;
    if (!this.schedules.has(key)) throw new OracleError(27476, `"${owner.toUpperCase()}"."${name.toUpperCase()}" does not exist`);
    const users = this.getAllJobs().filter(j => j.scheduleOwner === owner.toUpperCase() && j.scheduleName === name.toUpperCase());
    if (users.length > 0 && !force) throw new OracleError(27479, `Cannot drop "${owner.toUpperCase()}"."${name.toUpperCase()}" because other objects depend on it`);
    this.schedules.delete(key);
  }

  private refreshFromNamedObjects(job: SchedulerJob): void {
    const program = job.programName !== null ? this.getProgram(job.programOwner ?? job.owner, job.programName) : undefined;
    if (program) { job.jobType = program.type; job.jobAction = program.action; }
    const schedule = job.scheduleName !== null ? this.getSchedule(job.scheduleOwner ?? job.owner, job.scheduleName) : undefined;
    if (schedule) {
      job.repeatInterval = schedule.repeatInterval;
      job.startDate = schedule.startDate;
      job.endDate = schedule.endDate;
    }
  }

  private resolveNamed(owner: string, raw: string | null | undefined): { owner: string; name: string } | null {
    if (!raw) return null;
    const parts = raw.split('.');
    return parts.length === 2
      ? { owner: parts[0].toUpperCase(), name: parts[1].toUpperCase() }
      : { owner: owner.toUpperCase(), name: raw.toUpperCase() };
  }

  createJob(init: SchedulerJobInit): SchedulerJob {
    const program = this.resolveNamed(init.owner, init.programName);
    const schedule = this.resolveNamed(init.owner, init.scheduleName);
    if (program && !this.getProgram(program.owner, program.name)) throw new OracleError(27476, `"${program.owner}"."${program.name}" does not exist`);
    if (schedule && !this.getSchedule(schedule.owner, schedule.name)) throw new OracleError(27476, `"${schedule.owner}"."${schedule.name}" does not exist`);
    if (this.jobs.has(`${init.owner.toUpperCase()}.${init.jobName.toUpperCase()}`)) throw new OracleError(27477, `"${init.owner.toUpperCase()}"."${init.jobName.toUpperCase()}" already exists`);
    const job = new SchedulerJob({ ...init, programName: program?.name ?? null, scheduleName: schedule?.name ?? null, createdAt: init.createdAt ?? this.now() });
    job.programOwner = program?.owner ?? null;
    job.scheduleOwner = schedule?.owner ?? null;
    this.refreshFromNamedObjects(job);
    this.reschedule(job);
    this.jobs.set(`${job.owner}.${job.jobName}`, job);
    return job;
  }

  dropJob(owner: string, jobName: string): boolean {
    return this.jobs.delete(`${owner.toUpperCase()}.${jobName.toUpperCase()}`);
  }

  hasJob(owner: string, jobName: string): boolean {
    return this.lookup(owner, jobName) !== undefined && this.lookup(owner, jobName) !== null;
  }

  isJobAttribute(attribute: string): boolean {
    return ['JOB_ACTION', 'REPEAT_INTERVAL', 'START_DATE', 'END_DATE', 'ENABLED', 'COMMENTS', 'DATABASE_ROLE', 'MAX_RUN_DURATION', 'MAX_RUNS', 'MAX_FAILURES', 'AUTO_DROP'].includes(attribute);
  }

  requireJob(owner: string, jobName: string): SchedulerJob {
    const job = this.lookup(owner, jobName);
    if (!job) throw new OracleError(27475, `unknown job "${owner.toUpperCase()}"."${jobName.toUpperCase()}"`);
    return job;
  }

  enableJob(owner: string, jobName: string): boolean {
    const j = this.lookup(owner, jobName);
    if (!j) return false;
    j.enable();
    this.reschedule(j);
    return true;
  }

  disableJob(owner: string, jobName: string): boolean {
    const j = this.lookup(owner, jobName);
    if (!j) return false;
    j.disable();
    j.nextRunDate = null;
    return true;
  }

  setAttribute(owner: string, jobName: string, attribute: string, value: string | Date | number | boolean): boolean {
    const j = this.lookup(owner, jobName);
    if (!j) return false;
    const attr = attribute.toUpperCase();
    switch (attr) {
      case 'JOB_ACTION':       j.jobAction = String(value); break;
      case 'REPEAT_INTERVAL':  j.repeatInterval = value === null ? null : String(value); break;
      case 'START_DATE':       j.startDate = value instanceof Date ? value : this.instantOf(String(value)); break;
      case 'END_DATE':         j.endDate = value instanceof Date ? value : this.instantOf(String(value)); break;
      case 'ENABLED':          if (value) j.enable(); else j.disable(); break;
      case 'COMMENTS':         j.comments = String(value); break;
      case 'DATABASE_ROLE': {
        const role = String(value).toUpperCase();
        if (role !== 'PRIMARY' && role !== 'LOGICAL STANDBY') return false;
        j.databaseRole = role;
        break;
      }
      case 'MAX_RUN_DURATION': j.maxRunDuration = Number(value); break;
      case 'MAX_RUNS':         j.maxRuns = Number(value); break;
      case 'MAX_FAILURES':     j.maxFailures = Number(value); break;
      case 'AUTO_DROP':        j.autoDrop = /^true$/i.test(String(value)); break;
    }
    if (attr === 'REPEAT_INTERVAL' || attr === 'START_DATE' || attr === 'END_DATE' || attr === 'ENABLED') this.reschedule(j);
    return true;
  }

  runJob(owner: string, jobName: string, useCurrentSession: boolean = true, manual: boolean = false): SchedulerJobRun | null {
    const j = this.lookup(owner, jobName);
    if (!j) return null;
    const stateBefore = j.state;
    const runCountBefore = j.runCount;
    this.refreshFromNamedObjects(j);
    const startedAt = this.now();
    j.recordStart(startedAt);
    let status: 'SUCCEEDED' | 'FAILED' = 'SUCCEEDED';
    let errorCode = 0;
    let errorMessage: string | null = null;
    let output = '';
    try {
      if (j.jobType === 'EXECUTABLE') {
        const res = this.db.instance.runOsCommand(j.jobAction);
        if (!res) {
          status = 'FAILED';
          errorCode = 27370;
          errorMessage = 'ORA-27370: job slave failed to launch a job of type EXECUTABLE';
        } else {
          output = res.output;
          if (res.exitCode !== 0) {
            status = 'FAILED';
            errorCode = 27369;
            errorMessage = `ORA-27369: job of type EXECUTABLE failed with exit code: ${res.exitCode}`;
          }
        }
      } else {
        const { executor } = this.db.connectAsSysdba();
        try {
          // STORED_PROCEDURE jobs carry a bare procedure/package name in
          // job_action — Oracle invokes it as a call. PLSQL_BLOCK jobs
          // already carry an executable statement / anonymous block.
          const action = j.jobType === 'STORED_PROCEDURE'
            ? `CALL ${j.jobAction.replace(/;\s*$/, '')}()`
            : /^\s*(begin|declare)\b/i.test(j.jobAction) ? j.jobAction : `BEGIN ${j.jobAction} END;`;
          const result = executor.withDefinerRights(j.owner, () => this.db.executeSql(executor, action));
          const message = result.message ?? '';
          // PL/SQL / SQL errors surface in the result message (ORA-/PLS-),
          // not as thrown exceptions, so the slave must inspect it: a job
          // whose action raised an error is FAILED, not SUCCEEDED.
          const oraErr = /\b(?:ORA|PLS)-(\d{4,5})\b/.exec(message);
          if (oraErr) {
            status = 'FAILED';
            errorCode = parseInt(oraErr[1], 10);
            errorMessage = message;
          }
        } finally {
          const sid = (executor as unknown as { _sessionId?: string })._sessionId;
          if (sid) this.db.disconnect(parseInt(sid, 10));
        }
      }
    } catch (e: unknown) {
      status = 'FAILED';
      errorMessage = e instanceof Error ? e.message : String(e);
      const m = errorMessage.match(/ORA-(\d+)/);
      errorCode = m ? parseInt(m[1], 10) : 600;
    }
    const endedAt = this.now();
    j.recordEnd(endedAt, status === 'SUCCEEDED');
    if (manual) { j.state = stateBefore; j.runCount = runCountBefore; } else j.nextRunDate = j.state === 'SCHEDULED' ? this.nextRunFor(j, endedAt.getTime()) : null;
    const run = new SchedulerJobRun({
      runId: this.nextRunId++, owner: j.owner, jobName: j.jobName,
      status, startedAt, endedAt, errorCode, errorMessage, output,
    });
    this.runs.push(run);
    if (this.runs.length > this.maxRunHistory) this.runs.splice(0, this.runs.length - this.maxRunHistory);
    this.db.instance.getBus().publish({
      topic: 'oracle.scheduler.job-run' as never,
      payload: {
        deviceId: this.db.instance.getDeviceId(),
        sid: this.db.instance.config.sid,
        owner: j.owner, jobName: j.jobName, runId: run.runId,
        status, durationMs: run.durationMs, timestamp: endedAt,
      } as never,
    });
    void useCurrentSession;
    if (!manual && j.autoDrop && j.state === 'COMPLETED' && j.enabled && !j.repeatInterval) this.jobs.delete(`${j.owner}.${j.jobName}`);
    return run;
  }

  sweep(now: Date = this.now()): number {
    let executed = 0;
    for (const j of this.jobs.values()) {
      if (!j.enabled) continue;
      if (j.state === 'RUNNING' || j.state === 'BROKEN') continue;
      if (!j.nextRunDate) continue;
      if (j.nextRunDate.getTime() > now.getTime()) continue;
      if (j.endDate && j.endDate.getTime() < now.getTime()) continue;
      if (j.maxRuns && j.runCount >= j.maxRuns) continue;
      if (!this.runsInCurrentRole(j)) continue;
      this.runJob(j.owner, j.jobName);
      executed++;
    }
    return executed;
  }

  private runsInCurrentRole(job: SchedulerJob): boolean {
    return job.databaseRole === 'ALL' || (job.databaseRole === 'PRIMARY' && this.db.instance.databaseRole === 'PRIMARY');
  }

  getJob(owner: string, jobName: string): SchedulerJob | undefined { return this.lookup(owner, jobName); }
  getAllJobs(): readonly SchedulerJob[] { return [...this.jobs.values()]; }
  getAllRuns(): readonly SchedulerJobRun[] { return this.runs; }

  contents(): SchedulerContents {
    return { programs: [...this.programs.values()], schedules: [...this.schedules.values()], jobs: [...this.jobs.values()], runs: [...this.runs] };
  }

  adoptContents(contents: SchedulerContents): void {
    this.programs = new Map(contents.programs.map(program => [`${program.owner}.${program.name}`, program]));
    this.schedules = new Map(contents.schedules.map(schedule => [`${schedule.owner}.${schedule.name}`, schedule]));
    this.jobs = new Map(contents.jobs.map(fields => [`${fields.owner}.${fields.jobName}`, SchedulerJob.withFields(fields)]));
    this.runs = contents.runs.map(run => new SchedulerJobRun(run));
    this.nextRunId = Math.max(0, ...this.runs.map(run => run.runId)) + 1;
  }
  getRunsForJob(owner: string, jobName: string): SchedulerJobRun[] {
    const o = owner.toUpperCase(), j = jobName.toUpperCase();
    return this.runs.filter(r => r.owner === o && r.jobName === j);
  }

  private lookup(owner: string, jobName: string): SchedulerJob | undefined {
    return this.jobs.get(`${owner.toUpperCase()}.${jobName.toUpperCase()}`);
  }
}

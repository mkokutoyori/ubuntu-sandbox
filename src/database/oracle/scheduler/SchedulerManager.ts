import type { OracleDatabase } from '../OracleDatabase';
import { OracleError } from '../../engine/types/DatabaseError';
import { ORACLE_ERRORS, oracleErrorCode } from '../OracleConfig';
import { oracleFailure } from '../OracleFailure';
import { instantMsOf } from '../functions/dateSupport';
import { hostTimestampTzText, hostZoneOf } from '../time/OracleHostClock';
import type { NlsSettings } from '../nls/NlsSettings';
import { JobBlock, type JobBlockOutcome } from './JobBlock';
import { calendarClockOf, type CalendarClock } from './CalendarEvaluator';
import { type RepeatIntervalKind, RepeatIntervals } from './RepeatIntervals';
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
  lastQueueNumber?: number;
}

export class SchedulerManager {
  private programs = new Map<string, SchedulerProgram>();
  private schedules = new Map<string, SchedulerSchedule>();

  private jobs = new Map<string, SchedulerJob>();
  private runs: SchedulerJobRun[] = [];
  private nextRunId = 1;
  private maxRunHistory = 2000;
  private lastQueueNumber = 0;
  private readonly finishedQueueNumbers = new Set<number>();

  readonly intervals = new RepeatIntervals({
    evaluate: (owner, expression) => this.db.evaluateScalar(owner, expression),
    instantOf: text => this.instantOf(text),
    find: (owner, name) => {
      const schedule = this.getSchedule(owner, name);
      return schedule && { repeatInterval: schedule.repeatInterval, startMs: schedule.startDate?.getTime() ?? null, endMs: schedule.endDate?.getTime() ?? null };
    },
    clock: () => this.clock(),
    nowMs: () => this.nowMs(),
  });

  constructor(private readonly db: OracleDatabase) {}

  private clock(): CalendarClock {
    return calendarClockOf(hostZoneOf(this.db.instance.hostClock()));
  }

  intervalKindOf(job: SchedulerJob): RepeatIntervalKind {
    return this.intervals.kindOf(job.repeatInterval ?? '', job.scheduleOwner ?? job.owner);
  }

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
    const owner = job.scheduleOwner ?? job.owner;
    if (this.intervals.kindOf(job.repeatInterval, owner) === 'PLSQL') {
      return job.runCount > 0 ? this.intervals.plsqlDate(job.repeatInterval, owner) : (job.startDate ?? this.now());
    }
    const next = this.intervals.calendarDateAfter(job.repeatInterval, owner, afterMs, referenceMs);
    return job.endDate !== null && next > job.endDate.getTime() ? null : new Date(next);
  }

  private reschedule(job: SchedulerJob): void {
    let afterMs = this.nowMs();
    const calendarJob = job.enabled && job.scheduleName === null && (job.repeatInterval ?? '') !== '' && this.intervalKindOf(job) === 'CALENDAR';
    if (calendarJob && job.startDate === null) job.startDate = new Date(afterMs--);
    job.nextRunDate = this.nextRunFor(job, afterMs);
  }

  currentTime(): Date { return new Date(Math.floor(this.nowMs() / 1000) * 1000); }

  nextQueueNumber(): number { return ++this.lastQueueNumber; }

  dueDateOf(job: SchedulerJob, given: Date): Date {
    const now = this.now();
    return given.getTime() >= now.getTime() - 1000 ? given : this.queuePlan(job, now).nextDate ?? now;
  }

  queuedJob(number: number): SchedulerJob | undefined {
    return this.getAllJobs().find(job => job.queueNumber === number);
  }

  hasFinished(number: number): boolean { return this.finishedQueueNumbers.has(number); }

  putBack(job: SchedulerJob): void {
    this.jobs.set(`${job.owner}.${job.jobName}`, job);
  }

  namedObjects(): readonly { readonly owner: string; readonly name: string; readonly type: 'JOB' | 'PROGRAM' | 'SCHEDULE' }[] {
    return [
      ...this.getAllJobs().map(({ owner, jobName }) => ({ owner, name: jobName, type: 'JOB' as const })),
      ...this.getAllPrograms().map(({ owner, name }) => ({ owner, name, type: 'PROGRAM' as const })),
      ...this.getAllSchedules().map(({ owner, name }) => ({ owner, name, type: 'SCHEDULE' as const })),
    ];
  }

  createProgram(program: SchedulerProgram): SchedulerProgram {
    const key = `${program.owner}.${program.name}`;
    if (this.programs.has(key)) throw oracleFailure(ORACLE_ERRORS.ORA_27477, program.owner, program.name);
    this.programs.set(key, program);
    return program;
  }

  getProgram(owner: string, name: string): SchedulerProgram | undefined {
    return this.programs.get(`${owner.toUpperCase()}.${name.toUpperCase()}`);
  }

  getAllPrograms(): readonly SchedulerProgram[] { return [...this.programs.values()]; }

  dropProgram(owner: string, name: string, force: boolean): void {
    const key = `${owner.toUpperCase()}.${name.toUpperCase()}`;
    if (!this.programs.has(key)) throw oracleFailure(ORACLE_ERRORS.ORA_27476, owner.toUpperCase(), name.toUpperCase());
    const users = this.getAllJobs().filter(j => j.programOwner === owner.toUpperCase() && j.programName === name.toUpperCase());
    if (users.length > 0 && !force) throw oracleFailure(ORACLE_ERRORS.ORA_27479, owner.toUpperCase(), name.toUpperCase());
    this.programs.delete(key);
  }

  createSchedule(schedule: SchedulerSchedule): SchedulerSchedule {
    if (schedule.repeatInterval !== null) this.intervals.requireValidCalendar(schedule.repeatInterval, schedule.owner);
    else if (schedule.startDate === null) throw oracleFailure(ORACLE_ERRORS.ORA_27491);
    const key = `${schedule.owner}.${schedule.name}`;
    if (this.schedules.has(key)) throw oracleFailure(ORACLE_ERRORS.ORA_27477, schedule.owner, schedule.name);
    this.schedules.set(key, schedule);
    return schedule;
  }

  getSchedule(owner: string, name: string): SchedulerSchedule | undefined {
    return this.schedules.get(`${owner.toUpperCase()}.${name.toUpperCase()}`);
  }

  getAllSchedules(): readonly SchedulerSchedule[] { return [...this.schedules.values()]; }

  dropSchedule(owner: string, name: string, force: boolean): void {
    const key = `${owner.toUpperCase()}.${name.toUpperCase()}`;
    if (!this.schedules.has(key)) throw oracleFailure(ORACLE_ERRORS.ORA_27476, owner.toUpperCase(), name.toUpperCase());
    const dropped = { owner: owner.toUpperCase(), name: name.toUpperCase() };
    const users = this.getAllJobs().filter(job => (job.scheduleName === null
      ? this.intervals.namesSchedule(job.repeatInterval ?? '', job.owner, dropped)
      : job.scheduleOwner === dropped.owner && job.scheduleName === dropped.name));
    if (users.length > 0 && !force) throw oracleFailure(ORACLE_ERRORS.ORA_27479, owner.toUpperCase(), name.toUpperCase());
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
    if (program && !this.getProgram(program.owner, program.name)) throw oracleFailure(ORACLE_ERRORS.ORA_27476, program.owner, program.name);
    if (schedule && !this.getSchedule(schedule.owner, schedule.name)) throw oracleFailure(ORACLE_ERRORS.ORA_27476, schedule.owner, schedule.name);
    if (this.jobs.has(`${init.owner.toUpperCase()}.${init.jobName.toUpperCase()}`)) throw oracleFailure(ORACLE_ERRORS.ORA_27477, init.owner.toUpperCase(), init.jobName.toUpperCase());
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
    if (!job) throw oracleFailure(ORACLE_ERRORS.ORA_27475, owner.toUpperCase(), jobName.toUpperCase());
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
    const { state, runCount, failureCount, lastStartDate, lastEndDate, lastRunDurationMs } = j;
    this.refreshFromNamedObjects(j);
    const startedAt = this.now();
    j.recordStart(startedAt);
    let status: 'SUCCEEDED' | 'FAILED' = 'SUCCEEDED';
    let errorCode = 0;
    let errorMessage: string | null = null;
    let output = '';
    const plan = j.queueNumber === null || manual ? null : this.queuePlan(j, startedAt);
    let outcome: JobBlockOutcome = { nextDate: plan?.nextDate ?? null, broken: false };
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
          const nls = (executor.getContext().session as { nls?: NlsSettings } | undefined)?.nls;
          if (j.nlsEnvironment !== null) nls?.adopt(j.nlsEnvironment);
          const block = j.jobType === 'STORED_PROCEDURE' ? null : new JobBlock(j, this.db.catalog.jobObjectId(j.owner, j.jobName), outcome.nextDate, at => hostTimestampTzText(this.db.instance.hostClock(), at.getTime()));
          executor.sqlplusBinds = block?.binds ?? null;
          const action = block?.source ?? `CALL ${j.jobAction.replace(/;\s*$/, '')}()`;
          const result = executor.withDefinerRights(j.owner, () => this.db.executeSql(executor, action, block?.text));
          const message = result.message ?? '';
          // PL/SQL / SQL errors surface in the result message (ORA-/PLS-),
          // not as thrown exceptions, so the slave must inspect it: a job
          // whose action raised an error is FAILED, not SUCCEEDED.
          const oraErr = /\b(?:ORA|PLS)-(\d{4,5})\b/.exec(message);
          if (oraErr) {
            status = 'FAILED';
            errorCode = parseInt(oraErr[1], 10);
            errorMessage = message;
          } else if (block !== null) outcome = block.outcome(value => this.instantOf(value));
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
    if (manual) {
      j.state = state;
      j.runCount = runCount;
      if (j.queueNumber !== null) Object.assign(j, { failureCount, lastStartDate, lastEndDate, lastRunDurationMs });
    } else if (plan !== null) {
      if (plan.refusal !== null) {
        status = 'FAILED';
        errorCode = oracleErrorCode(plan.refusal);
        errorMessage = plan.refusal;
      }
      this.requeue(j, outcome, plan.refusal !== null);
    } else {
      const refusal = j.state === 'SCHEDULED' ? this.planNextRun(j, endedAt) : null;
      if (j.state !== 'SCHEDULED' && j.state !== 'BROKEN') j.nextRunDate = null;
      if (refusal !== null) {
        status = 'FAILED';
        errorCode = oracleErrorCode(refusal);
        errorMessage = refusal;
      }
    }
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

  private queuePlan(job: SchedulerJob, startedAt: Date): { readonly nextDate: Date | null; readonly refusal: string | null } {
    const interval = job.repeatInterval;
    if (interval === null) return { nextDate: null, refusal: null };
    try {
      return { nextDate: this.intervals.kindOf(interval, job.owner) === 'PLSQL'
        ? this.intervals.plsqlDate(interval, job.owner)
        : new Date(this.intervals.calendarDateAfter(interval, job.owner, startedAt.getTime(), (job.startDate ?? startedAt).getTime())), refusal: null };
    } catch (error) {
      if (!(error instanceof OracleError)) throw error;
      return { nextDate: null, refusal: error.message };
    }
  }

  private requeue(job: SchedulerJob, { nextDate, broken }: JobBlockOutcome, refused: boolean): void {
    if (broken) {
      job.disable();
      job.nextRunDate = this.now();
    } else if (refused) {
      job.state = 'BROKEN';
      job.nextRunDate = null;
    } else if (nextDate === null) {
      this.dropJob(job.owner, job.jobName);
      if (job.queueNumber !== null) this.finishedQueueNumbers.add(job.queueNumber);
    } else {
      job.state = 'SCHEDULED';
      job.nextRunDate = nextDate;
    }
  }

  private planNextRun(job: SchedulerJob, endedAt: Date): string | null {
    try {
      const next = this.nextRunFor(job, endedAt.getTime());
      if (next === null && this.intervalKindOf(job) === 'PLSQL') job.state = 'BROKEN';
      else job.nextRunDate = next;
      return null;
    } catch (error) {
      if (!(error instanceof OracleError)) throw error;
      job.state = 'BROKEN';
      return error.message;
    }
  }

  sweep(now: Date = this.now()): number {
    if (Number(this.db.instance.getParameter('job_queue_processes')) === 0) return 0;
    let executed = 0;
    for (const j of this.jobs.values()) {
      if (!j.enabled || j.uncommitted) continue;
      if (j.instanceId > 1) continue;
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
    return { programs: [...this.programs.values()], schedules: [...this.schedules.values()], jobs: [...this.jobs.values()], runs: [...this.runs], lastQueueNumber: this.lastQueueNumber };
  }

  adoptContents(contents: SchedulerContents): void {
    this.programs = new Map(contents.programs.map(program => [`${program.owner}.${program.name}`, program]));
    this.schedules = new Map(contents.schedules.map(schedule => [`${schedule.owner}.${schedule.name}`, schedule]));
    this.jobs = new Map(contents.jobs.map(fields => [`${fields.owner}.${fields.jobName}`, SchedulerJob.withFields(fields)]));
    this.runs = contents.runs.map(run => new SchedulerJobRun(run));
    this.lastQueueNumber = contents.lastQueueNumber ?? 0;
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

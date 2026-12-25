import { OracleError } from '../../engine/types/DatabaseError';
import { ORACLE_ERRORS, oracleError, oracleErrorCode } from '../OracleConfig';
import type { TransactionalChange } from '../transaction/TransactionManager';
import { oracleFailure } from '../OracleFailure';
import { packageFailure, withinPackage } from '../packages/packageFailure';
import type { SchedulerJob } from './SchedulerJob';
import type { SchedulerManager } from './SchedulerManager';

export interface JobQueueSession {
  readonly schema: string;
  readonly user: string;
  readonly nlsEnvironment: Readonly<Record<string, string>>;
  readonly mayCreateJobs: boolean;
  readonly mayManageAnyJob: boolean;
  enlist(change: TransactionalChange): void;
  commit(): void;
}

export interface SubmittedJob {
  readonly what: string | null;
  readonly nextDate: Date | null;
  readonly interval: string | null;
}

const JOB_NAME_PREFIX = 'DBMS_JOB$_';
const RAISED = withinPackage('DBMS_SYS_ERROR', 86);
const UNKNOWN_JOB_LINE = 9380;
const UNREACHABLE_JOB_LINE = 9385;
const UNKNOWN_JOB_AT_RUN_LINE = 9224;
const REFUSED = [withinPackage('DBMS_ISCHED', 9387), withinPackage('DBMS_ISCHED', 9376)];
const DUPLICATE_KEY = [withinPackage('DBMS_ISCHED', 9387), withinPackage('DBMS_ISCHED', 9366)];
const CREATION = [withinPackage('DBMS_ISCHED', 175), withinPackage('DBMS_ISCHED', 9302)];
const NUMBERING = [withinPackage('DBMS_ISCHED', 9146), withinPackage('DBMS_ISCHED', 9298)];
const EXECUTION = [withinPackage('DBMS_ISCHED', 9232), withinPackage('DBMS_ISCHED', 242), withinPackage('DBMS_ISCHED', 9217)];
const attributeChange = (line: number): string[] => [withinPackage('DBMS_ISCHED', 3310), withinPackage('DBMS_ISCHED', line)];
const callers = (internal: number, ...lines: readonly number[]): string[] => [withinPackage('DBMS_IJOB', internal), ...lines.map(line => withinPackage('DBMS_JOB', line))];
const isEmptyInterval = (interval: string | null): boolean => interval === null || /^\s*null\s*$/i.test(interval);
const linesOf = (error: OracleError): string[] => (/^ORA-\d+: /.test(error.message) ? error.message : `${error.code}: ${error.message}`).split('\n');

export class JobQueue {
  constructor(private readonly scheduler: SchedulerManager, private readonly session: JobQueueSession) {}

  submit(submitted: SubmittedJob, instance: number, force: boolean): number {
    if (!force && instance > 1) {
      throw packageFailure(oracleError(ORACLE_ERRORS.ORA_23428, String(instance)), RAISED, withinPackage('DBMS_ISCHED', 9543), ...callers(43, 151));
    }
    const number = this.scheduler.nextQueueNumber();
    this.create(number, submitted, instance, callers(196, 168));
    return number;
  }

  submitAs(number: number | null, submitted: SubmittedJob): void {
    const stack = callers(196, 131);
    if (number === null) {
      throw packageFailure(oracleError(ORACLE_ERRORS.ORA_01400, 'SYS', 'SCHEDULER$_DBMSJOB_MAP', 'DBMS_JOB_NUMBER'), ...REFUSED, ...NUMBERING, ...stack);
    }
    if (this.scheduler.queuedJob(number) !== undefined) {
      throw packageFailure(oracleError(ORACLE_ERRORS.ORA_00001, 'SYS.SCHEDULER$_DBMSJOB_MAP_PK'), ...DUPLICATE_KEY, ...NUMBERING, ...stack);
    }
    const job = this.create(number, submitted, 0, stack);
    if (submitted.nextDate === null) job.nextRunDate = null;
  }

  remove(number: number | null): void {
    const job = this.required(number, UNKNOWN_JOB_LINE, callers(237, 189));
    this.scheduler.dropJob(job.owner, job.jobName);
    this.session.enlist({ undo: () => this.scheduler.putBack(job) });
  }

  run(number: number | null): void {
    if (number === null) throw packageFailure(oracleError(ORACLE_ERRORS.ORA_23421, ''), RAISED, withinPackage('DBMS_JOB', 260));
    const stack = callers(376, 262);
    const job = this.required(number, UNKNOWN_JOB_AT_RUN_LINE, stack);
    this.session.commit();
    if (job.jobAction === '') throw packageFailure(oracleError(ORACLE_ERRORS.ORA_27451, 'JOB_ACTION'), ...EXECUTION, ...stack);
    const run = this.scheduler.runJob(job.owner, job.jobName, true, true);
    if (run?.status !== 'FAILED') return;
    const failure = run.errorMessage ?? '';
    throw packageFailure(failure, ...EXECUTION, ...stack);
  }

  broken(number: number | null, broken: boolean, nextDate: Date | null): void {
    this.change(number, callers(340, 252), job => {
      if (broken) job.disable(); else job.enable();
      job.startDate = nextDate ?? this.scheduler.currentTime();
      job.nextRunDate = job.startDate;
    });
  }

  changeWhat(number: number | null, what: string | null, ...from: number[]): void {
    const stack = callers(256, 220, ...from);
    this.change(number, stack, job => {
      if (what === null && job.enabled) {
        const [first, second] = [oracleError(ORACLE_ERRORS.ORA_27470, job.owner, job.jobName), oracleError(ORACLE_ERRORS.ORA_27451, 'JOB_ACTION')];
        throw packageFailure(first, ...REFUSED, second, ...attributeChange(9320), ...stack);
      }
      job.jobAction = what ?? '';
    });
  }

  changeNextDate(number: number | null, nextDate: Date | null, ...from: number[]): void {
    this.change(number, callers(275, 228, ...from), job => {
      job.startDate = nextDate ?? this.scheduler.currentTime();
      job.nextRunDate = job.startDate;
    });
  }

  changeInterval(number: number | null, interval: string | null, ...from: number[]): void {
    const stack = callers(294, 243, ...from);
    this.change(number, stack, job => {
      this.requireInterval(interval, job.owner, error => packageFailure(linesOf(error)[0], ...REFUSED, ...attributeChange(9330), ...stack));
      job.repeatInterval = isEmptyInterval(interval) ? null : interval;
    });
  }

  changeInstance(number: number | null, instance: number): void {
    this.change(number, callers(319, 236), job => { job.instanceId = instance; });
  }

  exported(number: number | null): SchedulerJob {
    const job = number === null ? undefined : this.managed(number);
    if (job !== undefined) return job;
    throw packageFailure(oracleError(ORACLE_ERRORS.ORA_23421, String(number ?? '')), RAISED, withinPackage('DBMS_ISCHED', 9437), withinPackage('DBMS_JOB', 24));
  }

  private create(number: number, { what, nextDate, interval }: SubmittedJob, instance: number, stack: readonly string[]): SchedulerJob {
    const { schema, user, nlsEnvironment } = this.session;
    const jobName = `${JOB_NAME_PREFIX}${number}`;
    const refuse = (message: string): OracleError => packageFailure(message, ...REFUSED, ...CREATION, ...stack);
    if (!this.session.mayCreateJobs) throw refuse(ORACLE_ERRORS.ORA_27486);
    if (number < 0) throw refuse(oracleError(ORACLE_ERRORS.ORA_27452, `"${schema}".${jobName}`));
    if (what === null) throw refuse(oracleError(ORACLE_ERRORS.ORA_27451, 'JOB_ACTION'));
    this.requireInterval(interval, schema, error => {
      const [first, ...detail] = linesOf(error);
      return packageFailure(first, ...REFUSED, ...detail, ...CREATION, ...stack);
    });
    const job = this.scheduler.createJob({
      owner: schema, creator: user, jobName, jobAction: what, startDate: nextDate ?? this.scheduler.currentTime(), repeatInterval: isEmptyInterval(interval) ? null : interval, enabled: true,
      queueNumber: number, instanceId: instance, nlsEnvironment,
    });
    job.nextRunDate = this.scheduler.dueDateOf(job, nextDate ?? this.scheduler.currentTime());
    job.uncommitted = true;
    this.session.enlist({ undo: () => { this.scheduler.dropJob(job.owner, job.jobName); }, settle: () => { job.uncommitted = false; } });
    return job;
  }

  private change(number: number | null, stack: readonly string[], apply: (job: SchedulerJob) => void): void {
    const job = this.required(number, UNKNOWN_JOB_LINE, stack);
    const before = { ...job };
    apply(job);
    this.session.enlist({ undo: () => { Object.assign(job, before); } });
  }

  private managed(number: number): SchedulerJob | undefined {
    const job = this.scheduler.queuedJob(number);
    return job !== undefined && (job.owner === this.session.schema || this.session.mayManageAnyJob) ? job : undefined;
  }

  private required(number: number | null, line: number, stack: readonly string[]): SchedulerJob {
    const job = number === null ? undefined : this.managed(number);
    if (job !== undefined) return job;
    throw packageFailure(oracleError(ORACLE_ERRORS.ORA_23421, String(number ?? '')), RAISED, withinPackage('DBMS_ISCHED', number !== null && (this.scheduler.hasFinished(number) || this.scheduler.queuedJob(number) !== undefined) ? UNREACHABLE_JOB_LINE : line), ...stack);
  }

  private requireInterval(interval: string | null, owner: string, refusal: (error: OracleError) => OracleError): void {
    if (isEmptyInterval(interval)) return;
    if (interval === '') throw refusal(oracleFailure(ORACLE_ERRORS.ORA_27465, '', 'REPEAT_INTERVAL'));
    try {
      this.scheduler.intervals.requireValid(interval as string, owner);
    } catch (error) {
      if (!(error instanceof OracleError) || oracleErrorCode(error.code) !== oracleErrorCode(ORACLE_ERRORS.ORA_27465)) throw error;
      throw refusal(error);
    }
  }
}

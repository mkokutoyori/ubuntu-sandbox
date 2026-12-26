export type JobType = 'PLSQL_BLOCK' | 'STORED_PROCEDURE' | 'EXECUTABLE';
export type JobState = 'DISABLED' | 'SCHEDULED' | 'RUNNING' | 'COMPLETED' | 'FAILED' | 'BROKEN' | 'STOPPED';
export type JobRunStatus = 'SUCCEEDED' | 'FAILED' | 'STOPPED';

export type JobDatabaseRole = 'PRIMARY' | 'LOGICAL STANDBY' | 'ALL';

export interface SchedulerJobInit {
  owner: string;
  creator?: string;
  databaseRole?: JobDatabaseRole;
  jobName: string;
  jobType?: JobType;
  jobAction: string;
  startDate?: Date | null;
  createdAt?: Date;
  repeatInterval?: string | null;
  endDate?: Date | null;
  enabled?: boolean;
  comments?: string;
  jobClass?: string;
  programName?: string | null;
  scheduleName?: string | null;
  maxRunDuration?: number | null;
  maxRuns?: number | null;
  maxFailures?: number | null;
  autoDrop?: boolean;
  queueNumber?: number | null;
  instanceId?: number;
  nlsEnvironment?: Readonly<Record<string, string>> | null;
}

export type SchedulerJobFields = Omit<SchedulerJob, 'enable' | 'disable' | 'recordStart' | 'recordEnd'>;

export class SchedulerJob {
  readonly owner: string;
  readonly creator: string;
  databaseRole: JobDatabaseRole;
  readonly jobName: string;
  jobType: JobType;
  jobAction: string;
  programOwner: string | null = null;
  scheduleOwner: string | null = null;
  readonly createdAt: Date;
  startDate: Date | null;
  repeatInterval: string | null;
  endDate: Date | null;
  enabled: boolean;
  state: JobState;
  comments: string;
  jobClass: string;
  programName: string | null;
  scheduleName: string | null;
  maxRunDuration: number | null;
  maxRuns: number | null;
  maxFailures: number | null;
  autoDrop: boolean;
  readonly queueNumber: number | null;
  instanceId: number;
  readonly nlsEnvironment: Readonly<Record<string, string>> | null;
  uncommitted = false;
  runCount: number = 0;
  failureCount: number = 0;
  lastStartDate: Date | null = null;
  lastEndDate: Date | null = null;
  lastRunDurationMs: number = 0;
  nextRunDate: Date | null;

  constructor(init: SchedulerJobInit) {
    this.owner = init.owner.toUpperCase();
    this.creator = (init.creator ?? init.owner).toUpperCase();
    this.databaseRole = init.databaseRole ?? 'PRIMARY';
    this.jobName = init.jobName.toUpperCase();
    this.jobType = init.jobType ?? 'PLSQL_BLOCK';
    this.jobAction = init.jobAction;
    this.createdAt = init.createdAt ?? new Date(0);
    this.startDate = init.startDate ?? null;
    this.repeatInterval = init.repeatInterval ?? null;
    this.endDate = init.endDate ?? null;
    this.enabled = init.enabled ?? false;
    this.state = this.enabled ? 'SCHEDULED' : 'DISABLED';
    this.comments = init.comments ?? '';
    this.jobClass = (init.jobClass ?? 'DEFAULT_JOB_CLASS').toUpperCase();
    this.programName = init.programName ? init.programName.toUpperCase() : null;
    this.scheduleName = init.scheduleName ? init.scheduleName.toUpperCase() : null;
    this.maxRunDuration = init.maxRunDuration ?? null;
    this.maxRuns = init.maxRuns ?? null;
    this.maxFailures = init.maxFailures ?? null;
    this.autoDrop = init.autoDrop ?? true;
    this.queueNumber = init.queueNumber ?? null;
    this.instanceId = init.instanceId ?? 0;
    this.nlsEnvironment = init.nlsEnvironment ?? null;
    this.nextRunDate = null;
  }

  static withFields(fields: SchedulerJobFields): SchedulerJob {
    return Object.assign(new SchedulerJob(fields), fields);
  }

  enable(): void {
    this.enabled = true;
    if (this.state === 'DISABLED') this.state = 'SCHEDULED';
  }

  disable(): void {
    this.enabled = false;
    this.state = 'DISABLED';
  }

  recordStart(at: Date): void {
    this.state = 'RUNNING';
    this.lastStartDate = at;
  }

  recordEnd(at: Date, success: boolean): void {
    this.lastEndDate = at;
    this.lastRunDurationMs = this.lastStartDate ? at.getTime() - this.lastStartDate.getTime() : 0;
    this.runCount++;
    if (success) {
      this.state = this.enabled && this.repeatInterval ? 'SCHEDULED' : 'COMPLETED';
    } else {
      this.failureCount++;
      this.state = this.maxFailures && this.failureCount >= this.maxFailures ? 'BROKEN' : (this.repeatInterval ? 'SCHEDULED' : 'FAILED');
    }
  }
}

export class SchedulerJobRun {
  readonly runId: number;
  readonly owner: string;
  readonly jobName: string;
  readonly status: JobRunStatus;
  readonly startedAt: Date;
  readonly endedAt: Date;
  readonly durationMs: number;
  readonly errorCode: number;
  readonly errorMessage: string | null;
  readonly output: string;

  constructor(init: {
    runId: number; owner: string; jobName: string;
    status: JobRunStatus; startedAt: Date; endedAt: Date;
    errorCode?: number; errorMessage?: string | null; output?: string;
  }) {
    this.runId = init.runId;
    this.owner = init.owner.toUpperCase();
    this.jobName = init.jobName.toUpperCase();
    this.status = init.status;
    this.startedAt = init.startedAt;
    this.endedAt = init.endedAt;
    this.durationMs = init.endedAt.getTime() - init.startedAt.getTime();
    this.errorCode = init.errorCode ?? 0;
    this.errorMessage = init.errorMessage ?? null;
    this.output = init.output ?? '';
  }
}

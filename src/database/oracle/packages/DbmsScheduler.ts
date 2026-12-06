import { builtinPackageRegistry, type IPackageRoutine, type PackageCallContext } from './PackageRegistry';
import type { SchedulerManager } from '../scheduler/SchedulerManager';
import type { JobType } from '../scheduler/SchedulerJob';
import { OracleError } from '../../engine/types/DatabaseError';

const JOB_TYPES: readonly JobType[] = ['PLSQL_BLOCK', 'STORED_PROCEDURE', 'EXECUTABLE'];

function coerceJobType(raw: string | undefined): JobType {
  const t = (raw ?? 'PLSQL_BLOCK').toUpperCase();
  if (!(JOB_TYPES as readonly string[]).includes(t)) throw new OracleError(27463, `invalid program type ${t}`);
  return t as JobType;
}

function withSchedulerStack<T>(lines: readonly [number, number], run: () => T): T {
  try {
    return run();
  } catch (error) {
    if (!(error instanceof OracleError)) throw error;
    throw new OracleError(Number(error.code.replace('ORA-', '')), `${error.message.replace(/^ORA-\d+:\s*/, '')}\nORA-06512: at "SYS.DBMS_ISCHED", line ${lines[0]}\nORA-06512: at "SYS.DBMS_SCHEDULER", line ${lines[1]}`);
  }
}

function mgr(ctx: PackageCallContext): SchedulerManager | null {
  return ctx.services.scheduler ?? null;
}

function parseOwnerJob(jobName: string, ctx: PackageCallContext): { owner: string; jobName: string } {
  const parts = jobName.split('.');
  if (parts.length === 2) return { owner: parts[0].toUpperCase(), jobName: parts[1].toUpperCase() };
  return { owner: ctx.session.currentSchema, jobName: jobName.toUpperCase() };
}

class CreateJob implements IPackageRoutine {
  readonly fullName = 'DBMS_SCHEDULER.CREATE_JOB';
  readonly parameters = ['job_name', 'job_type', 'job_action', 'start_date', 'repeat_interval', 'end_date', 'enabled', 'comments', 'program_name', 'schedule_name', 'job_class', 'auto_drop'];
  invoke(args: string[], ctx: PackageCallContext): string | null {
    const m = mgr(ctx); if (!m) return null;
    const { owner, jobName } = parseOwnerJob(args[0] ?? '', ctx);
    const jobType = withSchedulerStack([191, 332], () => coerceJobType(args[1]));
    const jobAction = args[2] ?? '';
    const startDate = m.instantOf(args[3]);
    const repeatInterval = args[4] ?? null;
    const endDate = m.instantOf(args[5]);
    const enabled = args[6] === 'TRUE' || args[6] === 'true';
    const comments = args[7] ?? '';
    const programName = args[8] || null;
    const scheduleName = args[9] || null;
    const autoDrop = args[11] === undefined ? true : /^true$/i.test(args[11]);
    withSchedulerStack([191, 332], () => m.createJob({ owner, creator: ctx.session.sessionUser, jobName, jobType, jobAction, startDate, repeatInterval, endDate, enabled, comments, programName, scheduleName, autoDrop }));
    return null;
  }
}

class DropJob implements IPackageRoutine {
  readonly fullName = 'DBMS_SCHEDULER.DROP_JOB';
  readonly parameters = ['job_name', 'force'];
  invoke(args: string[], ctx: PackageCallContext): string | null {
    const m = mgr(ctx); if (!m) return null;
    const { owner, jobName } = parseOwnerJob(args[0] ?? '', ctx);
    withSchedulerStack([302, 843], () => m.requireJob(owner, jobName));
    m.dropJob(owner, jobName);
    return null;
  }
}

class CreateProgram implements IPackageRoutine {
  readonly fullName = 'DBMS_SCHEDULER.CREATE_PROGRAM';
  readonly parameters = ['program_name', 'program_type', 'program_action', 'number_of_arguments', 'enabled', 'comments'];
  invoke(args: string[], ctx: PackageCallContext): string | null {
    const m = mgr(ctx); if (!m) return null;
    const { owner, jobName: name } = parseOwnerJob(args[0] ?? '', ctx);
    m.createProgram({
      owner, name, type: coerceJobType(args[1]), action: args[2] ?? '', numberOfArguments: Number(args[3] ?? 0) || 0,
      enabled: /^true$/i.test(args[4] ?? ''), comments: args[5] ?? '',
    });
    return null;
  }
}

class DropProgram implements IPackageRoutine {
  readonly fullName = 'DBMS_SCHEDULER.DROP_PROGRAM';
  readonly parameters = ['program_name', 'force'];
  invoke(args: string[], ctx: PackageCallContext): string | null {
    const m = mgr(ctx); if (!m) return null;
    const { owner, jobName: name } = parseOwnerJob(args[0] ?? '', ctx);
    m.dropProgram(owner, name, /^true$/i.test(args[1] ?? ''));
    return null;
  }
}

class CreateSchedule implements IPackageRoutine {
  readonly fullName = 'DBMS_SCHEDULER.CREATE_SCHEDULE';
  readonly parameters = ['schedule_name', 'start_date', 'repeat_interval', 'end_date', 'comments'];
  invoke(args: string[], ctx: PackageCallContext): string | null {
    const m = mgr(ctx); if (!m) return null;
    const { owner, jobName: name } = parseOwnerJob(args[0] ?? '', ctx);
    m.createSchedule({ owner, name, startDate: m.instantOf(args[1]), repeatInterval: args[2] ?? null, endDate: m.instantOf(args[3]), comments: args[4] ?? '' });
    return null;
  }
}

class DropSchedule implements IPackageRoutine {
  readonly fullName = 'DBMS_SCHEDULER.DROP_SCHEDULE';
  readonly parameters = ['schedule_name', 'force'];
  invoke(args: string[], ctx: PackageCallContext): string | null {
    const m = mgr(ctx); if (!m) return null;
    const { owner, jobName: name } = parseOwnerJob(args[0] ?? '', ctx);
    m.dropSchedule(owner, name, /^true$/i.test(args[1] ?? ''));
    return null;
  }
}

class EnableJob implements IPackageRoutine {
  readonly fullName = 'DBMS_SCHEDULER.ENABLE';
  readonly parameters = ['name'];
  invoke(args: string[], ctx: PackageCallContext): string | null {
    const m = mgr(ctx); if (!m) return null;
    const { owner, jobName } = parseOwnerJob(args[0] ?? '', ctx);
    return m.enableJob(owner, jobName) ? null : null;
  }
}

class DisableJob implements IPackageRoutine {
  readonly fullName = 'DBMS_SCHEDULER.DISABLE';
  readonly parameters = ['name', 'force'];
  invoke(args: string[], ctx: PackageCallContext): string | null {
    const m = mgr(ctx); if (!m) return null;
    const { owner, jobName } = parseOwnerJob(args[0] ?? '', ctx);
    m.disableJob(owner, jobName);
    return null;
  }
}

class RunJob implements IPackageRoutine {
  readonly fullName = 'DBMS_SCHEDULER.RUN_JOB';
  readonly parameters = ['job_name', 'use_current_session'];
  invoke(args: string[], ctx: PackageCallContext): string | null {
    const m = mgr(ctx); if (!m) return null;
    const { owner, jobName } = parseOwnerJob(args[0] ?? '', ctx);
    const run = m.runJob(owner, jobName, true);
    const inCurrentSession = args[1] === undefined || /^true$/i.test(args[1]);
    if (run && run.status === 'FAILED' && inCurrentSession) {
      const text = (run.errorMessage ?? '').replace(/^ORA-\d+:\s*/, '');
      throw new OracleError(run.errorCode || 6550, text);
    }
    return null;
  }
}

class SetAttribute implements IPackageRoutine {
  readonly fullName = 'DBMS_SCHEDULER.SET_ATTRIBUTE';
  readonly parameters = ['name', 'attribute', 'value'];
  invoke(args: string[], ctx: PackageCallContext): string | null {
    const m = mgr(ctx); if (!m) return null;
    const { owner, jobName } = parseOwnerJob(args[0] ?? '', ctx);
    m.setAttribute(owner, jobName, args[1] ?? '', args[2] ?? '');
    return null;
  }
}

export class DbmsScheduler {
  static register(): void {
    builtinPackageRegistry.register(new CreateJob());
    builtinPackageRegistry.register(new DropJob());
    builtinPackageRegistry.register(new EnableJob());
    builtinPackageRegistry.register(new DisableJob());
    builtinPackageRegistry.register(new RunJob());
    builtinPackageRegistry.register(new SetAttribute());
    builtinPackageRegistry.register(new CreateProgram());
    builtinPackageRegistry.register(new DropProgram());
    builtinPackageRegistry.register(new CreateSchedule());
    builtinPackageRegistry.register(new DropSchedule());
  }
}

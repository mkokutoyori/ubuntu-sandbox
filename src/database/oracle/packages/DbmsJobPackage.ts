import type { CallArg } from '../plsql/PlsqlAst';
import { answered, PackageArguments, type PackageCallSite, type PackageOutcome } from '../plsql/PackageArguments';
import { PlsqlException } from '../plsql/PlsqlException';
import type { PlsqlValue } from '../plsql/PlsqlValue';
import { ORACLE_ERRORS, oracleError } from '../OracleConfig';
import type { JobQueue, SubmittedJob } from '../scheduler/JobQueue';
import { builtinPackageSpec } from './BuiltinPackageSpecs';

export interface JobQueueApi {
  readonly queue: () => JobQueue;
  readonly instantOf: (value: PlsqlValue) => Date | null;
  readonly now: () => Date;
  readonly timestampText: (at: Date) => string;
}

const MEMBER = /^(?:SYS\.)?DBMS_JOB\.(\w+)$/;
const quoted = (text: string): string => `'${text.replace(/'/g, "''")}'`;

function acceptedParameters(member: string, given: readonly CallArg[]): readonly string[] {
  const overloads = (builtinPackageSpec('DBMS_JOB')?.members ?? []).filter(({ name }) => name === member);
  if (overloads.length === 0) throw new PlsqlException('USER_DEFINED', 6550, oracleError(ORACLE_ERRORS.PLS_00302, member));
  const accepts = overloads.find(({ parameters }) => {
    const named = given.filter(({ name }) => name !== null).map(({ name }) => (name as string).toUpperCase());
    const positional = given.length - named.length;
    return given.length <= parameters.length && named.every(name => parameters.some(parameter => parameter.name === name))
      && parameters.every((parameter, index) => index < positional || parameter.hasDefault || named.includes(parameter.name));
  });
  if (accepts === undefined) throw new PlsqlException('USER_DEFINED', 6550, oracleError(ORACLE_ERRORS.PLS_00306, member));
  return accepts.parameters.map(({ name }) => name);
}

export function callDbmsJob(api: JobQueueApi | undefined, name: string, given: readonly CallArg[], site: PackageCallSite): PackageOutcome {
  const member = MEMBER.exec(name)?.[1];
  if (api === undefined || member === undefined) return { handled: false };
  const args = new PackageArguments(acceptedParameters(member, given), given, site);
  const queue = api.queue();
  const date = (parameter: string): Date | null => (args.has(parameter) ? api.instantOf(args.value(parameter)) : api.now());
  const submitted = (): SubmittedJob => ({ what: args.text('WHAT'), nextDate: date('NEXT_DATE'), interval: args.text('INTERVAL') });
  const job = args.has('JOB') && member !== 'SUBMIT' ? args.number('JOB') : null;
  switch (member) {
    case 'SUBMIT': args.assign('JOB', queue.submit(submitted(), args.number('INSTANCE') ?? 0, args.flag('FORCE'))); break;
    case 'ISUBMIT': queue.submitAs(job, submitted()); break;
    case 'REMOVE': queue.remove(job); break;
    case 'RUN': queue.run(job); break;
    case 'BROKEN': queue.broken(job, args.flag('BROKEN'), date('NEXT_DATE')); break;
    case 'WHAT': queue.changeWhat(job, args.text('WHAT')); break;
    case 'NEXT_DATE': queue.changeNextDate(job, date('NEXT_DATE')); break;
    case 'INTERVAL': queue.changeInterval(job, args.value('INTERVAL') === '' ? '' : args.text('INTERVAL')); break;
    case 'INSTANCE': queue.changeInstance(job, args.number('INSTANCE') ?? 0); break;
    case 'CHANGE': {
      if (args.text('WHAT') !== null) queue.changeWhat(job, args.text('WHAT'), 202);
      if (args.value('NEXT_DATE') !== null) queue.changeNextDate(job, date('NEXT_DATE'), 205);
      if (args.text('INTERVAL') !== null) queue.changeInterval(job, args.text('INTERVAL'), 208);
      if (args.number('INSTANCE') !== null) queue.changeInstance(job, args.number('INSTANCE') ?? 0);
      break;
    }
    case 'USER_EXPORT': {
      const { queueNumber, jobAction, nextRunDate, repeatInterval, instanceId } = queue.exported(job);
      const next = `to_date('${nextRunDate === null ? '' : api.timestampText(nextRunDate)}','YYYY-MM-DD:HH24:MI:SS')`;
      args.assign('MYCALL', `dbms_job.isubmit(job=>${queueNumber},what=>${quoted(jobAction)},next_date=>${next},interval=>${quoted(repeatInterval ?? '')},no_parse=>TRUE);`);
      args.assign('MYINST', instanceId === 0 ? 'null;' : `dbms_job.instance(job=>${queueNumber}, instance=>${instanceId}, force=>TRUE);`);
      break;
    }
    case 'IS_JOBQ':
    case 'BACKGROUND_PROCESS': return answered(false);
  }
  return answered();
}

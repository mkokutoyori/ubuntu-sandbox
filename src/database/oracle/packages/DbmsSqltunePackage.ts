import type { CallArg } from '../plsql/PlsqlAst';
import { answered, PackageArguments, type PackageCallSite, type PackageOutcome } from '../plsql/PackageArguments';
import type { OracleError } from '../../engine/types/DatabaseError';
import { ORACLE_ERRORS, oracleError } from '../OracleConfig';
import { COMPREHENSIVE, lastExecution, type AdvisorTask, type AdvisorTasks, type TaskExecution } from '../advisor/AdvisorTasks';
import { REPORT_LEVELS, REPORT_SECTIONS, SCRIPT_KINDS, tuningReport, tuningScript, type ReportLevel, type ReportSection } from '../advisor/TuningReport';
import { TASK_PARAMETERS } from '../advisor/taskParameters';
import type { TuningOutcome } from '../advisor/SqlTuningAdvisor';
import { acceptedParameters } from './BuiltinPackageCalls';
import { packageFailure, withinPackage } from './packageFailure';

export interface AdvisorApi {
  readonly tasks: AdvisorTasks;
  readonly user: string;
  readonly schema: string;
  mayAdvise(): boolean;
  mayReadCursors(): boolean;
  userExists(name: string): boolean;
  cursor(sqlId: string): { readonly sqlText: string; readonly schema: string } | null;
  tune(task: AdvisorTask): TuningOutcome;
  timeText(at: Date): string;
}

type Frame = readonly [unit: string, line: number];

const MEMBER = /^(?:SYS\.)?(DBMS_SQLTUNE|DBMS_ADVISOR)\.(\w+)$/;
const SCOPES: ReadonlySet<string> = new Set(['LIMITED', COMPREHENSIVE]);
const REPORT_TYPES: ReadonlySet<string> = new Set(['TEXT']);
const DEFAULT_TIME_LIMIT = 1800;

const advisor = (line: number): Frame => ['PRVT_ADVISOR', line];
const systemError = (line = 86): Frame => ['DBMS_SYS_ERROR', line];
const tuner = (line: number): Frame => ['DBMS_SQLTUNE_INTERNAL', line];
const infrastructure = (line: number): Frame => ['PRVT_SQLADV_INFRA', line];
const sqltune = (line: number): Frame => ['DBMS_SQLTUNE', line];
const publicAdvisor = (line: number): Frame => ['DBMS_ADVISOR', line];

const CREATION_BY_TEXT = { handlers: [], callers: [infrastructure(59), infrastructure(111), sqltune(721)] };
const CREATION_BY_SQL_ID = { handlers: [infrastructure(264)], callers: [infrastructure(245), sqltune(771)] };
const ANY_KIND = 'ALL';
const failed = (message: string, ...frames: Frame[]): OracleError => packageFailure(message, ...frames.map(([unit, line]) => withinPackage(unit, line)));

interface TaskOperation {
  readonly handler: number;
  readonly lookup: number;
  readonly entry: number;
  readonly line: number;
}

const OPERATIONS = {
  INTERRUPT: { handler: 4412, lookup: 4362, entry: 299, line: 1252 },
  CANCEL: { handler: 2963, lookup: 2916, entry: 20, line: 1264 },
  RESUME: { handler: 3546, lookup: 3190, entry: 367, line: 1320 },
  RESET: { handler: 4784, lookup: 4706, entry: 342, line: 1277 },
  EXECUTE: { handler: 3546, lookup: 3190, entry: 276, line: 1235 },
  DROP: { handler: 3062, lookup: 3046, entry: 193, line: 1289 },
  SET_TEXT: { handler: 5010, lookup: 4859, entry: 401, line: 1169 },
  SET_NUMBER: { handler: 5010, lookup: 4859, entry: 423, line: 1181 },
} as const satisfies Readonly<Record<string, TaskOperation>>;

const NOT_EXECUTING = { INTERRUPT: 4382, CANCEL: 2934 } as const;

class TaskCalls {
  constructor(private readonly api: AdvisorApi, private readonly packageName: string, private readonly args: PackageArguments) {}

  run(member: string): PackageOutcome {
    switch (member) {
      case 'CREATE_TUNING_TASK': return this.created();
      case 'EXECUTE_TUNING_TASK': case 'EXECUTE_TASK': return answered(this.execute(OPERATIONS.EXECUTE));
      case 'RESUME_TUNING_TASK': case 'RESUME_TASK': this.execute(OPERATIONS.RESUME); return answered();
      case 'DROP_TUNING_TASK': case 'DELETE_TASK': this.api.tasks.drop(this.task(OPERATIONS.DROP)); return answered();
      case 'RESET_TUNING_TASK': case 'RESET_TASK': this.api.tasks.reset(this.task(OPERATIONS.RESET)); return answered();
      case 'CANCEL_TUNING_TASK': case 'CANCEL_TASK': return this.stopped('CANCEL');
      case 'INTERRUPT_TUNING_TASK': case 'INTERRUPT_TASK': return this.stopped('INTERRUPT');
      case 'SET_TUNING_TASK_PARAMETER': case 'SET_TASK_PARAMETER': return this.parameterSet();
      case 'REPORT_TUNING_TASK': return answered(this.report());
      case 'SCRIPT_TUNING_TASK': return answered(this.script());
      default: return { handled: false };
    }
  }

  private through({ entry, line }: TaskOperation): Frame[] {
    if (this.packageName === 'DBMS_SQLTUNE') return [publicAdvisor(entry), sqltune(line)];
    return entry === OPERATIONS.EXECUTE.entry ? [publicAdvisor(entry), publicAdvisor(221)] : [publicAdvisor(entry)];
  }

  private refused(message: string, operation: TaskOperation, ...frames: Frame[]): OracleError {
    const rethrown = this.packageName === 'DBMS_ADVISOR' && operation === OPERATIONS.EXECUTE ? [publicAdvisor(226)] : [];
    return failed(message, ...rethrown, advisor(operation.handler), ...frames, ...this.through(operation));
  }

  private task(operation: TaskOperation): AdvisorTask {
    const name = this.args.text('TASK_NAME');
    if (name === null) throw this.refused(oracleError(ORACLE_ERRORS.ORA_13608, 'NULL'), operation, advisor(7285), systemError(), advisor(68), advisor(6149), advisor(7215), advisor(operation.lookup));
    const task = this.api.tasks.named(this.api.user, name);
    if (task === null) throw this.refused(oracleError(ORACLE_ERRORS.ORA_13605, name), operation, systemError(), advisor(7277), advisor(operation.lookup));
    return task;
  }

  private created(): PackageOutcome {
    const bySqlId = this.args.has('SQL_ID') && !this.args.has('BEGIN_SNAP');
    if (!bySqlId && !this.args.has('SQL_TEXT')) return { handled: false };
    const { api } = this;
    if (!api.mayAdvise()) throw failed(oracleError(ORACLE_ERRORS.ORA_13616, api.user), systemError(), publicAdvisor(1055), sqltune(bySqlId ? 762 : 698));
    const schema = this.args.text('USER_NAME')?.toUpperCase() ?? api.schema;
    if (!api.userExists(schema)) throw failed(oracleError(ORACLE_ERRORS.ORA_13644, schema), systemError(), advisor(4236), ['DBMS_SQLTUNE_UTIL2', 52], sqltune(712));
    const held = bySqlId ? this.cursor() : null;
    const sqlText = held?.sqlText ?? this.args.text('SQL_TEXT');
    if (sqlText === null) throw failed(ORACLE_ERRORS.ORA_00900, infrastructure(38), infrastructure(111), sqltune(721));
    const { handlers, callers } = bySqlId ? CREATION_BY_SQL_ID : CREATION_BY_TEXT;
    const refusal = (message: string, ...frames: Frame[]): OracleError => failed(message, ...handlers, tuner(9233), ...frames, ...callers);
    const scope = (this.args.text('SCOPE') ?? COMPREHENSIVE).toUpperCase();
    if (!SCOPES.has(scope)) throw refusal(ORACLE_ERRORS.ORA_13783, systemError(79), tuner(37), tuner(9167));
    const timeLimit = this.args.number('TIME_LIMIT') ?? DEFAULT_TIME_LIMIT;
    if (timeLimit < 0) throw refusal(ORACLE_ERRORS.ORA_13790, systemError(79), tuner(68), tuner(9172));
    const name = this.args.text('TASK_NAME');
    if (name !== null && api.tasks.named(api.user, name) !== null) {
      throw refusal(oracleError(ORACLE_ERRORS.ORA_13607, name), advisor(6086), advisor(1843), systemError(), advisor(7135), advisor(1616), advisor(6048), tuner(9041));
    }
    const task = api.tasks.create({
      owner: api.user, name, description: this.args.text('DESCRIPTION'), scope, timeLimit, sqlText, schema: held?.schema ?? schema, bindsKnown: this.args.has('BIND_LIST'),
    });
    return answered(task.name);
  }

  private cursor(): { readonly sqlText: string; readonly schema: string } {
    if (!this.api.mayReadCursors()) throw failed(ORACLE_ERRORS.ORA_13773, systemError(79), infrastructure(261), sqltune(771));
    const cursor = this.api.cursor(this.args.text('SQL_ID') ?? '');
    if (cursor === null) throw failed(ORACLE_ERRORS.ORA_13780, systemError(79), infrastructure(257), sqltune(771));
    return cursor;
  }

  private execute(operation: TaskOperation): string {
    const task = this.task(operation);
    const name = this.args.text('EXECUTION_NAME');
    if (name !== null && task.executions.some(execution => execution.name === name)) {
      throw this.refused(oracleError(ORACLE_ERRORS.ORA_13646, name), operation, systemError(), advisor(3378));
    }
    return this.api.tasks.execute(task, name, this.args.text('EXECUTION_DESC'), () => this.api.tune(task)).name;
  }

  private stopped(kind: keyof typeof NOT_EXECUTING): never {
    const task = this.task(OPERATIONS[kind]);
    throw this.refused(oracleError(ORACLE_ERRORS.ORA_13609, task.name), OPERATIONS[kind], systemError(), advisor(NOT_EXECUTING[kind]));
  }

  private parameterSet(): PackageOutcome {
    if (!this.args.has('TASK_NAME')) return { handled: false };
    const numeric = typeof this.args.value('VALUE') === 'number';
    const operation = numeric ? OPERATIONS.SET_NUMBER : OPERATIONS.SET_TEXT;
    const task = this.task(operation);
    const name = (this.args.text('PARAMETER') ?? '').toUpperCase();
    const value = this.args.text('VALUE') ?? '';
    if (!TASK_PARAMETERS.some(parameter => parameter.name === name)) {
      const rethrown = numeric ? [advisor(5049)] : [];
      throw failed(oracleError(ORACLE_ERRORS.ORA_13602, name, task.name), ...rethrown, advisor(5010), systemError(95), advisor(1248), advisor(4902), ...(numeric ? [advisor(5028)] : []), ...this.through(operation));
    }
    if (name === 'MODE' && !SCOPES.has(value.toUpperCase())) {
      throw this.refused(oracleError(ORACLE_ERRORS.ORA_13636, name), operation, advisor(1145), systemError(), advisor(1089), advisor(1352), advisor(4902));
    }
    task.parameters.set(name, name === 'MODE' ? value.toUpperCase() : value);
    return answered();
  }

  private reportedTask(missing: number, empty: number): AdvisorTask {
    const name = this.args.text('TASK_NAME') ?? '';
    const task = this.api.tasks.named(this.args.text('OWNER_NAME')?.toUpperCase() ?? this.api.user, name);
    if (task === null) throw failed(oracleError(ORACLE_ERRORS.ORA_13605, name), systemError(), advisor(7277), sqltune(missing));
    if (lastExecution(task) === null) throw failed(oracleError(ORACLE_ERRORS.ORA_13631, name), advisor(6901), systemError(), advisor(6879), sqltune(empty));
    return task;
  }

  private reportedExecution(task: AdvisorTask): TaskExecution {
    const wanted = this.args.text('EXECUTION_NAME');
    const execution = wanted === null ? lastExecution(task) : task.executions.find(({ name }) => name === wanted) ?? null;
    if (execution === null) throw failed(oracleError(ORACLE_ERRORS.ORA_13645, wanted), systemError(), advisor(6896), sqltune(1362));
    return execution;
  }

  private report(): string {
    const task = this.reportedTask(1359, 1362);
    const level = (this.args.text('LEVEL') ?? 'TYPICAL').toUpperCase();
    const section = (this.args.text('SECTION') ?? ANY_KIND).toUpperCase();
    const execution = this.reportedExecution(task);
    const unknown = (argument: string, ...frames: Frame[]): OracleError => failed(oracleError(ORACLE_ERRORS.ORA_13618, argument), tuner(10017), systemError(), ...frames, sqltune(1374));
    if (!REPORT_TYPES.has((this.args.text('TYPE') ?? 'TEXT').toUpperCase())) throw unknown('TYPE', tuner(9773));
    if (!(REPORT_LEVELS as readonly string[]).includes(level)) throw unknown('LEVEL', tuner(2841), tuner(9777));
    if (!(REPORT_SECTIONS as readonly string[]).includes(section)) throw unknown('SECTION', tuner(2875), tuner(9781));
    return tuningReport(task, execution, { level: level as ReportLevel, section: section as ReportSection, timeText: at => this.api.timeText(at) });
  }

  private script(): string {
    const task = this.reportedTask(1806, 1809);
    const kinds = (this.args.text('REC_TYPE') ?? ANY_KIND).toUpperCase().split(',').map(kind => kind.trim());
    if (kinds.some(kind => !SCRIPT_KINDS.has(kind))) throw failed(ORACLE_ERRORS.ORA_13788, tuner(14102), systemError(79), tuner(13901), tuner(14001), sqltune(1821));
    return tuningScript(task, kinds);
  }
}

export const isTuningFunction = (name: string): boolean => /^(?:SYS\.)?DBMS_SQLTUNE\.(?:REPORT|SCRIPT|CREATE|EXECUTE)_TUNING_TASK$/.test(name);

export function callDbmsSqltune(api: AdvisorApi | undefined, name: string, given: readonly CallArg[], site: PackageCallSite): PackageOutcome {
  const [, packageName, member] = MEMBER.exec(name) ?? [];
  if (api === undefined || member === undefined) return { handled: false };
  return new TaskCalls(api, packageName, new PackageArguments(acceptedParameters(packageName, member, given), given, site)).run(member);
}

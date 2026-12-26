import type { CallArg } from '../plsql/PlsqlAst';
import { answered, PackageArguments, type PackageCallSite, type PackageOutcome } from '../plsql/PackageArguments';
import type { OracleError } from '../../engine/types/DatabaseError';
import { ORACLE_ERRORS, oracleError } from '../OracleConfig';
import { COMPREHENSIVE, isTuning, lastExecution, recommendedShrinks, type AdvisorTask, type AdvisorTasks, type SegmentTask, type TaskExecution, type TuningTask } from '../advisor/AdvisorTasks';
import { TABLESPACE_OBJECT, type SegmentAdvisor } from '../advisor/SegmentAdvisor';
import { REPORT_LEVELS, REPORT_SECTIONS, SCRIPT_KINDS, tuningReport, tuningScript, type ReportLevel, type ReportSection } from '../advisor/TuningReport';
import { ADVISOR_NAMES, isAdvisorObjectType, SEGMENT_ADVISOR, taskParametersOf } from '../advisor/taskParameters';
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
  tune(task: TuningTask): TuningOutcome;
  readonly segments: SegmentAdvisor;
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
  readonly privilege: number;
  readonly line: number;
}

const OPERATIONS = {
  INTERRUPT: { handler: 4412, lookup: 4362, entry: 299, privilege: 297, line: 1252 },
  CANCEL: { handler: 2963, lookup: 2916, entry: 20, privilege: 18, line: 1264 },
  RESUME: { handler: 3546, lookup: 3190, entry: 367, privilege: 361, line: 1320 },
  RESET: { handler: 4784, lookup: 4706, entry: 342, privilege: 340, line: 1277 },
  EXECUTE: { handler: 3546, lookup: 3190, entry: 276, privilege: 266, line: 1235 },
  DROP: { handler: 3062, lookup: 3046, entry: 193, privilege: 191, line: 1289 },
  SET_TEXT: { handler: 5010, lookup: 4859, entry: 401, privilege: 395, line: 1169 },
  SET_NUMBER: { handler: 5010, lookup: 4859, entry: 423, privilege: 417, line: 1181 },
  CREATE_OBJECT: { handler: 5421, lookup: 5302, entry: 517, privilege: 515, line: 0 },
  MARK: { handler: 4512, lookup: 4444, entry: 323, privilege: 321, line: 0 },
  UPDATE: { handler: 5849, lookup: 5699, entry: 981, privilege: 977, line: 0 },
} as const satisfies Readonly<Record<string, TaskOperation>>;

const ALREADY_EXECUTED = { CREATE_OBJECT: 5318, UPDATE: 5773 } as const;
const OBJECT_ATTRIBUTES = ['ATTR1', 'ATTR2', 'ATTR3', 'ATTR4', 'ATTR5'] as const;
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
      case 'CREATE_TASK': return this.createdForSegments();
      case 'CREATE_OBJECT': return this.objectCreated();
      case 'MARK_RECOMMENDATION': return this.marked();
      case 'UPDATE_TASK_ATTRIBUTES': return this.attributesUpdated();
      case 'GET_TASK_REPORT': return this.reportRefused();
      case 'REPORT_TUNING_TASK': return answered(this.report());
      case 'SCRIPT_TUNING_TASK': return answered(this.script());
      default: return { handled: false };
    }
  }

  private requirePrivilege(...callers: Frame[]): void {
    if (this.api.mayAdvise()) return;
    const rethrown = callers.some(([, line]) => line === 221) ? [publicAdvisor(226)] : [];
    throw failed(oracleError(ORACLE_ERRORS.ORA_13616, this.api.user), ...rethrown, systemError(), publicAdvisor(1055), ...callers);
  }

  private through({ entry, line }: Pick<TaskOperation, 'entry' | 'line'>, reached = entry): Frame[] {
    if (this.packageName === 'DBMS_SQLTUNE') return [publicAdvisor(reached), sqltune(line)];
    return entry === OPERATIONS.EXECUTE.entry ? [publicAdvisor(reached), publicAdvisor(221)] : [publicAdvisor(reached)];
  }

  private refused(message: string, operation: TaskOperation, ...frames: Frame[]): OracleError {
    const rethrown = this.packageName === 'DBMS_ADVISOR' && operation === OPERATIONS.EXECUTE ? [publicAdvisor(226)] : [];
    return failed(message, ...rethrown, advisor(operation.handler), ...frames, ...this.through(operation));
  }

  private task(operation: TaskOperation): AdvisorTask {
    this.requirePrivilege(...this.through(operation, operation.privilege));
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
    this.requirePrivilege(sqltune(bySqlId ? 762 : 698));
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
    const description = this.args.text('EXECUTION_DESC');
    return isTuning(task) ? this.api.tasks.execute(task, name, description, () => this.api.tune(task)).name : this.segmentsExamined(task, operation, name, description);
  }

  private segmentsExamined(task: SegmentTask, operation: TaskOperation, name: string | null, description: string | null): string {
    if ((lastExecution(task)?.failure ?? null) !== null) throw this.refused(oracleError(ORACLE_ERRORS.ORA_13634, task.name), operation, systemError(), advisor(3298));
    if (task.executions.length > 0) throw this.refused(oracleError(ORACLE_ERRORS.ORA_13630, task.name), operation, systemError(), advisor(3292));
    const { segments, tasks } = this.api;
    if (!task.objects.every(object => segments.knows(object))) {
      tasks.execute(task, name, description, () => [], ORACLE_ERRORS.ORA_00100);
      throw this.refused(ORACLE_ERRORS.ORA_01403, operation, advisor(932), ['WRI$_ADV_OBJSPACE_TREND_T', 1842], ['WRI$_ADV_OBJSPACE_TREND_T', 1426], advisor(915), advisor(3451));
    }
    for (const { type, attributes: [tablespace] } of task.objects) {
      if (type === TABLESPACE_OBJECT) for (const segment of segments.segmentsIn(tablespace!)) tasks.addObject(task, segment.type, segment.attributes);
    }
    tasks.placeObjects(task, object => segments.tablespaceOf(object));
    return tasks.execute(task, name, description, () => segments.examine(task.objects, task.parameters.get('RECOMMEND_ALL') === 'TRUE')).name;
  }

  private createdForSegments(): PackageOutcome {
    if (!this.args.has('ADVISOR_NAME')) return { handled: false };
    this.requirePrivilege(publicAdvisor(56));
    const { api } = this;
    const advisorName = this.args.text('ADVISOR_NAME') ?? '';
    const refusal = (message: string, ...frames: Frame[]): OracleError => failed(message, advisor(6086), ...frames, advisor(5908), publicAdvisor(63));
    if (!ADVISOR_NAMES.has(advisorName)) throw refusal(oracleError(ORACLE_ERRORS.ORA_13601, advisorName), systemError(), advisor(6997), advisor(5999));
    if (advisorName !== SEGMENT_ADVISOR) return { handled: false };
    const name = this.args.text('TASK_NAME');
    if (name !== null && api.tasks.named(api.user, name) !== null) {
      throw refusal(oracleError(ORACLE_ERRORS.ORA_13607, name), advisor(1843), systemError(), advisor(7135), advisor(1616), advisor(6048));
    }
    const task = api.tasks.createForSegments(api.user, name, this.args.text('TASK_DESC'));
    if (this.args.has('TASK_ID')) {
      this.args.assign('TASK_ID', task.id);
      this.args.assign('TASK_NAME', task.name);
    }
    return answered();
  }

  private requireInitial(task: AdvisorTask, kind: keyof typeof ALREADY_EXECUTED): void {
    if (task.executions.length > 0) throw this.refused(oracleError(ORACLE_ERRORS.ORA_13637, task.name), OPERATIONS[kind], systemError(), advisor(6737), advisor(ALREADY_EXECUTED[kind]));
  }

  private objectCreated(): PackageOutcome {
    const task = this.task(OPERATIONS.CREATE_OBJECT);
    if (isTuning(task)) return { handled: false };
    this.requireInitial(task, 'CREATE_OBJECT');
    const type = this.args.text('OBJECT_TYPE') ?? '';
    if (!isAdvisorObjectType(type)) throw this.refused(oracleError(ORACLE_ERRORS.ORA_13625, type), OPERATIONS.CREATE_OBJECT, systemError(), advisor(5328));
    this.args.assign('OBJECT_ID', this.api.tasks.addObject(task, type, OBJECT_ATTRIBUTES.map(attribute => this.args.text(attribute))));
    return answered();
  }

  private marked(): PackageOutcome {
    const task = this.task(OPERATIONS.MARK);
    if (isTuning(task)) return { handled: false };
    const recommendation = this.args.number('ID') ?? 0;
    if (recommendation < 1 || recommendation > recommendedShrinks(task).length) {
      throw this.refused(oracleError(ORACLE_ERRORS.ORA_13623, String(recommendation), task.name), OPERATIONS.MARK, systemError(95), advisor(4486));
    }
    task.marks = new Map([...task.marks, [recommendation, this.args.text('ACTION') ?? '']]);
    return answered();
  }

  private attributesUpdated(): PackageOutcome {
    const task = this.task(OPERATIONS.UPDATE);
    const renamed = this.args.text('NEW_NAME');
    if (renamed !== null && this.api.tasks.named(this.api.user, renamed) !== null) {
      throw this.refused(oracleError(ORACLE_ERRORS.ORA_13607, renamed), OPERATIONS.UPDATE, systemError(), advisor(7135), advisor(5765));
    }
    this.requireInitial(task, 'UPDATE');
    task.name = renamed ?? task.name;
    task.description = this.args.text('DESCRIPTION') ?? task.description;
    return answered();
  }

  private reportRefused(): PackageOutcome {
    const { tasks, user } = this.api;
    const name = this.args.text('TASK_NAME') ?? '';
    const refusal = (message: string, ...frames: Frame[]): OracleError => failed(message, advisor(3991), ...frames, publicAdvisor(680));
    const task = tasks.named(this.args.text('OWNER_NAME')?.toUpperCase() ?? user, name);
    if (task === null) throw refusal(oracleError(ORACLE_ERRORS.ORA_13605, name), systemError(), advisor(7277), advisor(3923));
    if (isTuning(task)) return { handled: false };
    if (task.executions.length === 0) throw refusal(oracleError(ORACLE_ERRORS.ORA_13631, name), advisor(6901), systemError(), advisor(6879), advisor(3940));
    throw refusal(ORACLE_ERRORS.ORA_13613, systemError(79), ['WRI$_ADV_ABSTRACT_T', 82], advisor(3966));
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
    const parameter = taskParametersOf(task.advisor).find(candidate => candidate.name === name);
    if (parameter === undefined) {
      const rethrown = numeric ? [advisor(5049)] : [];
      throw failed(oracleError(ORACLE_ERRORS.ORA_13602, name, task.name), ...rethrown, advisor(5010), systemError(95), advisor(1248), advisor(4902), ...(numeric ? [advisor(5028)] : []), ...this.through(operation));
    }
    if (!isTuning(task) && task.executions.length > 0 && !parameter.modifiableAnytime) {
      throw this.refused(oracleError(ORACLE_ERRORS.ORA_13627, name), operation, systemError(), advisor(1278), advisor(4902));
    }
    if (name === 'MODE' && !SCOPES.has(value.toUpperCase())) {
      throw this.refused(oracleError(ORACLE_ERRORS.ORA_13636, name), operation, advisor(1145), systemError(), advisor(1089), advisor(1352), advisor(4902));
    }
    task.parameters.set(name, name === 'MODE' ? value.toUpperCase() : value);
    return answered();
  }

  private reportedTask(privilege: number, missing: number, empty: number): TuningTask {
    this.requirePrivilege(sqltune(privilege));
    const name = this.args.text('TASK_NAME') ?? '';
    const task = this.api.tasks.named(this.args.text('OWNER_NAME')?.toUpperCase() ?? this.api.user, name);
    if (task === null || !isTuning(task)) throw failed(oracleError(ORACLE_ERRORS.ORA_13605, name), systemError(), advisor(7277), sqltune(missing));
    if (lastExecution(task) === null) throw failed(oracleError(ORACLE_ERRORS.ORA_13631, name), advisor(6901), systemError(), advisor(6879), sqltune(empty));
    return task;
  }

  private reportedExecution(task: TuningTask): TaskExecution<TuningOutcome> {
    const wanted = this.args.text('EXECUTION_NAME');
    const execution = wanted === null ? lastExecution(task) : task.executions.find(({ name }) => name === wanted) ?? null;
    if (execution === null) throw failed(oracleError(ORACLE_ERRORS.ORA_13645, wanted), systemError(), advisor(6896), sqltune(1362));
    return execution;
  }

  private report(): string {
    const task = this.reportedTask(1343, 1359, 1362);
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
    const task = this.reportedTask(1790, 1806, 1809);
    const kinds = (this.args.text('REC_TYPE') ?? ANY_KIND).toUpperCase().split(',').map(kind => kind.trim());
    if (kinds.some(kind => !SCRIPT_KINDS.has(kind))) throw failed(ORACLE_ERRORS.ORA_13788, tuner(14102), systemError(79), tuner(13901), tuner(14001), sqltune(1821));
    return tuningScript(task, kinds);
  }
}

export const isTuningFunction = (name: string): boolean => /^(?:SYS\.)?DBMS_(?:SQLTUNE\.(?:REPORT|SCRIPT|CREATE|EXECUTE)_TUNING_TASK|ADVISOR\.GET_TASK_REPORT)$/.test(name);

export function callDbmsSqltune(api: AdvisorApi | undefined, name: string, given: readonly CallArg[], site: PackageCallSite): PackageOutcome {
  const [, packageName, member] = MEMBER.exec(name) ?? [];
  if (api === undefined || member === undefined) return { handled: false };
  return new TaskCalls(api, packageName, new PackageArguments(acceptedParameters(packageName, member, given, site), given, site)).run(member);
}

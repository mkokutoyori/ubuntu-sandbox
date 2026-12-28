import { queryResult } from '../../engine/executor/ResultSet';
import type { CellValue } from '../../engine/storage/BaseStorage';
import { isTuning, lastExecution, recommendedShrinks, TUNING_EXECUTION, type AdvisorTask, type SegmentTask, type TaskExecution } from '../advisor/AdvisorTasks';
import { findingText } from '../advisor/findingTexts';
import type { TuningFinding, TuningOutcome } from '../advisor/SqlTuningAdvisor';
import { objectTypeId, SEGMENT_ADVISOR, taskParametersOf, TUNING_ADVISOR } from '../advisor/taskParameters';
import { capturedViewShape } from './realColumnTypes';
import { registerView } from './registry';

type NamedRow = Readonly<Record<string, CellValue>>;

const ADVISOR_IDS = { [TUNING_ADVISOR]: 4, [SEGMENT_ADVISOR]: 5 } as const;
const SHRINK_COMMAND_ID = 36;
const STATEMENT_OBJECT = 1;
const VIEW_ORDER: readonly TuningFinding['kind'][] = ['CARTESIAN PRODUCT', 'UNION', 'INDEX', 'STATISTICS'];
const RECOMMENDATION_TYPES: Readonly<Record<TuningFinding['kind'], string>> = { 'CARTESIAN PRODUCT': 'RESTRUCTURE SQL', UNION: 'RESTRUCTURE SQL', INDEX: 'INDEX', STATISTICS: 'STATISTICS' };
const REWRITE_QUERY = { COMMAND: 'REWRITE QUERY', COMMAND_ID: 33 };

const progress = (executed: boolean): NamedRow => ({ STATUS: executed ? 'COMPLETED' : 'INITIAL', 'STATUS#': executed ? 3 : 1 });
const executionProgress = (execution: TaskExecution | null): NamedRow =>
  (execution === null || execution.failure === null ? progress(execution !== null) : { STATUS: 'FATAL ERROR', 'STATUS#': 6, ERROR_MESSAGE: execution.failure });
const progressOf = (task: AdvisorTask): NamedRow => executionProgress(lastExecution<unknown>(task));
const taskIdentity = ({ owner, id, name }: AdvisorTask): NamedRow => ({ OWNER: owner, TASK_ID: id, TASK_NAME: name });

function advisorView(name: string, comment: string, rowsOf: (task: AdvisorTask) => readonly NamedRow[]): void {
  registerView({
    name, comment,
    query({ instance }) {
      const columns = capturedViewShape(name)!;
      const rows = instance.advisorTasks.all().flatMap(task => rowsOf(task).map((row): NamedRow => ({ ...taskIdentity(task), ...row })));
      return queryResult(columns, rows.map(row => columns.map(column => row[column.name] ?? null)));
    },
  });
}

const ranked = ({ outcome }: TaskExecution<TuningOutcome>): { finding: TuningFinding; rank: number }[] =>
  [...outcome.findings].sort((left, right) => VIEW_ORDER.indexOf(left.kind) - VIEW_ORDER.indexOf(right.kind)).map((finding, at) => ({ finding, rank: at + 1 }));

const perFinding = (rowsOf: (finding: TuningFinding, rank: number) => readonly NamedRow[], segmentRows: (task: SegmentTask) => readonly NamedRow[]) => (task: AdvisorTask): readonly NamedRow[] => !isTuning(task) ? segmentRows(task) : task.executions.flatMap(execution => ranked(execution).flatMap(({ finding, rank }) => rowsOf(finding, rank).map(row => ({ EXECUTION_NAME: execution.name, ...row }))));

function actionsOf(finding: TuningFinding): readonly NamedRow[] {
  switch (finding.kind) {
    case 'INDEX': return finding.indexes.map(({ owner, name, table, key }) => ({
      COMMAND: 'CREATE INDEX', COMMAND_ID: 2, ATTR1: `${owner}.${name}`, ATTR3: `${owner}.${table}`, ATTR4: 'BTREE', ATTR5: `(${key})`, ATTR6: '',
    }));
    case 'STATISTICS': return [{ COMMAND: 'GATHER TABLE STATISTICS', COMMAND_ID: 28, ATTR1: finding.owner, ATTR2: finding.table, ATTR3: finding.indexed ? 'CASCADE' : null }];
    default: return [REWRITE_QUERY];
  }
}

advisorView('DBA_ADVISOR_TASKS', 'Advisor tasks', task => {
  const last = lastExecution<unknown>(task);
  return [{
    DESCRIPTION: task.description, ADVISOR_NAME: task.advisor, ADVISOR_ID: ADVISOR_IDS[task.advisor], CREATED: task.createdAt, LAST_MODIFIED: task.modifiedAt,
    PARENT_TASK_ID: 0, PARENT_RXEC_ID: 0, PARENT_REC_ID: 0, ...(last === null ? {} : { LAST_EXECUTION: last.name, EXECUTION_TYPE: isTuning(task) ? TUNING_EXECUTION : null, EXECUTION_DESCRIPTION: last.description, EXECUTION_START: last.startedAt, EXECUTION_END: last.endedAt }),
    ...progressOf(task), PCT_COMPLETION_TIME: 0, PROGRESS_METRIC: 0, ACTIVITY_COUNTER: 0, RECOMMENDATION_COUNT: 0,
    SOURCE: 'PRIMARY', HOW_CREATED: 'CMD', READ_ONLY: 'FALSE', SYSTEM_TASK: 'FALSE',
  }];
});

advisorView('DBA_ADVISOR_EXECUTIONS', 'Executions of the advisor tasks', task => (task.executions as readonly TaskExecution[]).map(execution => ({
  EXECUTION_NAME: execution.name, EXECUTION_ID: execution.id, DESCRIPTION: execution.description, EXECUTION_TYPE: isTuning(task) ? TUNING_EXECUTION : null,
  EXECUTION_START: execution.startedAt, EXECUTION_LAST_MODIFIED: execution.endedAt, EXECUTION_END: execution.endedAt,
  REQUESTED_DOP: 0, ACTUAL_DOP: 1, CONCURRENT_EXECUTION: 'OFF', ADVISOR_NAME: task.advisor, ADVISOR_ID: ADVISOR_IDS[task.advisor], ...executionProgress(execution),
})));

advisorView('DBA_ADVISOR_PARAMETERS', 'Parameters of the advisor tasks', task => taskParametersOf(task.advisor).map(({ name, value, type, modifiableAnytime, description }) => ({
  PARAMETER_NAME: name, PARAMETER_VALUE: task.parameters.get(name) ?? value, PARAMETER_TYPE: type, IS_DEFAULT: task.parameters.has(name) ? 'N' : 'Y', IS_OUTPUT: 'N',
  IS_MODIFIABLE_ANYTIME: modifiableAnytime ? 'Y' : 'N', DESCRIPTION: description,
})));

advisorView('DBA_ADVISOR_FINDINGS', 'Advisor framework findings', perFinding((finding, rank) => [{
  FINDING_ID: rank, FINDING_NAME: 'normal, successful completion', TYPE: 'PROBLEM', TYPE_ID: 1, PARENT: 0, OBJECT_ID: STATEMENT_OBJECT, IMPACT: 0,
  MESSAGE: findingText(finding).message, FILTERED: 'N', FLAGS: 0,
}], task => (lastExecution(task)?.outcome ?? []).map(({ objectId, worthShrinking, message, spaces }, at) => ({
  FINDING_ID: at + 1, TYPE: worthShrinking ? 'INFORMATION' : 'PROBLEM', TYPE_ID: worthShrinking ? 4 : 1, PARENT: at + 1, OBJECT_ID: objectId,
  MESSAGE: message, MORE_INFO: spaces, FILTERED: 'N',
}))));

advisorView('DBA_ADVISOR_RECOMMENDATIONS', 'Advisor framework recommendations', perFinding((finding, rank) => [{
  REC_ID: rank, FINDING_ID: rank, TYPE: RECOMMENDATION_TYPES[finding.kind], RANK: 0, BENEFIT: finding.kind === 'INDEX' ? Math.round(finding.benefit * 10000) : 0,
  FLAGS: 0, FILTERED: 'N', REC_TYPE_ID: 0,
}], task => recommendedShrinks(task).map((finding, at) => ({
  REC_ID: at + 1, FINDING_ID: lastExecution(task)!.outcome.indexOf(finding) + 1, BENEFIT_TYPE: finding.message, ANNOTATION_STATUS: task.marks.get(at + 1) ?? null, FILTERED: 'N',
}))));

advisorView('DBA_ADVISOR_RATIONALE', 'Rationales of the advisor recommendations', perFinding((finding, rank) => [{
  REC_ID: rank, RATIONALE_ID: rank, IMPACT: 0, MESSAGE: findingText(finding).rationale, OBJECT_ID: STATEMENT_OBJECT, TYPE: 'RECOMMENDATION', ATTR5: '',
}], () => []));

const shrinkActions = (task: SegmentTask): readonly NamedRow[] => recommendedShrinks(task).map(({ objectId, shrink, enableRowMovement }, at) => ({
  REC_ID: at + 1, ACTION_ID: at + 1, OBJECT_ID: objectId, COMMAND: 'SHRINK SPACE', COMMAND_ID: SHRINK_COMMAND_ID, FILTERED: 'N', RESULT_STATUS: 'NOT AUTOMATED',
  ATTR1: shrink, ATTR2: `${shrink} COMPACT`, ATTR3: enableRowMovement,
}));

advisorView('DBA_ADVISOR_ACTIONS', 'Advisor framework actions', task => !isTuning(task) ? shrinkActions(task) : task.executions.flatMap(execution => {
  const actions = ranked(execution).flatMap(({ finding, rank }) => actionsOf(finding).map(action => ({ rank, finding, action })));
  return actions.map(({ rank, finding, action }, at) => ({
    EXECUTION_NAME: execution.name, REC_ID: rank, ACTION_ID: at + 1, OBJECT_ID: STATEMENT_OBJECT, FLAGS: 0, NUM_ATTR1: 0, NUM_ATTR2: 0, NUM_ATTR3: 0, NUM_ATTR4: 0, NUM_ATTR5: 0,
    MESSAGE: findingText(finding).recommendation, FILTERED: 'N', RESULT_STATUS: 'NOT AUTOMATED', ...action,
  }));
}));

advisorView('DBA_ADVISOR_LOG', 'Latest execution of each advisor task', (task) => {
  const last = lastExecution<unknown>(task);
  return [{ EXECUTION_START: last?.startedAt ?? null, EXECUTION_END: last?.endedAt ?? null, ...progressOf(task), PCT_COMPLETION_TIME: 0, PROGRESS_METRIC: 0, ACTIVITY_COUNTER: 0, RECOMMENDATION_COUNT: 0 }];
});

advisorView('DBA_ADVISOR_OBJECTS', 'Advisor framework objects', task => (isTuning(task) ? [] : task.objects).map(({ id, type, attributes: [attr1, attr2, attr3, attr4, attr5] }) => ({
  OBJECT_ID: id, TYPE: type, TYPE_ID: objectTypeId(type), ATTR1: attr1, ATTR2: attr2, ATTR3: attr3, ATTR4: attr4, ATTR5: attr5,
})));

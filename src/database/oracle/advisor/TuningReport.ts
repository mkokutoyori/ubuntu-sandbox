import { formatPlan, parsePlanFormat } from '../plan/PlanFormatter';
import type { ExecutionPlan } from '../plan/ExecutionPlan';
import { sqlIdentity } from '../views/sqlId';
import { lastExecution, parameterOf, TUNING_EXECUTION, type TaskExecution, type TuningTask } from './AdvisorTasks';
import { createIndexText, findingText } from './findingTexts';
import type { TuningFinding, TuningOutcome } from './SqlTuningAdvisor';

const WIDTH = 78;
const STATEMENT_WIDTH = 77;
const RULE = '-'.repeat(79);
export const REPORT_LEVELS = ['BASIC', 'TYPICAL', 'ALL'] as const;
export const REPORT_SECTIONS = ['SUMMARY', 'FINDINGS', 'PLANS', 'INFORMATION', 'ERRORS', 'ALL'] as const;
export type ReportLevel = typeof REPORT_LEVELS[number];
export type ReportSection = typeof REPORT_SECTIONS[number];
export const SCRIPT_KINDS: ReadonlySet<string> = new Set(['ALL', 'INDEXES', 'STATISTICS', 'PROFILES']);
const KIND_OF_SCRIPT: Readonly<Partial<Record<TuningFinding['kind'], string>>> = { INDEX: 'INDEXES', STATISTICS: 'STATISTICS' };

export interface ReportOptions {
  readonly level: ReportLevel;
  readonly section: ReportSection;
  readonly timeText: (at: Date) => string;
}

function wrapped(text: string, first: string, hanging: string, width = WIDTH): string[] {
  const lines: string[] = [];
  let line = first;
  let empty = true;
  for (const word of text.split(' ')) {
    if (!empty && line.length + 1 + word.length > width) {
      lines.push(line);
      line = hanging + word;
      continue;
    }
    line += empty ? word : ` ${word}`;
    empty = false;
  }
  return [...lines, line];
}

const indented = (text: string, width: number): string[] => wrapped(text, ' '.repeat(width), ' '.repeat(width));
const underlined = (title: string, margin = ''): string[] => [`${margin}${title}`, `${margin}${'-'.repeat(title.length)}`];
const sectionTitle = (title: string): string[] => [RULE, title, RULE];

function generalInformation(task: TuningTask, execution: TaskExecution<TuningOutcome>, { level, timeText }: ReportOptions): string[] {
  const field = (name: string, value: string): string => `${name.padEnd(19)}: ${value}`;
  const detailed = level === 'ALL';
  return [
    'GENERAL INFORMATION SECTION', RULE,
    field('Tuning Task Name', task.name), field('Tuning Task Owner', task.owner), ...(detailed ? [field('Tuning Task ID', String(task.id))] : []),
    field('Workload Type', 'Single SQL Statement'),
    ...(detailed || task.executions.length > 1 ? [field('Execution Count', String(task.executions.length)), field('Current Execution', execution.name), field('Execution Type', TUNING_EXECUTION)] : []),
    field('Scope', parameterOf(task, 'MODE')), field('Time Limit(seconds)', parameterOf(task, 'TIME_LIMIT')), field('Completion Status', 'COMPLETED'),
    field('Started at', timeText(execution.startedAt)), field('Completed at', timeText(execution.endedAt)), '',
  ];
}

function statementLines({ schema, sqlText }: TuningTask): string[] {
  const label = 'SQL Text   : ';
  const margin = ' '.repeat(label.length);
  const text = sqlText.split('\n').flatMap((line, at) => wrapped(line, at === 0 ? label : margin, margin, STATEMENT_WIDTH));
  return [RULE, `Schema Name: ${schema}`, `SQL ID     : ${sqlIdentity(sqlText).sqlId}`, ...text, ''];
}

function detailedFinding(finding: TuningFinding, rank: number): string[] {
  const { title, message, recommendation, command, rationale, rationaleReported } = findingText(finding);
  const benefit = finding.kind === 'INDEX' ? `Recommendation (estimated benefit: ${(finding.benefit * 100).toFixed(2).replace(/\.?0+$/, '')}%)` : 'Recommendation';
  const advice = wrapped(recommendation, '  - ', '    ');
  const actions = finding.kind === 'INDEX' ? finding.indexes.flatMap((index, at) => [...(at === 0 ? [] : ['']), ...advice, `    ${createIndexText(index)}`])
    : [...advice, ...(command === null ? [] : wrapped(command, ' '.repeat(4), ' '.repeat(12)))];
  return [
    '', ...underlined(`${rank}- ${title}`), ...indented(message, 2), '', ...underlined(benefit, '  '), ...actions,
    ...(rationaleReported ? ['', ...underlined('Rationale', '  '), ...indented(rationale, 4)] : []),
  ];
}

function findingsSection(findings: readonly TuningFinding[], level: ReportLevel): string[] {
  const count = `FINDINGS SECTION (${findings.length} finding${findings.length === 1 ? '' : 's'})`;
  const listed = level === 'BASIC'
    ? findings.flatMap((finding, at) => wrapped(findingText(finding).message, `${at + 1}- `, '   ', WIDTH))
    : findings.flatMap((finding, at) => detailedFinding(finding, at + 1));
  return [...sectionTitle(count), ...listed, ''];
}

function plansSection(original: ExecutionPlan, withIndexes: ExecutionPlan | null, level: ReportLevel): string[] {
  const options = parsePlanFormat(level)!;
  const shown = (title: string, plan: ExecutionPlan): string[] => [...underlined(title), ...formatPlan(plan, options, false), ''];
  return [...sectionTitle('EXPLAIN PLANS SECTION'), '', ...shown('1- Original', original), ...(withIndexes === null ? [] : shown('2- Using New Indices', withIndexes))];
}

function informationSection(outcome: TuningOutcome): string[] {
  const notes = [
    ...(outcome.supported ? [] : ['Type of SQL statement not supported.']),
    ...(outcome.missingBinds ? ["At least one important bind value was missing for this sql statement. The accuracy of the advisor's analysis may depend on all important bind values being supplied."] : []),
  ];
  return notes.length === 0 ? [] : [...sectionTitle('ADDITIONAL INFORMATION SECTION'), ...notes.flatMap(note => wrapped(note, '- ', '  ')), ''];
}

export function tuningReport(task: TuningTask, execution: TaskExecution<TuningOutcome>, options: ReportOptions): string {
  const { outcome } = execution;
  const wants = (section: ReportSection): boolean => options.section === 'ALL' || options.section === 'SUMMARY' || options.section === section;
  const found = [
    ...(outcome.findings.length > 0 && wants('FINDINGS') ? findingsSection(outcome.findings, options.level) : []),
    ...(wants('INFORMATION') ? informationSection(outcome) : []),
    ...(outcome.error !== null && wants('ERRORS') ? [...sectionTitle('ERRORS SECTION'), ...wrapped(outcome.error, '- ', '  '), ''] : []),
    ...(outcome.findings.length > 0 && outcome.original !== null && wants('PLANS') ? plansSection(outcome.original, outcome.withIndexes, options.level) : []),
  ];
  const nothing = outcome.findings.length === 0 && outcome.error === null && outcome.supported ? [RULE, 'There are no recommendations to improve the statement.', ''] : [];
  return [...generalInformation(task, execution, options), ...statementLines(task), ...found, ...nothing, RULE, ''].join('\n');
}

const SCRIPT_BANNER = [
  '-----------------------------------------------------------------',
  '-- Script generated by DBMS_SQLTUNE package, advisor framework --',
  '-- Use this script to implement some of the recommendations    --',
  '-- made by the SQL tuning advisor.                             --',
  '--                                                             --',
  '-- NOTE: this script may need to be edited for your system     --',
  '--       (index names, privileges, etc) before it is executed. --',
  '-----------------------------------------------------------------',
];

export function tuningScript(task: TuningTask, kinds: readonly string[]): string {
  const findings = lastExecution(task)?.outcome.findings ?? [];
  const wanted = findings.filter(({ kind }) => kinds.includes('ALL') || kinds.includes(KIND_OF_SCRIPT[kind] ?? ''));
  const commands = wanted.flatMap(finding => {
    if (finding.kind === 'INDEX') return finding.indexes.map(createIndexText);
    const { command } = findingText(finding);
    return command === null ? [] : [command];
  });
  return commands.length === 0 ? 'There are no recommended actions for this task under the given filters.\n' : [...SCRIPT_BANNER, ...commands, ''].join('\n');
}

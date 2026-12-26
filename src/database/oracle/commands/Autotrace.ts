import type { StatisticName } from '../statistics/SystemStatistics';
import { ORACLE_ERRORS, oracleError } from '../OracleConfig';

export type AutotraceMode = 'OFF' | 'ON' | 'TRACEONLY';

export interface AutotraceSetting {
  readonly mode: AutotraceMode;
  readonly explain: boolean;
  readonly statistics: boolean;
}

export const AUTOTRACE_OFF: AutotraceSetting = { mode: 'OFF', explain: false, statistics: false };

export const AUTOTRACE_USAGE = 'Usage: SET AUTOT[RACE] {OFF | ON | TRACE[ONLY]} [EXP[LAIN]] [STAT[ISTICS]]';

const abbreviates = (word: string, keyword: string, shortest: number): boolean =>
  word.length >= shortest && keyword.startsWith(word);

function modeNamed(word: string): AutotraceMode | null {
  if (word === 'OFF') return 'OFF';
  if (word === 'ON') return 'ON';
  return abbreviates(word, 'TRACEONLY', 5) ? 'TRACEONLY' : null;
}

export interface ParsedAutotrace {
  readonly setting: AutotraceSetting;
  readonly rest: readonly string[];
}

export function parseAutotrace(words: readonly string[]): ParsedAutotrace | null {
  const mode = words.length === 0 ? null : modeNamed(words[0].toUpperCase());
  if (mode === null) return null;
  let explain = false;
  let statistics = false;
  let next = 1;
  for (; next < words.length; next++) {
    const word = words[next].toUpperCase();
    if (abbreviates(word, 'EXPLAIN', 3)) explain = true;
    else if (abbreviates(word, 'STATISTICS', 4)) statistics = true;
    else break;
  }
  const rest = words.slice(next);
  if (mode === 'OFF') return { setting: AUTOTRACE_OFF, rest };
  if (!explain && !statistics) return { setting: { mode, explain: true, statistics: true }, rest };
  return { setting: { mode, explain, statistics }, rest };
}

export function withoutStatistics(setting: AutotraceSetting): AutotraceSetting {
  return setting.explain ? { ...setting, statistics: false } : AUTOTRACE_OFF;
}

export function describeAutotrace(setting: AutotraceSetting): string {
  if (setting.mode === 'OFF') return 'autotrace OFF';
  return ['autotrace', setting.mode, ...(setting.explain ? ['EXPLAIN'] : []), ...(setting.statistics ? ['STATISTICS'] : [])].join(' ');
}

export type TracedStatement = 'query' | 'dml';

export function tracedStatement(sql: string): TracedStatement | null {
  const verb = /^\s*(\w+)/.exec(sql)?.[1]?.toUpperCase();
  if (verb === 'SELECT' || verb === 'WITH') return 'query';
  if (verb === 'INSERT' || verb === 'UPDATE' || verb === 'DELETE' || verb === 'MERGE') return 'dml';
  return null;
}

export function describesOnly(setting: AutotraceSetting, statement: TracedStatement): boolean {
  return setting.mode === 'TRACEONLY' && !setting.statistics && statement === 'query';
}

export const AUTOTRACE_STATISTICS: readonly StatisticName[] = [
  'recursive calls',
  'db block gets',
  'consistent gets',
  'physical reads',
  'redo size',
  'bytes sent via SQL*Net to client',
  'bytes received via SQL*Net from client',
  'SQL*Net roundtrips to/from client',
  'sorts (memory)',
  'sorts (disk)',
];

const STATISTIC_VALUE_WIDTH = 11;
const SECTION_RULE = '-'.repeat(58);

const statisticLine = (value: number, name: string): string => `${String(value).padStart(STATISTIC_VALUE_WIDTH)}  ${name}`;

export const SESSION_IDENTIFIER_QUERY = 'SELECT DISTINCT SID FROM V$MYSTAT';

export const STATISTIC_NUMBERS_QUERY =
  `SELECT STATISTIC# S, NAME FROM SYS.V_$STATNAME WHERE NAME IN (${AUTOTRACE_STATISTICS.map(name => `'${name}'`).join(',')}) ORDER BY S`;

export interface TracedStatistics {
  readonly numbers: readonly number[];
  readonly names: readonly string[];
}

export function tracedStatisticsOf(rows: readonly (readonly unknown[])[]): TracedStatistics {
  return { numbers: rows.map(([number]) => Number(number)), names: rows.map(([, name]) => String(name)) };
}

export function statisticValuesQuery(sid: number, statistics: TracedStatistics): string {
  return `SELECT PT.VALUE FROM SYS.V_$SESSTAT PT WHERE PT.SID=${sid} AND PT.STATISTIC# IN (${statistics.numbers.join(',')}) ORDER BY PT.STATISTIC#`;
}

export function statisticValuesOf(rows: readonly (readonly unknown[])[]): number[] {
  return rows.map(([value]) => Number(value) || 0);
}

export function statisticsReport(
  statistics: TracedStatistics, before: readonly number[], after: readonly number[], rowsProcessed: number,
): string[] {
  return [
    '',
    'Statistics',
    SECTION_RULE,
    ...statistics.names.map((name, index) => statisticLine((after[index] ?? 0) - (before[index] ?? 0), name)),
    statisticLine(rowsProcessed, 'rows processed'),
    '',
  ];
}

export const AUTOTRACE_STATEMENT_ID = 'PLUS4294967295';

export const explainPlanStatement = (sql: string): string =>
  `EXPLAIN PLAN SET STATEMENT_ID='${AUTOTRACE_STATEMENT_ID}' FOR ${sql}`;

export const PLAN_DISPLAY_QUERY =
  `SELECT PLAN_TABLE_OUTPUT FROM TABLE(DBMS_XPLAN.DISPLAY('PLAN_TABLE', '${AUTOTRACE_STATEMENT_ID}'))`;

export const EXPLAINED_ROWS_REMOVAL = `DELETE FROM PLAN_TABLE WHERE STATEMENT_ID='${AUTOTRACE_STATEMENT_ID}'`;

export function explainReport(planLines: readonly string[]): string[] {
  return ['', 'Execution Plan', SECTION_RULE, ...planLines, ''];
}

export function failedExplainReport(errorLines: readonly string[]): string[] {
  return ['', 'Execution Plan', SECTION_RULE, ...errorLines, oracleError(ORACLE_ERRORS.SP2_0612, 'EXPLAIN')];
}

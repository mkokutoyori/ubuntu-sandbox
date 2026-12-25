import { wrappedText } from './WrappedText';
import { cursorFilter, hasNoCost, hasNoEstimate, insertsOnlyValues, operationOf, type ExecutionPlan, type PlanNode } from './ExecutionPlan';

export interface PlanFormatOptions {
  predicate: boolean;
  note: boolean;
  bytes: boolean;
  cost: boolean;
  rows: boolean;
  time: boolean;
  basic: boolean;
  runtimeStatistics: boolean;
}

const PRESETS: Record<string, PlanFormatOptions> = {
  BASIC: { predicate: false, note: false, bytes: false, cost: false, rows: false, time: false, basic: true, runtimeStatistics: false },
  TYPICAL: { predicate: true, note: true, bytes: true, cost: true, rows: true, time: true, basic: false, runtimeStatistics: false },
};
const RUNTIME_STATISTICS: PlanFormatOptions = { ...PRESETS.TYPICAL, bytes: false, cost: false, time: false, runtimeStatistics: true };
const RUNTIME_STATISTICS_LEVELS: ReadonlySet<string> = new Set(['ALLSTATS', 'IOSTATS', 'MEMSTATS', 'RUNSTATS_LAST', 'RUNSTATS_TOT']);
PRESETS.SERIAL = PRESETS.TYPICAL;
PRESETS.ALL = PRESETS.TYPICAL;
PRESETS.ADVANCED = PRESETS.TYPICAL;

const UNRENDERED_SECTIONS: ReadonlySet<string> = new Set(['PARTITION', 'PARALLEL', 'PROJECTION', 'ALIAS', 'REMOTE', 'OUTLINE', 'ADAPTIVE']);

export function parseCursorPlanFormat(format: string | null | undefined): PlanFormatOptions | null {
  const tokens = (format ?? '').trim().toUpperCase().split(/[\s,]+/).filter(Boolean);
  const collected = tokens.some(token => RUNTIME_STATISTICS_LEVELS.has(token.replace(/^\+/, '')));
  const others = tokens.filter(token => !collected || (!RUNTIME_STATISTICS_LEVELS.has(token.replace(/^\+/, '')) && token !== 'LAST'));
  return parsePlanFormat(others.join(' '), collected ? RUNTIME_STATISTICS : PRESETS.TYPICAL);
}

export function parsePlanFormat(format: string | null | undefined, preset = PRESETS.TYPICAL): PlanFormatOptions | null {
  const tokens = (format ?? '').trim().split(/[\s,]+/).filter(Boolean).map(token => token.toUpperCase());
  const levels = tokens.filter(token => PRESETS[token]);
  const options: PlanFormatOptions = { ...(levels.length === 0 ? preset : PRESETS[levels[0]]) };
  for (const token of tokens) {
    if (levels.includes(token)) continue;
    const on = !token.startsWith('-');
    const section = token.replace(/^[+-]/, '');
    switch (section) {
      case 'PREDICATE': options.predicate = on; break;
      case 'NOTE': options.note = on; break;
      case 'BYTES': options.bytes = on; break;
      case 'COST': options.cost = on; break;
      case 'ROWS': options.rows = on; break;
      default: if (!UNRENDERED_SECTIONS.has(section)) return null;
    }
  }
  return options;
}

function abbreviate(value: number, base: number): string {
  if (value < 100000) return String(Math.round(value));
  const units = ['K', 'M', 'G', 'T', 'P'];
  let scaled = value;
  let unit = -1;
  while (scaled >= 100000 && unit < units.length - 1) { scaled /= base; unit++; }
  return `${Math.round(scaled)}${units[unit]}`;
}

function pad(text: string, width: number): string {
  return text.length >= width ? text : text + ' '.repeat(width - text.length);
}

function lpad(text: string, width: number): string {
  return text.length >= width ? text : ' '.repeat(width - text.length) + text;
}

const PREDICATE_INDENT = ' '.repeat(14);
const BLANK_LINE = ' ';

function hasBytes(node: PlanNode, nodes: readonly PlanNode[]): boolean {
  if (hasNoEstimate(node) || node.operation === 'FAST DUAL' || node.bytes === 0) return false;
  return node.operation !== 'INDEX' || nodes.find(({ id }) => id === node.parentId)?.operation !== 'TABLE ACCESS';
}

function cpuShare({ cost, ioCost }: PlanNode): string {
  const cpu = Math.max(0, cost - ioCost);
  return `(${cost === 0 ? 0 : Math.ceil((cpu * 100) / cost)})`;
}

function predicateLines(text: string): string[] {
  return wrappedText(text).map((line, at) => (at === 0 ? line : `${PREDICATE_INDENT}${line}`));
}

const RUNTIME_STATISTICS_WARNING: readonly string[] = [
  '   - Warning: basic plan statistics not available. These are only collected when:',
  "       * hint 'gather_plan_statistics' is used for the statement or",
  "       * parameter 'statistics_level' is set to 'ALL', at session or system level",
];

const FULL_COST = '(100)';

export function formatPlan(plan: ExecutionPlan, options: PlanFormatOptions, statisticsMissing: boolean, executed = false): string[] {
  const nodes = plan.nodes;
  const insertsValues = insertsOnlyValues(nodes);
  const uncosted = executed && insertsValues;
  const isRoot = (node: PlanNode): boolean => executed && node.depth === 0;
  const withBytes = options.bytes && nodes.some(n => hasBytes(n, nodes));
  const predicated = new Set(options.predicate ? nodes.filter(n => n.accessPredicates || n.filterPredicates).map(n => n.id) : []);
  const operationWidth = Math.max(18, 1 + Math.max(...nodes.map(n => n.depth + operationOf(n).length)));
  const nameWidth = Math.max(4, ...nodes.map(n => (n.objectName ?? '').length)) + 2;

  const header: string[] = [' Id  ', pad(' Operation', operationWidth), pad(' Name', nameWidth)];
  const body: string[][] = nodes.map(n => [
    `${predicated.has(n.id) ? '*' : ' '}${lpad(String(n.id), 3)} `,
    pad(` ${' '.repeat(n.depth)}${operationOf(n)}`, operationWidth),
    pad(` ${n.objectName ?? ''}`, nameWidth),
  ]);
  const addColumn = (title: string, cell: (n: PlanNode) => string): void => {
    header.push(title);
    body.forEach((row, i) => row.push(cell(nodes[i])));
  };
  if (options.rows && !uncosted) {
    addColumn(options.runtimeStatistics ? ' E-Rows ' : ' Rows  ', n => {
      const width = options.runtimeStatistics ? 7 : 6;
      return hasNoEstimate(n) || isRoot(n) ? ' '.repeat(width + 1) : `${lpad(abbreviate(n.cardinality, 1000), width)} `;
    });
  }
  if (withBytes && !uncosted) addColumn(options.runtimeStatistics ? 'E-Bytes' : ' Bytes ', n => (hasBytes(n, nodes) && !isRoot(n) ? `${lpad(abbreviate(n.bytes, 1024), 6)} ` : '       '));
  if (options.cost && !uncosted) addColumn(' Cost (%CPU)', n => (hasNoCost(n) ? ' '.repeat(12) : ` ${lpad(String(n.cost), 5)} ${lpad(isRoot(n) ? FULL_COST : cpuShare(n), 5)}`));
  if (options.cost && uncosted) addColumn(' Cost  ', n => (hasNoCost(n) ? '       ' : `${lpad(String(n.cost), 6)} `));
  if (options.time && !uncosted) addColumn(' Time     ', n => (hasNoCost(n) || isRoot(n) || (executed && n.cost === 0) ? ' '.repeat(10) : ' 00:00:01 '));

  const line = (cells: string[]): string => `|${cells.join('|')}|`;
  const rule = '-'.repeat(line(header).length);
  const out: string[] = [insertsValues ? BLANK_LINE : `Plan hash value: ${plan.planHashValue}`, ...(insertsValues ? [] : [BLANK_LINE]), rule, line(header), rule];
  for (const row of body) out.push(line(row));
  out.push(rule);

  if (predicated.size > 0) {
    out.push(BLANK_LINE, 'Predicate Information (identified by operation id):', '-'.repeat(51), BLANK_LINE);
    for (const node of nodes) {
      if (node.accessPredicates) out.push(...predicateLines(`${lpad(String(node.id), 4)} - access(${node.accessPredicates})`));
      if (node.filterPredicates) {
        out.push(...predicateLines(`${node.accessPredicates ? '      ' : `${lpad(String(node.id), 4)} -`} filter(${executed ? cursorFilter(node.filterPredicates) : node.filterPredicates})`));
      }
    }
  }

  const sampled = statisticsMissing && nodes.some(n => (n.operation === 'TABLE ACCESS' && n.options !== 'BY INDEX ROWID') || (n.operation === 'INDEX' && n.options !== 'UNIQUE SCAN'));
  const notes = [
    ...(sampled ? ['   - dynamic statistics used: dynamic sampling (level=2)'] : []),
    ...(plan.adaptive ? ['   - this is an adaptive plan'] : []),
    ...(uncosted ? ['   - cpu costing is off (consider enabling it)'] : []),
    ...(options.runtimeStatistics ? RUNTIME_STATISTICS_WARNING : []),
  ];
  if (options.note && notes.length > 0) out.push(BLANK_LINE, 'Note', '-----', ...notes);
  return out;
}

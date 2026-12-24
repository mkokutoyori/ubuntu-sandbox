import { hasNoCost, hasNoEstimate, type ExecutionPlan, type PlanNode } from './ExecutionPlan';

export interface PlanFormatOptions {
  predicate: boolean;
  note: boolean;
  bytes: boolean;
  cost: boolean;
  rows: boolean;
  time: boolean;
  basic: boolean;
}

const PRESETS: Record<string, PlanFormatOptions> = {
  BASIC: { predicate: false, note: false, bytes: false, cost: false, rows: false, time: false, basic: true },
  TYPICAL: { predicate: true, note: true, bytes: true, cost: true, rows: true, time: true, basic: false },
};
PRESETS.SERIAL = PRESETS.TYPICAL;
PRESETS.ALL = PRESETS.TYPICAL;
PRESETS.ADVANCED = PRESETS.TYPICAL;

const UNRENDERED_SECTIONS: ReadonlySet<string> = new Set(['PARTITION', 'PARALLEL', 'PROJECTION', 'ALIAS', 'REMOTE', 'OUTLINE', 'ADAPTIVE']);

export function parsePlanFormat(format: string | null | undefined): PlanFormatOptions | null {
  const tokens = (format ?? '').trim().split(/[\s,]+/).filter(Boolean).map(token => token.toUpperCase());
  const levels = tokens.filter(token => PRESETS[token]);
  const options: PlanFormatOptions = { ...PRESETS[levels[0] ?? 'TYPICAL'] };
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
const OPTION_IN_NAME = /^(?:SORT|WINDOW) |^HASH (?:GROUP BY|UNIQUE)$/;

function operationOf(node: PlanNode): string {
  if (node.options === 'CARTESIAN') return `${node.operation} CARTESIAN`;
  return node.options === '' && OPTION_IN_NAME.test(node.operation) ? node.operation : `${node.operation} ${node.options}`;
}

function planHash(plan: ExecutionPlan): number {
  let hash = 2166136261;
  const text = plan.nodes.map(n => `${n.id}|${n.depth}|${operationOf(n)}|${n.objectName ?? ''}`).join(';');
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash >>> 0;
}

function hasBytes(node: PlanNode, nodes: readonly PlanNode[]): boolean {
  if (hasNoEstimate(node) || node.operation === 'FAST DUAL' || node.bytes === 0) return false;
  return node.operation !== 'INDEX' || nodes.find(({ id }) => id === node.parentId)?.operation !== 'TABLE ACCESS';
}

function cpuShare({ cost, ioCost }: PlanNode): string {
  const cpu = Math.max(0, cost - ioCost);
  return `(${cost === 0 ? 0 : Math.ceil((cpu * 100) / cost)})`;
}

function wrappedPredicate(text: string, width: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/ (?=\S)/)) {
    const candidate = line === '' ? word : `${line} ${word}`;
    if (line === '' || candidate.length <= width || !line.includes('(')) { line = candidate; continue; }
    lines.push(lines.length === 0 ? line : `${PREDICATE_INDENT}${line}`);
    line = word;
  }
  return [...lines, lines.length === 0 ? line : `${PREDICATE_INDENT}${line}`];
}

export function formatPlan(plan: ExecutionPlan, options: PlanFormatOptions, statisticsMissing: boolean): string[] {
  const nodes = plan.nodes;
  const withBytes = options.bytes && nodes.some(n => n.depth > 0 && hasBytes(n, nodes));
  const predicated = new Set(nodes.filter(n => n.accessPredicates || n.filterPredicates).map(n => n.id));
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
  if (options.rows) addColumn(' Rows  ', n => (hasNoEstimate(n) ? '       ' : `${lpad(abbreviate(n.cardinality, 1000), 6)} `));
  if (withBytes) addColumn(' Bytes ', n => (hasBytes(n, nodes) ? `${lpad(abbreviate(n.bytes, 1024), 6)} ` : '       '));
  if (options.cost) addColumn(' Cost (%CPU)', n => (hasNoCost(n) ? ' '.repeat(12) : ` ${lpad(String(n.cost), 5)} ${lpad(cpuShare(n), 5)}`));
  if (options.time) addColumn(' Time     ', n => (hasNoCost(n) ? ' '.repeat(10) : ' 00:00:01 '));

  const line = (cells: string[]): string => `|${cells.join('|')}|`;
  const rule = '-'.repeat(line(header).length);
  const insertsValues = nodes.length === 2 && nodes[1].operation === 'LOAD TABLE CONVENTIONAL';
  const out: string[] = [insertsValues ? '' : `Plan hash value: ${planHash(plan)}`, ...(insertsValues ? [] : ['']), rule, line(header), rule];
  for (const row of body) out.push(line(row));
  out.push(rule);

  if (options.predicate && predicated.size > 0) {
    out.push('', 'Predicate Information (identified by operation id):', '-'.repeat(51), '');
    for (const node of nodes) {
      if (node.accessPredicates) out.push(...wrappedPredicate(`${lpad(String(node.id), 4)} - access(${node.accessPredicates})`, rule.length - 2));
      if (node.filterPredicates) {
        out.push(...wrappedPredicate(`${node.accessPredicates ? '      ' : `${lpad(String(node.id), 4)} -`} filter(${node.filterPredicates})`, rule.length - 2));
      }
    }
  }

  const sampled = statisticsMissing && nodes.some(n => (n.operation === 'TABLE ACCESS' && n.options !== 'BY INDEX ROWID') || (n.operation === 'INDEX' && n.options !== 'UNIQUE SCAN'));
  const notes = [
    ...(sampled ? ['   - dynamic statistics used: dynamic sampling (level=2)'] : []),
    ...(plan.adaptive ? ['   - this is an adaptive plan'] : []),
  ];
  if (options.note && notes.length > 0) out.push('', 'Note', '-----', ...notes);
  return out;
}

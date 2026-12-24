import type { ExecutionPlan, PlanNode } from './ExecutionPlan';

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

export function parsePlanFormat(format: string | null | undefined): PlanFormatOptions {
  const tokens = (format ?? 'TYPICAL').trim().split(/\s+/).filter(Boolean);
  const base = tokens.find(t => PRESETS[t.toUpperCase()]);
  const options: PlanFormatOptions = { ...PRESETS[base ? base.toUpperCase() : 'TYPICAL'] };
  for (const token of tokens) {
    const sign = token[0];
    if (sign !== '+' && sign !== '-') continue;
    const on = sign === '+';
    switch (token.slice(1).toUpperCase()) {
      case 'PREDICATE': options.predicate = on; break;
      case 'NOTE': options.note = on; break;
      case 'BYTES': options.bytes = on; break;
      case 'COST': options.cost = on; break;
      case 'ROWS': options.rows = on; break;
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

function operationOf(node: PlanNode): string {
  if (node.operation === 'INDEX') return `INDEX ${node.options}`;
  return node.options ? `${node.operation} ${node.options}` : node.operation;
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

function hasBytes(node: PlanNode): boolean {
  return node.operation !== 'INDEX' && node.operation !== 'FAST DUAL';
}

export function formatPlan(plan: ExecutionPlan, options: PlanFormatOptions, statisticsMissing: boolean): string[] {
  const nodes = plan.nodes;
  const withBytes = options.bytes && nodes.some(n => n.depth > 0 && hasBytes(n));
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
  if (options.rows) addColumn(' Rows  ', n => `${lpad(abbreviate(n.cardinality, 1000), 6)} `);
  if (withBytes) addColumn(' Bytes ', n => (hasBytes(n) ? `${lpad(abbreviate(n.bytes, 1024), 6)} ` : '       '));
  if (options.cost) addColumn(' Cost (%CPU)', n => ` ${lpad(String(n.cost), 5)} ${lpad('(0)', 5)}`);
  if (options.time) addColumn(' Time     ', () => ' 00:00:01 ');

  const line = (cells: string[]): string => `|${cells.join('|')}|`;
  const rule = '-'.repeat(line(header).length);
  const out: string[] = [`Plan hash value: ${planHash(plan)}`, '', rule, line(header), rule];
  for (const row of body) out.push(line(row));
  out.push(rule);

  if (options.predicate && predicated.size > 0) {
    out.push('', 'Predicate Information (identified by operation id):', '-'.repeat(51), '');
    for (const node of nodes) {
      if (node.accessPredicates) out.push(`${lpad(String(node.id), 4)} - access(${node.accessPredicates})`);
      if (node.filterPredicates) {
        out.push(node.accessPredicates
          ? `       filter(${node.filterPredicates})`
          : `${lpad(String(node.id), 4)} - filter(${node.filterPredicates})`);
      }
    }
  }

  if (options.note && statisticsMissing && nodes.some(n => n.operation === 'TABLE ACCESS' && n.options === 'FULL')) {
    out.push('', 'Note', '-----', '   - dynamic statistics used: dynamic sampling (level=2)');
  }
  return out;
}

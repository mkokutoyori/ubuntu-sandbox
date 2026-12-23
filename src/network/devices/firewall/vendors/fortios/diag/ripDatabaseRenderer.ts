import type { RipDatabaseRow } from '../../../routing/DynamicRoutingTypes';

const HEADER: readonly string[] = [
  'Codes: R - RIP, Rc - RIP connected, Rs - RIP static, K - Kernel,',
  '',
  '       C - Connected, S - Static, O - OSPF, I - IS-IS, B - BGP',
  '', '', '',
  '   Network            Next Hop         Metric From            If     Time',
];
const NETWORK_WIDTH = 19;
const NEXT_HOP_WIDTH = 20;
const METRIC_WIDTH = 3;
const FROM_WIDTH = 16;

function clockOf(seconds: number): string {
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

function rowOf(row: RipDatabaseRow): string {
  const metric = String(row.metric).padStart(METRIC_WIDTH);
  const left = `${row.code.padEnd(2)} ${row.network.padEnd(NETWORK_WIDTH)}${(row.nextHop ?? '').padEnd(NEXT_HOP_WIDTH)}${metric} ${(row.nextHop ?? '').padEnd(FROM_WIDTH)} `;
  return `${left}${row.iface}${row.remainingSec === undefined ? '' : ` ${clockOf(row.remainingSec)}`}`;
}

export function renderRipDatabase(rows: readonly RipDatabaseRow[]): string {
  return [...HEADER, ...rows.flatMap(row => ['', rowOf(row)])].join('\n');
}

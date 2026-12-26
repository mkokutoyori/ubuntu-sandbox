import { UNSET_CELL, renderTable, type TableCell, type TableColumn } from '../SystemdTable';
import type { SysCtlResult } from '../../LinuxProcessCommands';
import type { LinuxService } from '../../service/LinuxService';
import { fullUnitName, unitSuffix } from '../DependencyGraph';
import { formatTimestamp, formatTimestampRelative } from '../SystemdTime';
import type { UnitInspector } from '../properties/UnitInspector';
import { listenedAddresses, type UnitFacts } from '../properties/UnitProperties';
import { painted, systemdPalette } from '../SystemdColors';

export interface ActivationListRequest {
  readonly units: readonly LinuxService[];
  readonly selects: (unit: LinuxService) => boolean;
  readonly legend: boolean;
  readonly all: boolean;
  readonly showTypes: boolean;
  readonly color: boolean;
}

const left = (header: string): TableColumn => ({ header, align: 'left' });
const cell = (value: string): TableCell => ({ kind: 'string', value });
const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const EMPTY: TableCell = { kind: 'empty' };

function factsOf(type: 'timer' | 'socket', request: ActivationListRequest, inspector: UnitInspector): UnitFacts[] {
  return request.units
    .filter((unit) => unitSuffix(unit.name) === type && request.selects(unit))
    .map((unit) => inspector.facts(unit.name, 'pretty'));
}

function listed(columns: readonly TableColumn[], rows: readonly (readonly TableCell[])[], noun: string, { legend, all, color }: ActivationListRequest): SysCtlResult {
  const table = rows.length === 0 && !legend ? '' : renderTable(columns, rows, legend, systemdPalette(color), undefined, UNSET_CELL);
  const count = painted(`${rows.length} ${noun} listed.`, rows.length > 0 ? 'highlight' : 'highlightRed', color);
  const hint = all ? '' : `\nPass --all to see loaded but inactive ${noun}, too.`;
  return { output: (table + (legend ? `\n${count}${hint}` : '')).replace(/\n$/, ''), exitCode: 0 };
}

export function listTimers(request: ActivationListRequest, inspector: UnitInspector): SysCtlResult {
  const timers = factsOf('timer', request, inspector).map(({ id, timer, relations }) => ({
    id, next: timer?.nextUsec || Infinity, last: timer?.lastRealtime ?? 0, activates: relations('Triggers').join(', '),
  })).sort((a, b) => (a.next === b.next ? byText(a.id, b.id) : a.next - b.next));
  const moment = (usec: number): TableCell[] => [
    cell(formatTimestamp(usec, 'pretty', inspector.clock) ?? 'n/a'),
    cell(formatTimestampRelative(inspector.nowUsec, usec, false) ?? 'n/a'),
  ];
  return listed(
    ['next', 'left', 'last', 'passed', 'unit', 'activates'].map(left),
    timers.map(({ id, next, last, activates }) => [...moment(next), ...moment(last), cell(id), cell(activates)]), 'timers', request);
}

export function listSockets(request: ActivationListRequest, inspector: UnitInspector): SysCtlResult {
  const sockets = factsOf('socket', request, inspector)
    .flatMap(({ id, settings, relations }) => listenedAddresses(settings).map(([kind, address]) => ({ id, kind, address, activates: relations('Triggers') })))
    .sort((a, b) => byText(a.address, b.address) || byText(a.kind, b.kind));
  const { showTypes } = request;
  return listed(
    ['listen', ...(showTypes ? ['type'] : []), 'unit', 'activates'].map(left),
    sockets.map(({ id, kind, address, activates }) => [
      cell(address), ...(showTypes ? [cell(kind)] : []), cell(id), activates.length === 0 ? EMPTY : cell(activates.map(fullUnitName).join(' ')),
    ]), 'sockets', request);
}

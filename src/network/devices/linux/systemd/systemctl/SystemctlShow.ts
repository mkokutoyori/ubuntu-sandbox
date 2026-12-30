import type { SysCtlResult } from '../../LinuxProcessCommands';
import { managerPropertyValue } from '../properties/ManagerProperties';
import { printProperties, type PropertyRequest } from '../properties/PropertyPrinter';
import { MANAGER_PROPERTIES, UNIT_TYPE_PROPERTIES } from '../properties/PropertyTables';
import type { UnitInspector } from '../properties/UnitInspector';
import { unitPropertyValue } from '../properties/UnitProperties';
import { systemctlWords } from '../SystemctlArguments';
import { systemdClock, type TimestampStyle } from '../SystemdTime';

export interface ShowRequest {
  readonly units: readonly string[];
  readonly filter: readonly string[] | null;
  readonly showEmpty: boolean;
  readonly valueOnly: boolean;
  readonly timestampStyle: TimestampStyle;
}

const TIMESTAMP_STYLES: Readonly<Record<string, TimestampStyle>> = {
  pretty: 'pretty', us: 'us', 'μs': 'us', utc: 'utc', 'us+utc': 'us-utc', 'μs+utc': 'us-utc', unix: 'unix',
};
const JOB_ID = /^\d+$/;

export function parseShowArguments(args: readonly string[]): ShowRequest | { readonly refusal: string } {
  const units: string[] = [];
  let filter: string[] | null = null;
  let showEmpty = false;
  let valueOnly = false;
  let timestampStyle: TimestampStyle = 'pretty';
  const select = (list: string): void => {
    if (list === '') filter = [];
    filter = [...(filter ?? []), ...list.split(',').filter((name) => name !== '')];
    showEmpty = true;
  };
  const { operands, options } = systemctlWords(args);
  units.push(...operands.map(({ value }) => value));
  for (const { letter, long, argument = '' } of options) {
    if (letter === 'P') valueOnly = true;
    if (letter === 'p' || letter === 'P') select(argument);
    if (long === 'value') valueOnly = true;
    if (letter === 'a') showEmpty = true;
    if (long !== 'timestamp') continue;
    if (TIMESTAMP_STYLES[argument] === undefined) return { refusal: `Invalid value: ${argument}.` };
    timestampStyle = TIMESTAMP_STYLES[argument];
  }
  return { units, filter, showEmpty, valueOnly, timestampStyle };
}

export function runSystemctlShow(args: readonly string[], inspector: UnitInspector, resolve: (operand: string) => string, zone: string): SysCtlResult {
  const request = parseShowArguments(args);
  if ('refusal' in request) return { output: request.refusal, exitCode: 1 };
  const printing: PropertyRequest = { ...request, clock: systemdClock(zone) };
  if (request.units.length === 0) {
    const facts = inspector.managerFacts();
    return { output: printProperties(MANAGER_PROPERTIES, (declaration) => managerPropertyValue(declaration, facts), printing).join('\n'), exitCode: 0 };
  }
  const blocks: string[] = [];
  const job = request.units.find((unit) => JOB_ID.test(unit));
  if (job !== undefined) return { output: `Failed to get properties: Unknown object '/org/freedesktop/systemd1/job/${job}'.`, exitCode: 1 };
  for (const operand of request.units) {
    const facts = inspector.facts(resolve(operand), request.timestampStyle);
    blocks.push(printProperties(UNIT_TYPE_PROPERTIES[facts.type], (declaration) => unitPropertyValue(declaration, facts), printing).map((line) => `${line}\n`).join(''));
  }
  return { output: blocks.join('\n').replace(/\n$/, ''), exitCode: 0 };
}

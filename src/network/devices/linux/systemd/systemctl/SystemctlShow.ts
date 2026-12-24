import type { SysCtlResult } from '../../LinuxProcessCommands';
import { managerPropertyValue } from '../properties/ManagerProperties';
import { printProperties, type PropertyRequest } from '../properties/PropertyPrinter';
import { MANAGER_PROPERTIES, UNIT_TYPE_PROPERTIES } from '../properties/PropertyTables';
import type { UnitInspector } from '../properties/UnitInspector';
import { unitPropertyValue } from '../properties/UnitProperties';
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
  for (let at = 0; at < args.length; at++) {
    const arg = args[at];
    const long = /^--([a-z-]+)(?:=(.*))?$/.exec(arg);
    if (arg === '--') {
      units.push(...args.slice(at + 1));
      break;
    }
    if (long !== null) {
      const value = (): string => long[2] ?? args[++at] ?? '';
      if (long[1] === 'property') select(value());
      else if (long[1] === 'value') valueOnly = true;
      else if (long[1] === 'all') showEmpty = true;
      else if (long[1] === 'timestamp') {
        const wanted = value();
        if (TIMESTAMP_STYLES[wanted] === undefined) return { refusal: `Invalid value: ${wanted}.` };
        timestampStyle = TIMESTAMP_STYLES[wanted];
      }
    } else if (/^-[pP]/.test(arg)) {
      valueOnly ||= arg[1] === 'P';
      select(arg.length > 2 ? arg.slice(2) : args[++at] ?? '');
    } else if (arg.startsWith('-')) showEmpty ||= arg.includes('a');
    else units.push(arg);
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

import { XfrmCommandError } from './XfrmArguments';
import type { XfrmEvent } from './XfrmDatabase';
import type { IpXfrmContext, IpXfrmOptions } from './IpXfrmCommand';
import { joinXfrmLines, xfrmPolicyText, xfrmSelectorText, xfrmStateText, type XfrmPrintOptions } from './XfrmFormat';
import { flowSelectorOf } from './XfrmTypes';

type MonitoredGroup = 'acquire' | 'expire' | 'SA' | 'policy' | 'aevent' | 'report';

const GROUPS: readonly MonitoredGroup[] = Object.freeze(['acquire', 'expire', 'SA', 'aevent', 'policy', 'report']);
const MONITOR_USAGE = 'Usage: ip xfrm monitor [ nokeys ] [ all-nsid ] [ all | OBJECTS | help ]\n'
  + 'OBJECTS := { acquire | expire | SA | aevent | policy | report }';

export interface XfrmMonitorRequest {
  readonly groups: ReadonlySet<MonitoredGroup>;
  readonly nokeys: boolean;
}

export function parseXfrmMonitor(words: readonly string[]): XfrmMonitorRequest {
  const groups = new Set<MonitoredGroup>();
  let nokeys = false;
  for (const word of words) {
    if (word === 'nokeys') { nokeys = true; continue; }
    if (word === 'all' || (word !== '' && 'all-nsid'.startsWith(word))) continue;
    const group = GROUPS.find(candidate => word !== '' && candidate.startsWith(word));
    if (group !== undefined) { groups.add(group); continue; }
    if (word !== '' && 'help'.startsWith(word)) throw new XfrmCommandError(MONITOR_USAGE);
    throw new XfrmCommandError(`Argument "${word}" is unknown, try "ip xfrm monitor help".`);
  }
  return { groups: groups.size === 0 ? new Set(GROUPS) : groups, nokeys };
}

function groupOf(event: XfrmEvent): MonitoredGroup {
  if (event.kind === 'acquire') return 'acquire';
  if (event.kind === 'state-expired' || event.kind === 'policy-expired') return 'expire';
  return event.kind.startsWith('state') ? 'SA' : 'policy';
}

const VERBS: Readonly<Record<string, string>> = Object.freeze({ added: '', updated: 'Updated ', deleted: 'Deleted ', expired: 'Expired ' });

export function xfrmEventText(
  event: XfrmEvent, request: XfrmMonitorRequest, context: IpXfrmContext, options: IpXfrmOptions,
): string | null {
  if (!request.groups.has(groupOf(event))) return null;
  const printing: XfrmPrintOptions = {
    ...options, nokeys: request.nokeys,
    protocolName: number => context.names.protocolName(number) ?? String(number),
    clockText: epochMs => context.clockText(epochMs),
  };
  switch (event.kind) {
    case 'state-flushed': return joinXfrmLines(['Flushed state proto 0'], options);
    case 'policy-flushed': return joinXfrmLines(['Flushed policy '], options);
    case 'acquire': {
      const spi = event.template.spi === 0 ? '' : `spi 0x${event.template.spi.toString(16).padStart(8, '0')} `;
      const [head, ...rest] = xfrmPolicyText(event.policy, { addedAtMs: context.database.addedAtMs(event.policy), usedAtMs: null },
        { ...printing, oneline: false }).split('\n');
      return joinXfrmLines([
        `acquire proto esp ${spi}`, `  sel ${xfrmSelectorText(flowSelectorOf(event.packet, event.device), 'inet', printing)}`,
        `  policy ${head}`, ...rest.map(line => `    ${line}`), '',
      ], options);
    }
    default: {
      const verb = VERBS[event.kind.split('-')[1]] ?? '';
      const text = 'state' in event
        ? xfrmStateText(event.state, { addedAtMs: context.database.addedAtMs(event.state), usedAtMs: event.state.carrier.counters().usedAtMs }, printing)
        : xfrmPolicyText(event.policy, { addedAtMs: context.database.addedAtMs(event.policy), usedAtMs: null }, printing);
      const expiry = event.kind.endsWith('expired') ? options.oneline ? '\thard 1\\' : '\n\thard 1' : '';
      return `${verb}${text}${expiry}`;
    }
  }
}

import type { FlowDirection } from '../../../../session/TcpStateMachine';
import type { AsaPatterns } from './AsaPatterns';
import type { AsaInspectClass } from './InspectCriteria';
import type { InspectTally } from './InspectPolicy';

export interface InspectedEnd { readonly address: string; readonly socket: string }

export interface InspectedEnds { readonly client: InspectedEnd; readonly server: InspectedEnd; readonly outer: string; readonly inner: string }

export interface InspectorContext {
  readonly ends: InspectedEnds;
  readonly tally: InspectTally;
  readonly patterns: AsaPatterns;
  readonly classes: ReadonlyMap<string, AsaInspectClass>;
  log(id: string, text: string): void;
  now(): number;
}

export const between = ({ client, server }: InspectedEnds, direction: FlowDirection): string => (
  direction === 'c2s' ? `from ${client.socket} to ${server.socket}` : `from ${server.socket} to ${client.socket}`);

import type { CommandSpec } from '../../CommandTable';
import { asaSpec, choice, number } from './asaCommandSpec';
import { INTERFACE_MODES } from './asaInterfaceFamily';
import { ASA_ENABLED_MODES } from './asaModes';

export interface AsaBfdHost {
  interval(txMs: string | undefined, rxMs: string | undefined, multiplier: string | undefined): string;
  neighbors(detailed: boolean): string;
  summary(bySession: boolean): string;
}

const RATE = [50, 999] as const;

export function asaBfdFamily(host: () => AsaBfdHost): CommandSpec[] {
  return [
    asaSpec('bfd-interval', ['bfd', 'interval', number('tx', 'Rate of the control packets sent, in milliseconds', RATE), 'min_rx', number('rx', 'Rate of the control packets expected, in milliseconds', RATE), 'multiplier', number('multiplier', 'Packets missed before the peer is declared down', [3, 50])],
      'Configure the baseline BFD parameters', INTERFACE_MODES, ({ tx, rx, multiplier }) => host().interval(tx, rx, multiplier), () => host().interval(undefined, undefined, undefined)),
    asaSpec('show-bfd-neighbors', ['show', 'bfd', 'neighbors', { ...choice([['details', 'All the parameters of each neighbor']], 'details'), optional: true }], 'Display the BFD adjacencies', ASA_ENABLED_MODES, ({ details }) => host().neighbors(details !== undefined)),
    asaSpec('show-bfd-summary', ['show', 'bfd', 'summary', { ...choice([['session', 'Summary by protocol']], 'session'), optional: true }], 'Display the BFD summary', ASA_ENABLED_MODES, ({ session }) => host().summary(session !== undefined)),
  ];
}

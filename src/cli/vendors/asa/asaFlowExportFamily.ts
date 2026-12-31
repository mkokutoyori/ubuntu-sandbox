import type { CommandSpec } from '../../CommandTable';
import { asaSpec, number, word } from './asaCommandSpec';
import { ASA_ENABLED_MODES } from './asaModes';

export interface AsaFlowExportHost {
  destination(nameif: string, host: string, port: string, present: boolean): string;
  templateRate(minutes: string | undefined): string;
  refreshInterval(minutes: string | undefined): string;
  creationDelay(seconds: string | undefined): string;
  showCounters(): string;
  clearCounters(): string;
}

export function asaFlowExportFamily(host: () => AsaFlowExportHost): CommandSpec[] {
  const destination = asaSpec('flow-export-destination', ['flow-export', 'destination', word('nameif', 'Name of the interface'), word('host', 'Address or name of the collector'), number('port', 'UDP port of the collector', [1, 65535])],
    'Configure a NetFlow collector', ['config'], (args) => host().destination(args.nameif ?? '', args.host ?? '', args.port ?? '', true), (args) => host().destination(args.nameif ?? '', args.host ?? '', args.port ?? '', false));
  return [
    { ...destination, undoOmitsArguments: false } as CommandSpec,
    asaSpec('flow-export-template', ['flow-export', 'template', 'timeout-rate', number('minutes', 'Interval between two sendings of the templates', [1, 3600])], 'Configure the export of the templates', ['config'],
      ({ minutes }) => host().templateRate(minutes), () => host().templateRate(undefined)),
    asaSpec('flow-export-active', ['flow-export', 'active', 'refresh-interval', number('minutes', 'Interval between flow-update events', [1, 60])], 'Configure the flow-update events', ['config'],
      ({ minutes }) => host().refreshInterval(minutes), () => host().refreshInterval(undefined)),
    asaSpec('flow-export-delay', ['flow-export', 'delay', 'flow-create', number('seconds', 'Delay of the flow-create events', [1, 180])], 'Delay the flow-create events', ['config'],
      ({ seconds }) => host().creationDelay(seconds), () => host().creationDelay(undefined)),
    asaSpec('show-flow-export', ['show', 'flow-export', 'counters'], 'Display the NetFlow counters', ASA_ENABLED_MODES, () => host().showCounters()),
    asaSpec('clear-flow-export', ['clear', 'flow-export', 'counters'], 'Clear the NetFlow counters', ASA_ENABLED_MODES, () => host().clearCounters()),
  ];
}

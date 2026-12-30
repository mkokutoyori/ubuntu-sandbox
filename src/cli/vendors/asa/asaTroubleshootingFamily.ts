import type { ArgumentSpec, EnumValue } from '../../ArgumentTypes';
import type { CommandSpec, CommandStep } from '../../CommandTable';
import { ASA_ENABLED_MODES } from './asaModes';

export interface AsaTroubleshootingHost {
  packetTracer(text: string | undefined): string;
  showAspDrop(text: string | undefined): string;
  clearAspDrop(text: string | undefined): string;
  capture(text: string | undefined): string;
  removeCapture(text: string | undefined): string;
  showCapture(text: string | undefined): string;
  clearCapture(text: string | undefined): string;
}

type Args = Readonly<Record<string, string | undefined>>;

const rest = (name: string, description: string, alternatives: readonly EnumValue[] = []): ArgumentSpec => (
  { name, type: 'REST', description, ...(alternatives.length > 0 ? { alternatives, leadingOnly: true } : {}), optional: true });

const TRACED: readonly EnumValue[] = [{ keyword: 'input', description: 'Specify the ingress interface of the traced packet' }];

const DROPS: readonly EnumValue[] = [
  { keyword: 'flow', description: 'Dropped flows (connections)' },
  { keyword: 'frame', description: 'Dropped packets' },
];

export function asaTroubleshootingFamily(host: () => AsaTroubleshootingHost): CommandSpec[] {
  const spec = (
    id: string, path: readonly CommandStep[], description: string, minPrivilege: number,
    run: (args: Args) => string, undo?: (args: Args) => string,
  ): CommandSpec => ({
    id, path, description, modes: ASA_ENABLED_MODES, minPrivilege, run: (_session: unknown, args: Args) => run(args),
    ...(undo === undefined ? {} : { undo: (_session: unknown, args: Args) => undo(args) }),
  } as unknown as CommandSpec);
  return [
    spec('packet-tracer', ['packet-tracer', rest('packet', 'Packet to trace', TRACED)], 'Trace packets in the data path', 15, ({ packet }) => host().packetTracer(packet)),
    spec('show-asp-drop', ['show', 'asp', 'drop', rest('drops', 'Drops to display', DROPS)], 'Display the packets and connections dropped by the accelerated security path', 15, ({ drops }) => host().showAspDrop(drops)),
    spec('clear-asp-drop', ['clear', 'asp', 'drop', rest('drops', 'Drops to clear', DROPS)], 'Clear the accelerated security path drop statistics', 15, ({ drops }) => host().clearAspDrop(drops)),
    spec('capture', ['capture', rest('capture', 'Name of the packet capture')], 'Capture inbound and outbound packets on one or more interfaces', 15,
      ({ capture }) => host().capture(capture), ({ capture }) => host().removeCapture(capture)),
    spec('show-capture', ['show', 'capture', rest('capture', 'Name of the packet capture')], 'Display the capture configuration or the captured packets', 15, ({ capture }) => host().showCapture(capture)),
    spec('clear-capture', ['clear', 'capture', rest('capture', 'Name of the packet capture', [{ keyword: '/all', description: 'Clear the buffers of all captures' }])], 'Clear the capture buffer', 15, ({ capture }) => host().clearCapture(capture)),
  ];
}

import type { CommandSpec } from '../../CommandTable';
import { asaSpec, number, rest, word } from './asaCommandSpec';
import { ASA_ENABLED_MODES } from './asaModes';

export interface AsaGuardHost {
  reversePath(nameif: string, present: boolean): string;
  showReversePath(): string;
  clearReversePath(): string;
  fragment(key: 'size' | 'chain' | 'timeout', text: string, present: boolean): string;
  reassembly(how: 'virtual' | 'full', nameif: string | undefined, present: boolean): string;
  showFragments(nameif: string | undefined): string;
  clearFragments(what: 'queue' | 'statistics', nameif: string | undefined): string;
  maximumSegment(bytes: string | undefined, present: boolean): string;
  minimumSegment(bytes: string | undefined, present: boolean): string;
  holdClosed(on: boolean): string;
  proxyArp(nameif: string, on: boolean): string;
  resets(direction: 'resetinbound' | 'resetoutbound', nameif: string | undefined, on: boolean): string;
  resetsOutside(on: boolean): string;
}

const FRAGMENT_LIMITS = [
  ['size', 'Maximum number of fragments waiting for reassembly'], ['chain', 'Maximum number of fragments in a packet'], ['timeout', 'Seconds to wait for an entire packet'],
] as const;
const REASSEMBLIES = [['virtual', 'Forward the fragments once they are all there'], ['full', 'Forward a single packet']] as const;
const RESETS = [['resetinbound', 'Send a reset to denied inbound TCP packets'], ['resetoutbound', 'Send a reset to denied outbound TCP packets']] as const;
const MSS_RANGE = [0, 65535] as const;

export function asaGuardFamily(host: () => AsaGuardHost): CommandSpec[] {
  const kept = (spec: CommandSpec): CommandSpec => ({ ...spec, undoOmitsArguments: false }) as CommandSpec;
  const nameif = (optional = false) => word('nameif', 'Name of the interface', optional);
  return [
    kept(asaSpec('ip-verify', ['ip', 'verify', 'reverse-path', 'interface', nameif()], 'Enable unicast reverse path forwarding', ['config'],
      (args) => host().reversePath(args.nameif ?? '', true), (args) => host().reversePath(args.nameif ?? '', false))),
    asaSpec('show-ip-verify', ['show', 'ip', 'verify', 'statistics'], 'Display the unicast RPF statistics', ASA_ENABLED_MODES, () => host().showReversePath()),
    asaSpec('clear-ip-verify', ['clear', 'ip', 'verify', 'statistics'], 'Clear the unicast RPF statistics', ASA_ENABLED_MODES, () => host().clearReversePath()),
    ...FRAGMENT_LIMITS.map(([key, description]) => kept(asaSpec(`fragment-${key}`, ['fragment', key, rest('text', 'Limit, then the name of an interface')], description, ['config'],
      ({ text }) => host().fragment(key, text ?? '', true), ({ text }) => host().fragment(key, text ?? '', false)))),
    ...REASSEMBLIES.map(([how, description]) => kept(asaSpec(`fragment-${how}`, ['fragment', 'reassembly', how, nameif(true)], description, ['config'],
      (args) => host().reassembly(how, args.nameif, true), (args) => host().reassembly(how, args.nameif, false)))),
    asaSpec('show-fragment', ['show', 'fragment', nameif(true)], 'Display the IP fragment database', ASA_ENABLED_MODES, (args) => host().showFragments(args.nameif)),
    ...(['queue', 'statistics'] as const).map((what) => asaSpec(`clear-fragment-${what}`, ['clear', 'fragment', what, nameif(true)], `Clear the IP fragment reassembly ${what}`, ASA_ENABLED_MODES, (args) => host().clearFragments(what, args.nameif))),
    asaSpec('sysopt-tcpmss', ['sysopt', 'connection', 'tcpmss', number('bytes', 'Maximum TCP segment size, 0 for no limit', MSS_RANGE)], 'Bound the TCP segment size', ['config'],
      ({ bytes }) => host().maximumSegment(bytes, true), () => host().maximumSegment(undefined, false)),
    asaSpec('sysopt-tcpmss-minimum', ['sysopt', 'connection', 'tcpmss', 'minimum', number('bytes', 'Least TCP segment size, 0 for no limit', MSS_RANGE)], 'Least TCP segment size', ['config'],
      ({ bytes }) => host().minimumSegment(bytes, true), () => host().minimumSegment(undefined, false)),
    asaSpec('sysopt-timewait', ['sysopt', 'connection', 'timewait'], 'Keep a closed TCP connection for 15 seconds', ['config'], () => host().holdClosed(true), () => host().holdClosed(false)),
    kept(asaSpec('sysopt-noproxyarp', ['sysopt', 'noproxyarp', nameif()], 'Disable proxy ARP on an interface', ['config'],
      (args) => host().proxyArp(args.nameif ?? '', false), (args) => host().proxyArp(args.nameif ?? '', true))),
    ...RESETS.flatMap(([direction, description]) => [
      asaSpec(`service-${direction}`, ['service', direction], description, ['config'], () => host().resets(direction, undefined, true), () => host().resets(direction, undefined, false)),
      kept(asaSpec(`service-${direction}-interface`, ['service', direction, 'interface', nameif()], description, ['config'],
        (args) => host().resets(direction, args.nameif, true), (args) => host().resets(direction, args.nameif, false))),
    ]),
    asaSpec('service-resetoutside', ['service', 'resetoutside'], 'Send a reset to denied TCP packets for the least secure interface', ['config'], () => host().resetsOutside(true), () => host().resetsOutside(false)),
  ];
}

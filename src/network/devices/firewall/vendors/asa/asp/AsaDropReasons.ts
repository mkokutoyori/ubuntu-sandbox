import type { PacketContext, VerdictReason } from '../../../pipeline/PacketContext';
import type { InspectionFault } from '../../../session/FlowTreatment';

export interface AsaDropReason { readonly code: string; readonly text: string }

const reason = (code: string, text: string): AsaDropReason => Object.freeze({ code, text });

export const ASA_NO_ADJACENCY = reason('no-v4-adjacency', 'No valid V4 adjacency. Check ARP table (show arp) has entry for nexthop.');
export const ASA_DENIED = reason('acl-drop', 'Flow is denied by configured rule');
const NO_ROUTE = reason('no-route', 'No route to host');
const NAT_FAILED = reason('nat-xlate-failed', 'NAT failed');
export const ASA_L2_RULE = reason('l2_acl', 'FP L2 rule drop');
export const ASA_L2_LOOKUP_FAILED = reason('dst-l2_lookup-fail', 'Dst MAC L2 Lookup Failed');
export const ASA_SAME_LAN_PORT = reason('l2_same-lan-port', 'L2 Src/Dst same LAN port');
export const ASA_SHUNNED = reason('shunned', 'Packet shunned');
export const ASA_SPOOFED = reason('rpf-violated', 'Reverse-path verify failed');
const INSPECTION = reason('inspect-fail', 'Inspection failure');

const BY_VERDICT: Partial<Readonly<Record<VerdictReason, AsaDropReason>>> = Object.freeze({
  'policy-deny': ASA_DENIED, 'implicit-deny': ASA_DENIED, 'management-only-interface': ASA_DENIED, 'security-level': ASA_DENIED,
  'no-route': NO_ROUTE, 'blackhole-route': NO_ROUTE,
  'no-session-non-syn': reason('tcp-not-syn', 'First TCP packet not SYN'),
  'invalid-tcp-flags': reason('bad-tcp-flags', 'Bad TCP flags'),
  'tcp-state-violation': reason('tcp-3whs-failed', 'TCP failed 3 way handshake'),
  'session-table-full': reason('unable-to-create-flow', 'Flow denied due to resource limitation'),
  'rate-exceeded': reason('rate-exceeded', 'QoS rate exceeded'),
  'connection-limit': reason('conn-limit', 'Connection limit reached'),
  'nat-port-exhausted': NAT_FAILED, 'nat-no-rule': NAT_FAILED,
  'nat-reverse-path': reason('nat-rpf-failed', 'NAT reverse path failed'),
  'interface-down': reason('interface-down', 'Interface is down'),
  'ttl-expired': reason('ttl-exceeded', 'ttl exceeded'),
  'reverse-path-failed': ASA_SPOOFED,
  'mac-unknown': ASA_L2_LOOKUP_FAILED,
  'frame-type-denied': ASA_L2_RULE,
  'bridge-same-port': ASA_SAME_LAN_PORT,
  'ha-subordinate': reason('fo-standby', 'Dropped by standby unit'),
});

const BY_FAULT: Readonly<Record<InspectionFault, AsaDropReason>> = Object.freeze({
  'dns-malformed': reason('inspect-dns-invalid-pak', 'DNS Inspect invalid packet'),
  'dns-too-long': reason('inspect-dns-pak-too-long', 'DNS Inspect packet too long'),
  'dns-unmatched': reason('inspect-dns-id-not-matched', 'DNS Inspect id not matched'),
  'icmp-unmatched': reason('inspect-icmp-seq-num-not-matched', 'ICMP Inspect seq num not matched'),
});

export const ASA_DROP_REASONS: readonly AsaDropReason[] = Object.freeze(
  [...new Map([...Object.values(BY_VERDICT), INSPECTION, ASA_SHUNNED, ...Object.values(BY_FAULT)].map((each) => [each.code, each])).values()]
    .sort((left, right) => left.code.localeCompare(right.code)));

export function asaDropReason({ verdict, inspectionFault }: Pick<PacketContext, 'verdict' | 'inspectionFault'>): AsaDropReason | undefined {
  if (verdict?.reason === 'inspection-failed') return inspectionFault === undefined ? INSPECTION : BY_FAULT[inspectionFault];
  return verdict === undefined ? undefined : BY_VERDICT[verdict.reason];
}

import type { LabelStackEntry } from '@/network/mpls/LabelStack';
import { signalLongjmp } from './TcpdumpTruncated';

const RESERVED_LABEL_NAMES: readonly string[] = [
  'IPv4 explicit NULL', 'router alert', 'IPv6 explicit NULL', 'implicit NULL', 'rsvd',
  'rsvd', 'rsvd', 'rsvd', 'rsvd', 'rsvd', 'rsvd', 'rsvd', 'rsvd', 'rsvd', 'rsvd', 'rsvd',
];

export function mplsLabelsText(stack: readonly LabelStackEntry[], verbose: number): string {
  let text = 'MPLS';
  stack.forEach((entry, depth) => {
    const label = entry.label.value;
    const last = depth === stack.length - 1;
    text += depth > 0 && verbose ? '\n\t' : ' ';
    text += `(label ${label}`;
    if (verbose && label < RESERVED_LABEL_NAMES.length) text += ` (${RESERVED_LABEL_NAMES[label]})`;
    text += `, tc ${entry.trafficClass}`;
    if (last) text += ', [S]';
    text += `, ttl ${entry.ttl})`;
  });
  return text;
}

export function mplsPayloadSeparator(verbose: number): string {
  return verbose ? '\n\t' : ' ';
}

export interface MplsPayloadPrinters {
  readonly ip: (bytes: readonly number[], length: number) => string;
  readonly ip6: (bytes: readonly number[], length: number) => string;
  readonly isoclns: (bytes: readonly number[], length: number) => string;
  readonly unknown: (bytes: readonly number[]) => string;
}

const LABEL_ENTRY_BYTES = 4;
const MPLS_TRUNCATED = ' [|mpls]';
const MPLS_INVALID = ' (invalid)';
const LABEL_IPV4_EXPLICIT_NULL = 0;
const LABEL_IPV6_EXPLICIT_NULL = 2;
const LABEL_IPV4_IMPLICIT_NULL = 3;

type PayloadKind = 'unknown' | 'ipv4' | 'ipv6' | 'osi';

function payloadKindOf(first: number): PayloadKind {
  if (first >= 0x45 && first <= 0x4f) return 'ipv4';
  if (first >= 0x60 && first <= 0x6f) return 'ipv6';
  if (first >= 0x81 && first <= 0x83) return 'osi';
  return 'unknown';
}

export function mplsPrint(bytes: readonly number[], length: number, verbose: number, payload: MplsPayloadPrinters): string {
  let text = 'MPLS';
  let at = 0;
  let remaining = length;
  let depth = 0;
  let entry = 0;
  do {
    if (remaining < LABEL_ENTRY_BYTES) {
      if (remaining > bytes.length - at) signalLongjmp();
      return `${text}${MPLS_INVALID}`;
    }
    if (bytes.length - at < LABEL_ENTRY_BYTES) {
      signalLongjmp();
      return text + MPLS_TRUNCATED;
    }
    entry = ((bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3]) >>> 0;
    const label = entry >>> 12;
    text += `${depth > 0 && verbose > 0 ? '\n\t' : ' '}(label ${label}`;
    depth++;
    if (verbose > 0 && label < RESERVED_LABEL_NAMES.length) text += ` (${RESERVED_LABEL_NAMES[label]})`;
    text += `, tc ${(entry >>> 9) & 7}`;
    if ((entry & 0x100) !== 0) text += ', [S]';
    text += `, ttl ${entry & 0xff})`;
    at += LABEL_ENTRY_BYTES;
    remaining -= LABEL_ENTRY_BYTES;
  } while ((entry & 0x100) === 0);
  const label = entry >>> 12;
  let kind: PayloadKind;
  if (label === LABEL_IPV4_EXPLICIT_NULL || label === LABEL_IPV4_IMPLICIT_NULL) {
    kind = 'ipv4';
  } else if (label === LABEL_IPV6_EXPLICIT_NULL) {
    kind = 'ipv6';
  } else {
    if (remaining < 1) return text;
    if (at >= bytes.length) {
      signalLongjmp();
      return text + MPLS_TRUNCATED;
    }
    kind = payloadKindOf(bytes[at]);
  }
  const body = bytes.slice(at);
  if (kind === 'unknown') return text + payload.unknown(body.slice(0, remaining));
  const separator = verbose > 0 ? '\n\t' : ' ';
  if (kind === 'ipv4') return text + separator + payload.ip(body, remaining);
  if (kind === 'ipv6') return text + separator + payload.ip6(body, remaining);
  return text + separator + payload.isoclns(body, remaining);
}

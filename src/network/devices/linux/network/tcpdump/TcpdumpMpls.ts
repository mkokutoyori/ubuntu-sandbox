import type { LabelStackEntry } from '@/network/mpls/LabelStack';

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

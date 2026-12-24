import { signalLongjmp } from './TcpdumpTruncated';

export const BCM_LI_PORT = 49152;

const SHIM_BYTES = 4;
const TYPE_UNDECIDED = 4;
const TYPE_IPV4 = 5;
const TYPE_IPV6 = 6;
const TYPE_ETHERNET = 7;
const DIRECTIONS: Readonly<Record<number, string>> = { 1: 'unused', 2: 'egress', 3: 'ingress' };
const PACKET_TYPES: Readonly<Record<number, string>> = { 4: 'undecided', 5: 'ipv4', 6: 'ipv6', 7: 'ethernet' };
const SUBTYPES: Readonly<Record<number, string>> = { 1: 'single VLAN tag', 2: 'double VLAN tag', 3: 'untagged' };
const INVALID = ' (invalid)';

export type BcmLiPayload = 'ethernet' | 'ipv4' | 'ipv6';

export function bcmLiText(
  bytes: readonly number[], length: number, verbose: number, print: (kind: BcmLiPayload, payload: readonly number[], payloadLength: number) => string,
): string {
  if (length < SHIM_BYTES) return ` (length ${length} < ${SHIM_BYTES})${INVALID}`;
  if (bytes.length < SHIM_BYTES) {
    signalLongjmp();
    return ' [|bcm_li]';
  }
  const shim = ((bytes[0] << 24) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3]) >>> 0;
  const direction = (shim >>> 29) & 0x7;
  const type = (shim >>> 25) & 0xf;
  const subtype = (shim >>> 22) & 0x7;
  const identifier = shim & 0x3fffff;
  const payload = bytes.slice(SHIM_BYTES);
  const payloadLength = length - SHIM_BYTES;
  const separator = verbose ? '\n    ' : '';
  const head = `${separator}BCM-LI-SHIM: direction ${DIRECTIONS[direction] ?? 'unknown'}, pkt-type ${PACKET_TYPES[type] ?? 'unknown'}, pkt-subtype ${SUBTYPES[subtype] ?? 'unknown'}, li-id ${identifier}${separator}`;
  if (!verbose) {
    if (payload.length >= payloadLength) return head;
    signalLongjmp();
    return `${head} [|bcm_li]`;
  }
  switch (type) {
    case TYPE_ETHERNET: return `${head}${print('ethernet', payload, payloadLength)}`;
    case TYPE_IPV4: return `${head}${print('ipv4', payload, payloadLength)}`;
    case TYPE_IPV6: return `${head}${print('ipv6', payload, payloadLength)}`;
    case TYPE_UNDECIDED: {
      if (payload.length === 0) {
        signalLongjmp();
        return `${head} [|bcm_li]`;
      }
      const version = payload[0] >> 4;
      if (version === 4) return `${head}${print('ipv4', payload, payloadLength)}`;
      return `${head}${version === 6 ? print('ipv6', payload, payloadLength) : 'unknown payload'}`;
    }
    default: return `${head}${INVALID}`;
  }
}

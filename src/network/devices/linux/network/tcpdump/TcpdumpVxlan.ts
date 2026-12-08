import { bitTokens } from './TcpdumpTokens';
import { LongjmpTruncated, Truncated } from './TcpdumpTruncated';

const VXLAN_PORT = 4789;
const HEADER_BYTES = 8;
const FLAGS: ReadonlyArray<readonly [number, string]> = [[0x08, 'I']];
const TRUNCATED = ' [|vxlan]';
const INVALID = ' (invalid)';

export function isVxlanPort(port: number): boolean {
  return port === VXLAN_PORT;
}

export function vxlanText(bytes: readonly number[], length: number, printInner: (inner: readonly number[], innerLength: number) => string): string {
  if (length < HEADER_BYTES) return `VXLAN${INVALID}`;
  const at = (index: number): number => {
    if (index >= bytes.length) throw new LongjmpTruncated();
    return bytes[index];
  };
  let text = 'VXLAN';
  try {
    const flags = at(0);
    text += `, flags [${bitTokens(FLAGS, flags, 'invalid')}] (0x${flags.toString(16).padStart(2, '0')}), `;
    const vni = (at(4) << 16) | (at(5) << 8) | at(6);
    text += `vni ${vni}\n`;
    at(7);
  } catch (error) {
    if (error instanceof Truncated) return `${text}${TRUNCATED}`;
    throw error;
  }
  return `${text}${printInner(bytes.slice(HEADER_BYTES), length - HEADER_BYTES)}`;
}

const GPE_PORT = 4790;
const GPE_TRUNCATED = ' [|vxlan_gpe]';

class GpeTruncated extends LongjmpTruncated {}
const GPE_FLAGS: ReadonlyArray<readonly [number, string]> = [[0x08, 'I'], [0x04, 'P'], [0x02, 'B'], [0x01, 'O']];
const GPE_NEXT_IPV4 = 1;
const GPE_NEXT_IPV6 = 2;
const GPE_NEXT_ETHERNET = 3;
const GPE_NEXT_NSH = 4;

export type VxlanGpeInnerPrinter = (nextProtocol: number, inner: readonly number[], innerLength: number) => string;

export function isVxlanGpePort(port: number): boolean {
  return port === GPE_PORT;
}

export function vxlanGpeText(bytes: readonly number[], length: number, verbose: number, printInner: VxlanGpeInnerPrinter): string {
  let out = 'VXLAN-GPE, ';
  if (length < HEADER_BYTES) return `${out} (len ${length} < ${HEADER_BYTES})${INVALID}`;
  const byteAt = (at: number): number => {
    if (at >= bytes.length) throw new GpeTruncated();
    return bytes[at];
  };
  try {
    out += `flags [${bitTokens(GPE_FLAGS, byteAt(0), 'none', '')}], `;
    const next = byteAt(3);
    const vni = (byteAt(4) << 16) | (byteAt(5) << 8) | byteAt(6);
    byteAt(7);
    out += `vni ${vni}${verbose ? '\n    ' : ': '}`;
    if (![GPE_NEXT_IPV4, GPE_NEXT_IPV6, GPE_NEXT_ETHERNET, GPE_NEXT_NSH].includes(next)) return `${out}ERROR: unknown-next-protocol${INVALID}`;
    return `${out}${printInner(next, bytes.slice(HEADER_BYTES), length - HEADER_BYTES)}`;
  } catch (error) {
    if (error instanceof GpeTruncated) return `${out}${GPE_TRUNCATED}`;
    throw error;
  }
}

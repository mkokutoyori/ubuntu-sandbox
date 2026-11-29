import { bitTokens } from './TcpdumpTokens';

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
  if (bytes.length < HEADER_BYTES) return `VXLAN${TRUNCATED}`;
  const flags = bytes[0];
  const vni = (bytes[4] << 16) | (bytes[5] << 8) | bytes[6];
  const named = bitTokens(FLAGS, flags, 'invalid');
  return `VXLAN, flags [${named}] (0x${flags.toString(16).padStart(2, '0')}), vni ${vni}\n${printInner(bytes.slice(HEADER_BYTES), length - HEADER_BYTES)}`;
}

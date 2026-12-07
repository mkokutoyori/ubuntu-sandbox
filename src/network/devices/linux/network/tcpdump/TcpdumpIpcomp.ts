export const IPCOMP_PROTOCOL = 108;

import { signalLongjmp } from './TcpdumpTruncated';

const TRUNCATED = ' [|ipcomp]';

export function ipcompText(bytes: readonly number[]): string {
  if (bytes.length < 4) {
    signalLongjmp();
    return TRUNCATED;
  }
  const cpi = (bytes[2] << 8) | bytes[3];
  return `IPComp(cpi=0x${cpi.toString(16).padStart(4, '0')})`;
}

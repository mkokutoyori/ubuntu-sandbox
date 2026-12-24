import { signalLongjmp } from './TcpdumpTruncated';

const TRUNCATED = ' [|msnlb]';

export function msnlbText(bytes: readonly number[], host: (address: string) => string): string {
  if (bytes.length < 20) signalLongjmp();
  if (bytes.length < 20) return `MS NLB heartbeat${bytes.length < 12 ? '' : `, host priority: ${(bytes[8] | (bytes[9] << 8) | (bytes[10] << 16) | (bytes[11] << 24)) >>> 0}`}${bytes.length < 16 ? '' : `, cluster IP: ${host(bytes.slice(12, 16).join('.'))}`}${TRUNCATED}`;
  const priority = (bytes[8] | (bytes[9] << 8) | (bytes[10] << 16) | (bytes[11] << 24)) >>> 0;
  return `MS NLB heartbeat, host priority: ${priority}, cluster IP: ${host(bytes.slice(12, 16).join('.'))}, host IP: ${host(bytes.slice(16, 20).join('.'))}`;
}

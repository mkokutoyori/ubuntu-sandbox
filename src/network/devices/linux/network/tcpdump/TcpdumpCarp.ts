import { internetChecksum } from '@/network/layers/transport/L4Checksum';
import { Truncated } from './TcpdumpTruncated';

const TRUNCATED = ' [|carp]';
const ADVERTISE = 1;
const CARP_VERSION = 2;
const EXPECTED_TTL = 255;

export function carpText(bytes: readonly number[], length: number, ttl: number, verbose: number): string {
  let text = '';
  const byteAt = (index: number): number => {
    if (index >= bytes.length) throw new Truncated();
    return bytes[index];
  };
  try {
    const version = (byteAt(0) & 0xf0) >> 4;
    const type = byteAt(0) & 0x0f;
    text += `CARPv${version}-${type === ADVERTISE ? 'advertise' : 'unknown'} ${length}: `;
    if (ttl !== EXPECTED_TTL) text += `[ttl=${ttl}!] `;
    if (version !== CARP_VERSION || type !== ADVERTISE) return text;
    text += `vhid=${byteAt(1)} advbase=${byteAt(5)} advskew=${byteAt(2)} authlen=${byteAt(3)} `;
    if (verbose > 0 && bytes.length >= length && internetChecksum(bytes.slice(0, length)) !== 0) {
      text += ` (bad carp cksum ${((byteAt(6) << 8) | byteAt(7)).toString(16)}!)`;
    }
    let counter = 0n;
    for (let i = 8; i < 16; i++) counter = (counter << 8n) | BigInt(byteAt(i));
    text += `counter=${counter}`;
  } catch (error) {
    if (error instanceof Truncated) return text + TRUNCATED;
    throw error;
  }
  return text;
}

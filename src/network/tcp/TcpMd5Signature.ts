import { md5 } from '@/crypto/hash/md5';
import { bytesToHex, utf8ToBytes } from '@/crypto/encoding';
import { tcpDigestedWords, type TcpSegment } from './types';

const TCP_HEADER_BYTES = 20;

export type TcpMd5Verdict = 'missing-md5-digest' | 'invalid-md5-digest' | 'unexpected-md5-digest';

function digestOf(seg: TcpSegment, source: string, destination: string, secret: string): string {
  const { words, payload } = tcpDigestedWords(seg, source, destination, (seg.dataOffset * 4) - TCP_HEADER_BYTES);
  return bytesToHex(md5(Uint8Array.from([...words.flatMap((word) => [(word >>> 8) & 0xff, word & 0xff]), ...payload, ...utf8ToBytes(secret)])));
}

export function signTcpSegment(seg: TcpSegment, source: string, destination: string, secret: string): void {
  const option = seg.options.find((each) => each.kind === 'md5-signature');
  if (option?.kind === 'md5-signature') option.digest = digestOf(seg, source, destination, secret);
}

export function md5Refusal(seg: TcpSegment, source: string, destination: string, secret: string | undefined): TcpMd5Verdict | null {
  const option = seg.options.find((each) => each.kind === 'md5-signature');
  if (option?.kind !== 'md5-signature') return secret === undefined ? null : 'missing-md5-digest';
  if (secret === undefined) return 'unexpected-md5-digest';
  return option.digest === digestOf(seg, source, destination, secret) ? null : 'invalid-md5-digest';
}

export class TcpMd5Keys {
  private readonly secrets = new Map<string, string>();

  set(peer: string, port: number, secret: string | undefined): void {
    if (secret === undefined) this.secrets.delete(`${peer}|${port}`);
    else this.secrets.set(`${peer}|${port}`, secret);
  }

  secretFor(peer: string, ...ports: readonly number[]): string | undefined {
    if (this.secrets.size === 0) return undefined;
    return ports.map((port) => this.secrets.get(`${peer}|${port}`)).find((secret) => secret !== undefined);
  }
}

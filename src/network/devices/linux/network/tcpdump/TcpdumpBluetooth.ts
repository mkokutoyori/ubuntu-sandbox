import type { TcpdumpOptions } from './TcpdumpCli';
import { hexAndAsciiLines } from './TcpdumpHex';

const HEADER_BYTES = 4;

export interface BluetoothMeta {
  readonly bytes: readonly number[];
  readonly originalLength: number;
}

export function bluetoothLine(meta: BluetoothMeta, opt: TcpdumpOptions): string {
  if (meta.bytes.length < HEADER_BYTES) return 'bluetooth [|bluetooth]';
  let text = 'bluetooth';
  if (opt.linkLevel) text += `, hci length ${meta.originalLength - HEADER_BYTES}, direction ${(meta.bytes[3] & 1) !== 0 ? 'in' : 'out'}`;
  const payload = meta.bytes.slice(HEADER_BYTES);
  const suppressed = opt.hex === 'hex' || opt.hex === 'hexascii';
  return suppressed || payload.length === 0 ? text : `${text}${hexAndAsciiLines(payload, '\n\t')}`;
}

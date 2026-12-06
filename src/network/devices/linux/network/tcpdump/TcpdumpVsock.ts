import type { TcpdumpOptions } from './TcpdumpCli';
import { hexPrintLines } from './TcpdumpHex';

export const MONITOR_HEADER_BYTES = 32;
const VIRTIO_HEADER_BYTES = 44;
const TRANSPORT_VIRTIO = 2;
const OPERATION_PAYLOAD = 4;

const TRANSPORTS: Readonly<Record<number, string>> = { 0: 'UNKNOWN', 1: 'NO_INFO', 2: 'VIRTIO' };
const OPERATIONS: Readonly<Record<number, string>> = { 0: 'UNKNOWN', 1: 'CONNECT', 2: 'DISCONNECT', 3: 'CONTROL', 4: 'PAYLOAD' };
const VIRTIO_TYPES: Readonly<Record<number, string>> = { 1: 'STREAM' };
const VIRTIO_OPERATIONS: Readonly<Record<number, string>> = {
  0: 'INVALID', 1: 'REQUEST', 2: 'RESPONSE', 3: 'RST', 4: 'SHUTDOWN', 5: 'RW', 6: 'CREDIT UPDATE', 7: 'CREDIT REQUEST',
};

export interface VsockMeta {
  readonly bytes: readonly number[];
}

function le(bytes: readonly number[], at: number, width: number): bigint {
  let value = 0n;
  for (let index = width - 1; index >= 0; index--) value = (value << 8n) | BigInt(bytes[at + index]);
  return value;
}

function virtioText(bytes: readonly number[]): string {
  const base = MONITOR_HEADER_BYTES;
  const type = Number(le(bytes, base + 28, 2));
  const operation = Number(le(bytes, base + 30, 2));
  return `len ${le(bytes, base + 24, 4)}, type ${VIRTIO_TYPES[type] ?? `Invalid type (${type})`}, op ${VIRTIO_OPERATIONS[operation] ?? `Invalid op (${operation})`}, flags ${le(bytes, base + 32, 4).toString(16)}, buf_alloc ${le(bytes, base + 36, 4)}, fwd_cnt ${le(bytes, base + 40, 4)}`;
}

export function vsockLine(meta: VsockMeta, opt: TcpdumpOptions): string {
  const bytes = meta.bytes;
  if (bytes.length < MONITOR_HEADER_BYTES) return ' [|vsock]';
  const operation = Number(le(bytes, 24, 2));
  const transport = Number(le(bytes, 26, 2));
  const transportSize = transport === TRANSPORT_VIRTIO ? VIRTIO_HEADER_BYTES : 0;
  let text = TRANSPORTS[transport] ?? `Invalid transport (${transport})`;
  let cut = false;
  if (opt.verbose > 0) {
    if (bytes.length < MONITOR_HEADER_BYTES + transportSize) cut = true;
    else if (transport === TRANSPORT_VIRTIO) text += ` (${virtioText(bytes)})\n\t`;
    else text += '\n\t';
  } else {
    text += ' ';
  }
  text += `${le(bytes, 0, 8)}.${le(bytes, 16, 4)} > ${le(bytes, 8, 8)}.${le(bytes, 20, 4)} ${OPERATIONS[operation] ?? ` invalid op (${operation})`}, length ${bytes.length}`;
  if (cut) return `${text} [|vsock]`;
  const total = MONITOR_HEADER_BYTES + transportSize;
  if (opt.verbose > 1 && operation === OPERATION_PAYLOAD) {
    if (bytes.length <= total) return `${text} [|vsock]`;
    text += hexPrintLines(bytes.slice(total), '\n\t');
  }
  return text;
}

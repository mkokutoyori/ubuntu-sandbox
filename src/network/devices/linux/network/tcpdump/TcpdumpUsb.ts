import type { TcpdumpOptions } from './TcpdumpCli';

const HEADER_BYTES_48 = 48;
const HEADER_BYTES_64 = 64;

const TRANSFER_ISOCHRONOUS = 0;
const TRANSFER_INTERRUPT = 1;
const TRANSFER_CONTROL = 2;
const TRANSFER_BULK = 3;
const EVENT_SUBMIT = 0x53;
const EVENT_COMPLETE = 0x43;
const EVENT_ERROR = 0x45;
const TRANSFERS: Readonly<Record<number, string>> = { 0: 'ISOCHRONOUS', 1: 'INTERRUPT', 2: 'CONTROL', 3: 'BULK' };
const EVENTS: Readonly<Record<number, string>> = { [EVENT_SUBMIT]: ' SUBMIT', [EVENT_COMPLETE]: ' COMPLETE', [EVENT_ERROR]: ' ERROR' };

export type UsbFormat = 'usb_linux_48_byte' | 'usb_linux_64_byte';

export interface UsbMeta {
  readonly format: UsbFormat;
  readonly bytes: readonly number[];
}

function direction(transfer: number, event: number): number {
  const submitted = event === EVENT_SUBMIT;
  const completed = event === EVENT_COMPLETE || event === EVENT_ERROR;
  if (transfer === TRANSFER_BULK || transfer === TRANSFER_CONTROL || transfer === TRANSFER_ISOCHRONOUS) return submitted ? 2 : completed ? 1 : -1;
  if (transfer === TRANSFER_INTERRUPT) return submitted ? 1 : completed ? 2 : -1;
  return -1;
}

export function usbLine(meta: UsbMeta, opt: TcpdumpOptions): string {
  const required = meta.format === 'usb_linux_48_byte' ? HEADER_BYTES_48 : HEADER_BYTES_64;
  if (meta.bytes.length < required) return ` [|${meta.format}]`;
  if (opt.quiet) return 'USB';
  const transfer = meta.bytes[9];
  const event = meta.bytes[8];
  const way = direction(transfer, event);
  const bus = meta.bytes[12] | (meta.bytes[13] << 8);
  return `USB ${TRANSFERS[transfer] ?? ' ?'}${EVENTS[event] ?? ' ?'}${way === 1 ? ' from' : way === 2 ? ' to' : ''} ${bus}:${meta.bytes[11]}:${meta.bytes[10] & 0x7f}`;
}

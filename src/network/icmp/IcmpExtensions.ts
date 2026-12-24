import { internetChecksum } from '@/network/layers/transport/L4Checksum';

export const ICMP_EXTENSION_CLASS_MPLS_LABEL_STACK = 1;
export const ICMP_EXTENDED_ORIGINAL_BYTES = 128;
const EXTENSION_VERSION = 2;
const EXTENSION_HEADER_BYTES = 4;
const OBJECT_HEADER_BYTES = 4;
const STACK_ENTRY_BYTES = 4;
export const ICMP_EXTENSION_CTYPE_INCOMING_LABEL_STACK = 1;

export interface IcmpMplsStackEntry {
  readonly label: number;
  readonly trafficClass: number;
  readonly bottom: boolean;
  readonly ttl: number;
}

export interface IcmpMplsLabelStackObject {
  readonly classNum: typeof ICMP_EXTENSION_CLASS_MPLS_LABEL_STACK;
  readonly cType: typeof ICMP_EXTENSION_CTYPE_INCOMING_LABEL_STACK;
  readonly stack: readonly IcmpMplsStackEntry[];
}

export type IcmpExtensionObject = IcmpMplsLabelStackObject;

export function mplsLabelStackObject(
  stack: ReadonlyArray<{ readonly label: { readonly value: number }; readonly trafficClass: number; readonly bottom: boolean; readonly ttl: number }>,
): IcmpMplsLabelStackObject {
  return {
    classNum: ICMP_EXTENSION_CLASS_MPLS_LABEL_STACK,
    cType: ICMP_EXTENSION_CTYPE_INCOMING_LABEL_STACK,
    stack: stack.map(entry => ({
      label: entry.label.value, trafficClass: entry.trafficClass, bottom: entry.bottom, ttl: entry.ttl,
    })),
  };
}

export function formatMplsLabelStack(object: IcmpMplsLabelStackObject): string {
  return object.stack
    .map(entry => `<MPLS:L=${entry.label},E=${entry.trafficClass},S=${entry.bottom ? 1 : 0},T=${entry.ttl}>`)
    .join(' ');
}

function objectBytes(object: IcmpExtensionObject): number[] {
  const entries = object.stack.flatMap((entry) => {
    const word = ((entry.label << 12) | ((entry.trafficClass & 0x7) << 9) | ((entry.bottom ? 1 : 0) << 8) | (entry.ttl & 0xff)) >>> 0;
    return [(word >>> 24) & 0xff, (word >>> 16) & 0xff, (word >>> 8) & 0xff, word & 0xff];
  });
  const length = OBJECT_HEADER_BYTES + entries.length;
  return [(length >>> 8) & 0xff, length & 0xff, object.classNum, object.cType, ...entries];
}

export function icmpExtensionBytes(objects: readonly IcmpExtensionObject[]): number[] {
  const bytes = [EXTENSION_VERSION << 4, 0, 0, 0, ...objects.flatMap(objectBytes)];
  const checksum = internetChecksum(bytes);
  bytes[2] = checksum >>> 8;
  bytes[3] = checksum & 0xff;
  return bytes;
}

export function icmpExtensionLength(objects: readonly IcmpExtensionObject[]): number {
  return EXTENSION_HEADER_BYTES + objects.reduce((sum, object) => sum + OBJECT_HEADER_BYTES + object.stack.length * STACK_ENTRY_BYTES, 0);
}

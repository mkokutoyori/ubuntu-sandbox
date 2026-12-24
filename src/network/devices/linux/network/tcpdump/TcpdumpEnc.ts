export const ENC_HEADER_BYTES = 12;

const FLAG_CONFIDENTIAL = 0x0400;
const FLAG_AUTHENTIC = 0x0800;
const FAMILY_INET = 2;
const FAMILIES_INET6: readonly number[] = [24, 28, 30];

export interface EncMeta {
  readonly cut: boolean;
  readonly text: string;
  readonly family: number;
}

function swapped(value: number): number {
  return (((value & 0xff) << 24) | ((value & 0xff00) << 8) | ((value >>> 8) & 0xff00) | (value >>> 24)) >>> 0;
}

export function encParse(data: Uint8Array): EncMeta {
  if (data.length < ENC_HEADER_BYTES) return { cut: true, text: '', family: 0 };
  const word = (at: number): number => ((data[at] << 24) | (data[at + 1] << 16) | (data[at + 2] << 8) | data[at + 3]) >>> 0;
  let family = word(0);
  let flags = word(8);
  if ((family & 0xffff0000) !== 0) {
    family = swapped(family);
    flags = swapped(flags);
  }
  let text = flags === 0 ? '(unprotected): ' : '(';
  for (const [flag, name] of [[FLAG_AUTHENTIC, 'authentic'], [FLAG_CONFIDENTIAL, 'confidential']] as const) {
    if ((flags & flag) !== 0) {
      text += `${name}${flags === flag ? '): ' : ','}`;
      flags &= ~flag;
    }
  }
  text += `SPI 0x${word(4).toString(16).padStart(8, '0')}: `;
  return { cut: false, text, family };
}

export function encEtherType(meta: EncMeta): number {
  return meta.family === FAMILY_INET ? 0x0800 : FAMILIES_INET6.includes(meta.family) ? 0x86dd : 0;
}

export function encUnknownLine(meta: EncMeta): string {
  return meta.cut ? ' [|enc]' : meta.text;
}

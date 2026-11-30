import { ETHERTYPE_NAMES } from './TcpdumpTokens';

export type SwitchTagKind = 'dsa' | 'edsa';

export interface SwitchTag {
  readonly kind: SwitchTagKind;
  readonly bytes: readonly number[];
  readonly cut: boolean;
}

export const DSA_TAG_BYTES = 4;
export const EDSA_TAG_BYTES = 8;

const MODE_TO_CPU = 0;
const MODE_FROM_CPU = 1;
const MODE_TO_SNIFFER = 2;
const MODE_FORWARD = 3;

const MODE_NAMES: Readonly<Record<number, string>> = { 0: 'To CPU', 1: 'From CPU', 2: 'To Sniffer', 3: 'Forward' };
const CODE_NAMES: Readonly<Record<number, string>> = {
  0: 'BPDU (MGMT) Trap', 1: 'Frame2Reg', 2: 'IGMP/MLD Trap', 3: 'Policy Trap', 4: 'ARP Mirror', 5: 'Policy Mirror',
};

export function switchTagLength(kind: SwitchTagKind): number {
  return kind === 'dsa' ? DSA_TAG_BYTES : EDSA_TAG_BYTES;
}

function commonText(tag: readonly number[], linkLevel: boolean): string {
  const mode = (tag[0] & 0xc0) >> 6;
  const tagged = (tag[0] & 0x20) >> 5;
  const device = tag[0] & 0x1f;
  const port = (tag[1] & 0xf8) >> 3;
  const trunk = (tag[1] & 0x04) >> 2;
  const cfi = tag[1] & 0x01;
  const priority = (tag[2] & 0xe0) >> 5;
  const vid = ((tag[2] & 0x0f) << 8) | tag[3];
  const code = (((tag[1] & 0x06) >> 1) << 1) | ((tag[2] & 0x10) >> 4);
  let text = '';
  if (linkLevel) {
    text += `mode ${MODE_NAMES[mode] ?? 'unknown'}, `;
    if (mode === MODE_FORWARD) text += `dev ${device}, ${trunk ? 'trunk' : 'port'} ${port}, `;
    else if (mode === MODE_FROM_CPU) text += `target dev ${device}, port ${port}, `;
    else if (mode === MODE_TO_CPU) text += `source dev ${device}, port ${port}, code ${CODE_NAMES[code] ?? 'reserved'}, `;
    else if (mode === MODE_TO_SNIFFER) text += `source dev ${device}, port ${port}, ${trunk ? 'ingress' : 'egress'} sniff, `;
    text += `${tagged ? 'tagged' : 'untagged'}, ${cfi ? 'CFI, ' : ''}VID ${vid}, FPri ${priority}, `;
    return text;
  }
  if (mode === MODE_FORWARD) text += `Forward ${trunk ? 'trunk' : 'port'} ${device}.${port}, `;
  else if (mode === MODE_FROM_CPU) text += `CPU > port ${device}.${port}, `;
  else if (mode === MODE_TO_CPU) text += `port ${device}.${port} > CPU, `;
  else if (mode === MODE_TO_SNIFFER) text += `port ${device}.${port} > ${trunk ? 'Rx' : 'Tx'} Sniffer, `;
  return `${text}VLAN ${vid}${tagged ? 't' : 'u'}, `;
}

export function switchTagText(tag: SwitchTag, linkLevel: boolean): string {
  if (tag.kind === 'dsa') return `${linkLevel ? 'Marvell DSA ' : 'DSA '}${commonText(tag.bytes, linkLevel)}`;
  const etherType = (tag.bytes[0] << 8) | tag.bytes[1];
  const hex = `0x${etherType.toString(16).padStart(4, '0')}`;
  const head = linkLevel
    ? `Marvell EDSA ethertype ${hex} (${ETHERTYPE_NAMES[etherType] ?? 'Unknown'}), rsvd ${tag.bytes[2]} ${tag.bytes[3]}, `
    : `EDSA ${hex}, `;
  return `${head}${commonText(tag.bytes.slice(4), linkLevel)}`;
}

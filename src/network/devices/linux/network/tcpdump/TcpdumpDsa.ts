import { ETHERTYPE_NAMES } from './TcpdumpTokens';

export type SwitchTagKind = 'dsa' | 'edsa' | 'brcm' | 'brcm-prepend';

export interface SwitchTag {
  readonly kind: SwitchTagKind;
  readonly bytes: readonly number[];
  readonly cut: boolean;
}

export const DSA_TAG_BYTES = 4;
export const EDSA_TAG_BYTES = 8;
export const BRCM_TAG_BYTES = 4;

const MODE_TO_CPU = 0;
const MODE_FROM_CPU = 1;
const MODE_TO_SNIFFER = 2;
const MODE_FORWARD = 3;

const MODE_NAMES: Readonly<Record<number, string>> = { 0: 'To CPU', 1: 'From CPU', 2: 'To Sniffer', 3: 'Forward' };
const CODE_NAMES: Readonly<Record<number, string>> = {
  0: 'BPDU (MGMT) Trap', 1: 'Frame2Reg', 2: 'IGMP/MLD Trap', 3: 'Policy Trap', 4: 'ARP Mirror', 5: 'Policy Mirror',
};

export function switchTagLength(kind: SwitchTagKind): number {
  if (kind === 'dsa') return DSA_TAG_BYTES;
  return kind === 'edsa' ? EDSA_TAG_BYTES : BRCM_TAG_BYTES;
}

export function switchTagProtocol(kind: SwitchTagKind): string {
  if (kind === 'brcm') return 'brcm-tag';
  return kind === 'brcm-prepend' ? 'brcm-tag-prepend' : kind;
}

export function isPrependedTag(tag: SwitchTag): boolean {
  return tag.kind === 'brcm-prepend';
}

const BRCM_TE: Readonly<Record<number, string>> = { 0: 'None', 1: 'Untag', 2: 'Header', 3: 'Reserved' };
const BRCM_RC: Readonly<Record<number, string>> = { 1: 'mirror', 2: 'MAC learning', 4: 'switching', 8: 'prot term', 16: 'prot snoop', 32: 'exception' };

function brcmText(tag: readonly number[]): string {
  let text = `BRCM tag OP: ${tag[0] ? 'IG' : 'EG'}`;
  if (tag[0] & (1 << 5)) {
    text += `, TC: ${(tag[1] >> 2) & 7}, TE: ${BRCM_TE[tag[1] & 3] ?? 'unknown'}, TS: ${tag[1] >> 7}, DST map: 0x${((tag[2] << 8 | tag[3]) & 0x1ff).toString(16).padStart(4, '0')}`;
  } else {
    text += `, CID: ${tag[1]}, RC: ${BRCM_RC[tag[2]] ?? 'reserved'}, TC: ${(tag[3] >> 5) & 7}, port: ${tag[3] & 0x1f}`;
  }
  return `${text}, `;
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
  if (tag.kind === 'brcm' || tag.kind === 'brcm-prepend') return brcmText(tag.bytes);
  if (tag.kind === 'dsa') return `${linkLevel ? 'Marvell DSA ' : 'DSA '}${commonText(tag.bytes, linkLevel)}`;
  const etherType = (tag.bytes[0] << 8) | tag.bytes[1];
  const hex = `0x${etherType.toString(16).padStart(4, '0')}`;
  const head = linkLevel
    ? `Marvell EDSA ethertype ${hex} (${ETHERTYPE_NAMES[etherType] ?? 'Unknown'}), rsvd ${tag.bytes[2]} ${tag.bytes[3]}, `
    : `EDSA ${hex}, `;
  return `${head}${commonText(tag.bytes.slice(4), linkLevel)}`;
}

import { VXLAN_HEADER_BYTES, type VxlanHeader } from './types';

export function vxlanHeaderBytes(header: VxlanHeader): number[] {
  const bytes = [
    header.flags & 0xff, (header.reserved1 >>> 16) & 0xff, (header.reserved1 >>> 8) & 0xff, header.reserved1 & 0xff,
    (header.vni >>> 16) & 0xff, (header.vni >>> 8) & 0xff, header.vni & 0xff, header.reserved2 & 0xff,
  ];
  return bytes.slice(0, VXLAN_HEADER_BYTES);
}

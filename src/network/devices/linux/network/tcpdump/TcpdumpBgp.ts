import { formatFixed } from '@/network/devices/linux/editors/vim/VimFloat';
import { ADDRESS_FAMILY_NAMES } from './TcpdumpAf';
import { hexPrintLines } from './TcpdumpHex';
import { bitTokens, ipv6Text } from './TcpdumpTokens';
import { Truncated } from './TcpdumpTruncated';

type AddressName = (address: string) => string;

const TRUNCATED = ' [|bgp]';
const INVALID = ' (invalid)';
const HEADER_BYTES = 19;
const OPEN_BYTES = 29;
const NOTIFICATION_BYTES = 21;
const ROUTE_REFRESH_BYTES = 23;
const MINIMUM_MP_NLRI = 3;
const ROUTE_DISTINGUISHER_BYTES = 8;

const AFI_IPV4 = 1;
const AFI_IPV6 = 2;
const AFI_VPLS = 25;
const SAFI_UNICAST = 1;
const SAFI_MULTICAST = 2;
const SAFI_UNICAST_MULTICAST = 3;
const SAFI_LABELED_UNICAST = 4;
const SAFI_VPLS = 65;
const SAFI_VPN_UNICAST = 128;
const SAFI_VPN_MULTICAST = 129;
const SAFI_VPN_UNICAST_MULTICAST = 130;
const SAFI_MULTICAST_VPN = 5;
const SAFI_MDT = 66;
const SAFI_RT_ROUTING_INFO = 132;
const MDT_VPN_NLRI_BYTES = 16;
const MULTICAST_VPN_ROUTE_TYPES: Readonly<Record<number, string>> = {
  1: 'Intra-AS I-PMSI', 2: 'Inter-AS I-PMSI', 3: 'S-PMSI', 4: 'Intra-AS Segment-Leaf', 5: 'Source-Active', 6: 'Shared Tree Join', 7: 'Source Tree Join',
};

const ATTRIBUTE_ORIGIN = 1;
const ATTRIBUTE_AS_PATH = 2;
const ATTRIBUTE_NEXT_HOP = 3;
const ATTRIBUTE_MED = 4;
const ATTRIBUTE_LOCAL_PREF = 5;
const ATTRIBUTE_ATOMIC_AGGREGATE = 6;
const ATTRIBUTE_AGGREGATOR = 7;
const ATTRIBUTE_COMMUNITIES = 8;
const ATTRIBUTE_ORIGINATOR_ID = 9;
const ATTRIBUTE_CLUSTER_LIST = 10;
const ATTRIBUTE_MP_REACH = 14;
const ATTRIBUTE_MP_UNREACH = 15;
const ATTRIBUTE_EXTENDED_COMMUNITIES = 16;
const ATTRIBUTE_AS4_PATH = 17;
const ATTRIBUTE_AGGREGATOR4 = 18;
const ATTRIBUTE_PMSI_TUNNEL = 22;
const ATTRIBUTE_AIGP = 26;
const ATTRIBUTE_LARGE_COMMUNITY = 32;
const ATTRIBUTE_ATTR_SET = 128;
const ATTRIBUTE_SET_MAXIMUM_LEVEL = 10;
const AIGP_NAMES: Readonly<Record<number, string>> = { 1: 'AIGP' };
const PMSI_TUNNEL_NAMES: Readonly<Record<number, string>> = {
  1: 'RSVP-TE P2MP LSP', 2: 'LDP P2MP LSP', 3: 'PIM-SSM Tree', 4: 'PIM-SM Tree', 5: 'PIM-Bidir Tree', 6: 'Ingress Replication', 7: 'LDP MP2MP LSP',
};
const PMSI_TUNNEL_HEADER_BYTES = 5;

const MESSAGE_NAMES: Readonly<Record<number, string>> = { 1: 'Open', 2: 'Update', 3: 'Notification', 4: 'Keepalive', 5: 'Route Refresh' };
const ATTRIBUTE_NAMES: Readonly<Record<number, string>> = {
  1: 'Origin', 2: 'AS Path', 17: 'AS4 Path', 3: 'Next Hop', 4: 'Multi Exit Discriminator', 5: 'Local Preference', 6: 'Atomic Aggregate',
  7: 'Aggregator', 18: 'Aggregator4', 8: 'Community', 9: 'Originator ID', 10: 'Cluster List', 11: 'DPA', 12: 'Advertisers',
  13: 'RCID Path / Cluster ID', 14: 'Multi-Protocol Reach NLRI', 15: 'Multi-Protocol Unreach NLRI', 16: 'Extended Community',
  22: 'PMSI Tunnel', 23: 'Tunnel Encapsulation', 24: 'Traffic Engineering', 25: 'IPv6 Extended Community', 26: 'Accumulated IGP Metric',
  27: 'PE Distinguisher Label', 28: 'Entropy Label', 32: 'Large Community', 128: 'Attribute Set', 255: 'Reserved for development',
};
const AS_SEGMENT_OPEN: Readonly<Record<number, string>> = { 2: '', 1: '{ ', 3: '( ', 4: '({ ' };
const AS_SEGMENT_CLOSE: Readonly<Record<number, string>> = { 2: '', 1: '}', 3: ')', 4: '})' };
const OPTION_NAMES: Readonly<Record<number, string>> = { 1: 'Authentication Information', 2: 'Capabilities Advertisement' };
const CAPABILITY_NAMES: Readonly<Record<number, string>> = {
  1: 'Multiprotocol Extensions', 2: 'Route Refresh', 3: 'Cooperative Route Filtering', 4: 'Multiple Routes to a Destination',
  5: 'Extended Next Hop Encoding', 8: 'Multiple Labels', 64: 'Graceful Restart', 65: '32-Bit AS Number', 67: 'Dynamic Capability',
  68: 'Multisession BGP', 69: 'Multiple Paths', 70: 'Enhanced Route Refresh', 71: 'Long-lived Graceful Restart', 128: 'Route Refresh (Cisco)',
};
const MAJOR_NAMES: Readonly<Record<number, string>> = {
  1: 'Message Header Error', 2: 'OPEN Message Error', 3: 'UPDATE Message Error', 4: 'Hold Timer Expired', 5: 'Finite State Machine Error',
  6: 'Cease', 7: 'Capability Message Error',
};
const MINOR_NAMES: Readonly<Record<number, Readonly<Record<number, string>>>> = {
  1: { 1: 'Connection Not Synchronized', 2: 'Bad Message Length', 3: 'Bad Message Type' },
  2: {
    1: 'Unsupported Version Number', 2: 'Bad Peer AS', 3: 'Bad BGP Identifier', 4: 'Unsupported Optional Parameter', 5: 'Authentication Failure',
    6: 'Unacceptable Hold Time', 7: 'Capability Message Error',
  },
  3: {
    1: 'Malformed Attribute List', 2: 'Unrecognized Well-known Attribute', 3: 'Missing Well-known Attribute', 4: 'Attribute Flags Error',
    5: 'Attribute Length Error', 6: 'Invalid ORIGIN Attribute', 7: 'AS Routing Loop', 8: 'Invalid NEXT_HOP Attribute',
    9: 'Optional Attribute Error', 10: 'Invalid Network Field', 11: 'Malformed AS_PATH',
  },
  5: { 0: 'Unspecified Error', 1: 'In OpenSent State', 2: 'In OpenConfirm State', 3: 'In Established State' },
  6: {
    1: 'Maximum Number of Prefixes Reached', 2: 'Administrative Shutdown', 3: 'Peer Unconfigured', 4: 'Administrative Reset',
    5: 'Connection Rejected', 6: 'Other Configuration Change', 7: 'Connection Collision Resolution',
  },
  7: { 1: 'Invalid Action Value', 2: 'Invalid Capability Length', 3: 'Malformed Capability Value', 4: 'Unsupported Capability Code' },
};
const COMMA_SUBCODE_MAJORS = new Set([1, 2, 3, 6]);
const SUBCODE_MAJORS = new Set([1, 2, 3, 5, 6, 7]);
const SUBSEQUENT_NAMES: Readonly<Record<number, string>> = {
  0: 'Reserved', 1: 'Unicast', 2: 'Multicast', 3: 'Unicast+Multicast', 4: 'labeled Unicast', 64: 'Tunnel', 65: 'VPLS', 66: 'MDT', 70: 'EVPN',
  128: 'labeled VPN Unicast', 129: 'labeled VPN Multicast', 130: 'labeled VPN Unicast+Multicast', 132: 'Route Target Routing Information',
  5: 'Multicast VPN',
};
const ORIGIN_NAMES: Readonly<Record<number, string>> = { 0: 'IGP', 1: 'EGP', 2: 'Incomplete' };
const ADD_PATH_DIRECTIONS: Readonly<Record<number, string>> = { 1: 'Receive', 2: 'Send', 3: 'Both' };
const EXTENDED_COMMUNITY_NAMES: Readonly<Record<number, string>> = {
  0x0002: 'target', 0x0102: 'target', 0x0202: 'target', 0x0003: 'origin', 0x0103: 'origin', 0x0203: 'origin', 0x4004: 'link-BW',
  0x0005: 'ospf-domain', 0x0105: 'ospf-domain', 0x0205: 'ospf-domain', 0x8005: 'ospf-domain', 0x0306: 'ospf-route-type',
  0x8000: 'ospf-route-type', 0x030c: 'encapsulation', 0x0107: 'ospf-router-id', 0x8001: 'ospf-router-id', 0x800a: 'layer2-info',
  0x8800: 'eigrp-general-route (flag, tag)', 0x8801: 'eigrp-route-metric (AS, delay)',
  0x8802: 'eigrp-route-metric (reliability, nexthop, bandwidth)', 0x8803: 'eigrp-route-metric (load, MTU)',
  0x8804: 'eigrp-external-route (remote-AS, remote-ID)', 0x8805: 'eigrp-external-route (remote-proto, remote-metric)',
  0x0009: 'source-AS', 0x010b: 'vrf-route-import', 0x000a: 'l2vpn-id', 0xf10a: 'l2vpn-id',
};
const LAYER2_ENCAPSULATION_NAMES: Readonly<Record<number, string>> = {
  0: 'Reserved', 1: 'Frame Relay', 2: 'ATM AAL5 SDU VCC transport', 3: 'ATM transparent cell transport', 4: 'Ethernet (VLAN) Tagged Mode',
  5: 'Ethernet Raw Mode', 6: 'Cisco HDLC', 7: 'PPP', 8: 'SONET/SDH Circuit Emulation Service over MPLS', 9: 'ATM n-to-one VCC cell transport',
  10: 'ATM n-to-one VPC cell transport', 11: 'IP layer 2 transport', 15: 'Frame Relay Port mode', 17: 'Structure-agnostic E1 over packet',
  18: 'Structure-agnostic T1 (DS1) over packet', 19: 'VPLS', 20: 'Structure-agnostic T3 (DS3) over packet',
  21: 'Nx64kbit/s Basic Service using Structure-aware', 25: 'Frame Relay DLCI',
};
const ENCAPSULATION_TUNNEL_NAMES: Readonly<Record<number, string>> = {
  1: 'L2TPv3 over IP', 2: 'GRE', 3: 'Transmit Tunnel', 4: 'IPsec', 5: 'IP in IP with IPsec', 6: 'MPLS in IP with IPsec', 7: 'IP in IP',
  8: 'VXLAN', 9: 'NVGRE', 10: 'MPLS', 11: 'MPLS in GRE', 12: 'VXLAN GPE', 13: 'MPLS in UDP', 14: 'IPv6', 15: 'SR TE', 16: 'Bare', 17: 'SR',
};
const OSPF_ROUTE_TYPE_NAMES: Readonly<Record<number, string>> = {
  1: 'Router', 2: 'Network', 3: 'Summary', 5: 'External', 7: 'NSSA External', 129: 'MPLS-VPN Sham',
};
const WELL_KNOWN_COMMUNITIES: Readonly<Record<number, string>> = {
  0xffffff01: ' NO_EXPORT', 0xffffff02: ' NO_ADVERTISE', 0xffffff03: ' NO_EXPORT_SUBCONFED',
};

function lookup(names: Readonly<Record<number, string>>, value: number, fallback: string): string {
  return names[value] ?? fallback;
}

function u8(bytes: readonly number[], at: number): number {
  if (at < 0 || at >= bytes.length) throw new Truncated();
  return bytes[at];
}

function u16(bytes: readonly number[], at: number): number {
  return (u8(bytes, at) << 8) | u8(bytes, at + 1);
}

function u24(bytes: readonly number[], at: number): number {
  return (u16(bytes, at) << 8) | u8(bytes, at + 2);
}

function u32(bytes: readonly number[], at: number): number {
  return ((u16(bytes, at) << 16) | u16(bytes, at + 2)) >>> 0;
}

function hex2(value: number): string {
  return value.toString(16).padStart(2, '0');
}

function dotted(bytes: readonly number[], at: number, name: AddressName): string {
  u8(bytes, at + 3);
  return name(`${bytes[at]}.${bytes[at + 1]}.${bytes[at + 2]}.${bytes[at + 3]}`);
}

function ensure(bytes: readonly number[], at: number, length: number): void {
  if (length > 0) u8(bytes, at + length - 1);
}

function prefixText(bytes: readonly number[], at: number, prefixLength: number, name: AddressName, addressBytes = 4): string {
  const size = Math.ceil(prefixLength / 8);
  const octets = new Array<number>(addressBytes).fill(0);
  for (let i = 0; i < size; i++) octets[i] = u8(bytes, at + i);
  if (prefixLength % 8 !== 0) octets[size - 1] &= (0xff00 >> (prefixLength % 8)) & 0xff;
  return name(addressBytes === 4 ? octets.join('.') : ipv6Text(octets, 0));
}

export function decodePrefix4(bytes: readonly number[], at: number, itemLength: number, name: AddressName): { advance: number; text: string } | number {
  if (itemLength < 1) return -2;
  const prefixLength = u8(bytes, at);
  if (prefixLength > 32) return -1;
  const size = Math.ceil(prefixLength / 8);
  if (itemLength - 1 < size) return -2;
  return { advance: 1 + size, text: `${prefixText(bytes, at + 1, prefixLength, name)}/${prefixLength}` };
}

export function decodePrefix6(bytes: readonly number[], at: number, itemLength: number, name: AddressName = (address) => address): { advance: number; text: string } | number {
  if (itemLength < 1) return -2;
  const prefixLength = u8(bytes, at);
  if (prefixLength > 128) return -1;
  const size = Math.ceil(prefixLength / 8);
  if (itemLength - 1 < size) return -2;
  const octets = new Array<number>(16).fill(0);
  for (let i = 0; i < size; i++) octets[i] = u8(bytes, at + 1 + i);
  if (prefixLength % 8 !== 0) octets[size - 1] &= (0xff00 >> (prefixLength % 8)) & 0xff;
  return { advance: 1 + size, text: `${name(ipv6Text(octets, 0))}/${prefixLength}` };
}

function bottomOfStack(flag: number): string {
  return (flag & 1) === 0 ? '(BOGUS: Bottom of Stack NOT set!)' : '(bottom)';
}

function decodeLabeledPrefix(bytes: readonly number[], at: number, itemLength: number, name: AddressName, addressBytes = 4): { advance: number; text: string } | number {
  ensure(bytes, at, 4);
  if (itemLength < 4) return -3;
  let prefixLength = u8(bytes, at);
  if (prefixLength < 24) return -1;
  prefixLength -= 24;
  if (prefixLength > addressBytes * 8) return -1;
  const size = Math.ceil(prefixLength / 8);
  if (addressBytes === 4 && itemLength - 4 < size) return -3;
  const text = `${prefixText(bytes, at + 4, prefixLength, name, addressBytes)}/${prefixLength}, label:${u24(bytes, at + 1) >> 4} ${bottomOfStack(u8(bytes, at + 3))}`;
  return { advance: 4 + size, text };
}

function asText(value: number): string {
  return String(value);
}

export function routeDistinguisher(bytes: readonly number[], at: number): string {
  switch (u16(bytes, at)) {
    case 0:
      return `${u16(bytes, at + 2)}:${u32(bytes, at + 4)} (= ${u8(bytes, at + 4)}.${u8(bytes, at + 5)}.${u8(bytes, at + 6)}.${u8(bytes, at + 7)})`;
    case 1:
      return `${u8(bytes, at + 2)}.${u8(bytes, at + 3)}.${u8(bytes, at + 4)}.${u8(bytes, at + 5)}:${u16(bytes, at + 6)}`;
    case 2:
      return `${asText(u32(bytes, at + 2))}:${u16(bytes, at + 6)} (${u8(bytes, at + 2)}.${u8(bytes, at + 3)}.${u8(bytes, at + 4)}.${u8(bytes, at + 5)}:${u16(bytes, at + 6)})`;
    default:
      return 'unknown RD format';
  }
}

function decodeLabeledVpnPrefix(bytes: readonly number[], at: number, name: AddressName, addressBytes = 4): { advance: number; text: string } | number {
  let prefixLength = u8(bytes, at);
  if (prefixLength < 24 + 64) return -1;
  prefixLength -= 24 + 64;
  if (prefixLength > addressBytes * 8) return -1;
  const text = `RD: ${routeDistinguisher(bytes, at + 4)}, ${prefixText(bytes, at + 12, prefixLength, name, addressBytes)}/${prefixLength}, label:${u24(bytes, at + 1) >> 4} ${bottomOfStack(u8(bytes, at + 3))}`;
  return { advance: 12 + Math.ceil(prefixLength / 8), text };
}

function routeTargetPrefixText(target: readonly number[], prefixLength: number): string {
  if (prefixLength === 0) return 'route-target: 0:0/0';
  const octets = Math.ceil(prefixLength / 8);
  let hex = '';
  for (let i = 0; i < octets; i++) hex += `${hex2(target[i])}${i % 2 === 1 && i < octets - 1 ? ' ' : ''}`;
  if (prefixLength < 16) return `route-target: partial-type: (${hex}/${prefixLength})`;
  const type = (target[0] << 8) | target[1];
  const word = (index: number): number => ((target[index] << 8) | target[index + 1]) >>> 0;
  const long = (index: number): number => ((word(index) << 16) | word(index + 2)) >>> 0;
  switch (type) {
    case 0x0002:
      return `route-target: ${word(2)}:${long(4)}/${prefixLength} (${hex})`;
    case 0x0102:
      return `route-target: ${target[2]}.${target[3]}.${target[4]}.${target[5]}:${word(6)}/${prefixLength} (${hex})`;
    case 0x0202:
      return `route-target: ${asText(long(2))}:${word(6)}/${prefixLength} (${hex})`;
    default:
      return `route target: unknown-type(${type.toString(16).padStart(4, '0')}) (${hex}/${prefixLength})`;
  }
}

function decodeRtRoutingInfo(bytes: readonly number[], at: number): { advance: number; text: string } | number {
  let prefixLength = u8(bytes, at);
  if (prefixLength === 0) return { advance: 1, text: 'default route target' };
  if (prefixLength < 32) return -1;
  const origin = asText(u32(bytes, at + 1));
  prefixLength -= 32;
  if (prefixLength > 64) return -1;
  const octets = Math.ceil(prefixLength / 8);
  const target = new Array<number>(8).fill(0);
  for (let i = 0; i < octets; i++) target[i] = u8(bytes, at + 5 + i);
  if (prefixLength % 8 !== 0) target[octets - 1] &= (0xff00 >> (prefixLength % 8)) & 0xff;
  return { advance: 5 + octets, text: `origin AS: ${origin}, ${routeTargetPrefixText(target, prefixLength)}` };
}

function vpnAddressText(bytes: readonly number[], at: number, bits: number, name: AddressName): string {
  if (bits === 32) return dotted(bytes, at, name);
  if (bits === 128) {
    ensure(bytes, at, 16);
    return name(ipv6Text(bytes, at));
  }
  return `bogus address length ${bits}`;
}

function vpnSourceGroup(bytes: readonly number[], start: number, name: AddressName): { text: string; length: number } {
  let text = '';
  let at = start;
  let total = 0;
  const part = (label: string): boolean => {
    const bits = u8(bytes, at);
    at += 1;
    const size = bits >> 3;
    if (at + size > bytes.length) return false;
    total += size + 1;
    if (bits !== 0) {
      text += `, ${label} ${vpnAddressText(bytes, at, bits, name)}`;
      at += size;
    }
    return true;
  };
  if (part('Source')) part('Group');
  return { text, length: total };
}

function decodeMulticastVpn(bytes: readonly number[], start: number, name: AddressName): { advance: number; text: string } {
  const routeType = u8(bytes, start);
  const routeLength = u8(bytes, start + 1);
  let text = `Route-Type: ${lookup(MULTICAST_VPN_ROUTE_TYPES, routeType, 'Unknown')} (${routeType}), length: ${routeLength}`;
  let at = start + 2;
  const need = (length: number): void => {
    if (length < 0 || at + length > bytes.length) throw new Truncated();
  };
  switch (routeType) {
    case 1:
      need(ROUTE_DISTINGUISHER_BYTES);
      text += `, RD: ${routeDistinguisher(bytes, at)}, Originator ${vpnAddressText(bytes, at + ROUTE_DISTINGUISHER_BYTES, (((routeLength - ROUTE_DISTINGUISHER_BYTES) << 3) >>> 0), name)}`;
      break;
    case 2:
      need(ROUTE_DISTINGUISHER_BYTES + 4);
      text += `, RD: ${routeDistinguisher(bytes, at)}, Source-AS ${asText(u32(bytes, at + ROUTE_DISTINGUISHER_BYTES))}`;
      break;
    case 3: {
      need(ROUTE_DISTINGUISHER_BYTES);
      text += `, RD: ${routeDistinguisher(bytes, at)}`;
      at += ROUTE_DISTINGUISHER_BYTES;
      const group = vpnSourceGroup(bytes, at, name);
      text += group.text;
      const addressLength = routeLength - group.length;
      need(addressLength);
      text += `, Originator ${vpnAddressText(bytes, at, (addressLength << 3) >>> 0, name)}`;
      break;
    }
    case 5:
      need(ROUTE_DISTINGUISHER_BYTES);
      text += `, RD: ${routeDistinguisher(bytes, at)}`;
      text += vpnSourceGroup(bytes, at + ROUTE_DISTINGUISHER_BYTES, name).text;
      break;
    case 6:
    case 7:
      need(ROUTE_DISTINGUISHER_BYTES + 4);
      text += `, RD: ${routeDistinguisher(bytes, at)}, Source-AS ${asText(u32(bytes, at + ROUTE_DISTINGUISHER_BYTES))}`;
      text += vpnSourceGroup(bytes, at + ROUTE_DISTINGUISHER_BYTES + 4, name).text;
      break;
    default:
  }
  return { advance: routeLength + 2, text };
}

function decodeMdtVpnNlri(bytes: readonly number[], at: number, name: AddressName): { advance: number; text: string } | number {
  if (u8(bytes, at) !== MDT_VPN_NLRI_BYTES * 8) return -1;
  ensure(bytes, at + 1, ROUTE_DISTINGUISHER_BYTES);
  const text = `RD: ${routeDistinguisher(bytes, at + 1)}, VPN IP Address: ${dotted(bytes, at + 9, name)}, MC Group Address: ${dotted(bytes, at + 13, name)}`;
  return { advance: MDT_VPN_NLRI_BYTES + 1, text };
}

function decodeLabeledVpnLayer2(bytes: readonly number[], start: number, name: AddressName): { advance: number; text: string } | number {
  const planned = u16(bytes, start);
  let remaining = planned;
  let at = start + 2;
  if (planned === 12) {
    ensure(bytes, at, 12);
    return { advance: planned + 2, text: `RD: ${routeDistinguisher(bytes, at)}, BGPNH: ${dotted(bytes, at + 8, name)}` };
  }
  if (planned <= 17) return -2;
  ensure(bytes, at, 15);
  let text = `RD: ${routeDistinguisher(bytes, at)}, CE-ID: ${u16(bytes, at + 8)}, Label-Block Offset: ${u16(bytes, at + 10)}, Label Base ${u24(bytes, at + 12) >> 4}`;
  at += 15;
  remaining -= 15;
  while (remaining !== 0) {
    if (remaining < 3) return { advance: planned + 2, text: `${text}\n\t\tran past the end` };
    const type = u8(bytes, at);
    at += 1;
    const bits = u16(bytes, at);
    let octets = Math.floor((bits + 7) / 8);
    at += 2;
    if (type === 1) {
      text += `\n\t\tcircuit status vector (${type}) length: ${bits}: 0x`;
      while (octets !== 0) {
        if (remaining < 1) return { advance: planned + 2, text: `${text} (ran past the end)` };
        text += hex2(u8(bytes, at));
        at += 1;
        octets -= 1;
        remaining -= 1;
      }
    } else {
      text += `\n\t\tunknown TLV #${type}, length: ${bits}`;
      if (remaining < octets) return { advance: planned + 2, text: `${text} (ran past the end)` };
      remaining -= octets;
    }
  }
  return { advance: planned + 2, text };
}

function addPathLikely(bytes: readonly number[], start: number, length: number, maximumPrefix: number): boolean {
  if (length < 5) return false;
  let offset = 0;
  while (offset < length) {
    offset += 4;
    if (start + offset >= bytes.length) break;
    const prefixLength = bytes[start + offset];
    if (prefixLength > maximumPrefix) return false;
    offset += 1 + Math.floor((prefixLength + 7) / 8);
  }
  if (offset > length) return false;
  offset = 0;
  while (offset < length) {
    if (start + offset >= bytes.length) break;
    const prefixLength = bytes[start + offset];
    if (prefixLength < 1 || prefixLength > maximumPrefix) return true;
    offset += 1 + Math.floor((prefixLength + 7) / 8);
  }
  return offset > length;
}

function megabitsText(bits: number): string {
  const view = new DataView(new ArrayBuffer(4));
  view.setUint32(0, bits >>> 0, false);
  const value = Math.fround(Math.fround(view.getFloat32(0, false) * 8) / 1000000);
  if (Number.isNaN(value)) return 'nan';
  if (!Number.isFinite(value)) return value < 0 ? '-inf' : 'inf';
  return formatFixed(value, 3);
}

function extendedCommunityText(bytes: readonly number[], at: number, name: AddressName): string {
  const type = u16(bytes, at);
  switch (type) {
    case 0x0002: case 0x0003: case 0x000a:
      return `${u16(bytes, at + 2)}:${u32(bytes, at + 4)} (= ${dotted(bytes, at + 4, name)})`;
    case 0x0102: case 0x0103: case 0xf10a: case 0x010b:
      return `${dotted(bytes, at + 2, name)}:${u16(bytes, at + 6)}`;
    case 0x0202: case 0x0203:
      return `${asText(u32(bytes, at + 2))}:${u16(bytes, at + 6)}`;
    case 0x0005: case 0x0105: case 0x0205: case 0x8005: case 0x0107: case 0x8001:
      return dotted(bytes, at + 2, name);
    case 0x0306: case 0x8000: {
      const routeType = u8(bytes, at + 6);
      return `area:${dotted(bytes, at + 2, name)}, router-type:${lookup(OSPF_ROUTE_TYPE_NAMES, routeType, `unknown (0x${hex2(routeType)})`)}, metric-type:${(u8(bytes, at + 7) & 1) !== 0 ? 'E2' : ''}${routeType === 5 || routeType === 7 ? 'E1' : ''}`;
    }
    case 0x800a:
      return `${lookup(LAYER2_ENCAPSULATION_NAMES, u8(bytes, at + 2), 'unknown encaps')} Control Flags [0x${hex2(u8(bytes, at + 3))}]:MTU ${u16(bytes, at + 4)}`;
    case 0x0009:
      return `AS ${u16(bytes, at + 2)}`;
    case 0x4004:
      return `bandwidth: ${megabitsText(u32(bytes, at + 4))} Mbps`;
    case 0x030c:
      return `Tunnel type: ${lookup(ENCAPSULATION_TUNNEL_NAMES, u16(bytes, at + 6), 'unknown encaps')}`;
    default:
      return [2, 3, 4, 5, 6, 7].map((i) => hex2(u8(bytes, at + i))).join('');
  }
}

function addressFamilyHeader(bytes: readonly number[], at: number): { family: number; subsequent: number; supported: boolean; text: string } {
  const family = u16(bytes, at);
  const subsequent = u8(bytes, at + 2);
  const text = `\n\t    AFI: ${lookup(ADDRESS_FAMILY_NAMES, family, 'Unknown AFI')} (${family}), ${subsequent > 128 ? 'vendor specific ' : ''}SAFI: ${lookup(SUBSEQUENT_NAMES, subsequent, 'Unknown SAFI')} (${subsequent})`;
  const ipv4 = family === AFI_IPV4 && [SAFI_UNICAST, SAFI_MULTICAST, SAFI_UNICAST_MULTICAST, SAFI_LABELED_UNICAST, SAFI_RT_ROUTING_INFO, SAFI_MULTICAST_VPN, SAFI_MDT, SAFI_VPN_UNICAST, SAFI_VPN_MULTICAST, SAFI_VPN_UNICAST_MULTICAST].includes(subsequent);
  const ipv6 = family === AFI_IPV6 && [SAFI_UNICAST, SAFI_MULTICAST, SAFI_UNICAST_MULTICAST, SAFI_LABELED_UNICAST, SAFI_VPN_UNICAST, SAFI_VPN_MULTICAST, SAFI_VPN_UNICAST_MULTICAST].includes(subsequent);
  const supported = ipv4 || ipv6 || (family === AFI_VPLS && subsequent === SAFI_VPLS);
  return { family, subsequent, supported, text };
}

function isVpn(subsequent: number): boolean {
  return subsequent === SAFI_VPN_UNICAST || subsequent === SAFI_VPN_MULTICAST || subsequent === SAFI_VPN_UNICAST_MULTICAST;
}

function nlriText(
  family: number, subsequent: number, bytes: readonly number[], at: number, itemLength: number, addPath: boolean, name: AddressName,
): { advance: number; text: string } {
  if (family === AFI_VPLS) {
    const decoded = decodeLabeledVpnLayer2(bytes, at, name);
    if (typeof decoded === 'number') throw new Truncated();
    return { advance: decoded.advance, text: `\n\t      ${decoded.text}` };
  }
  const addressBytes = family === AFI_IPV6 ? 16 : 4;
  if (family === AFI_IPV4 && subsequent === SAFI_RT_ROUTING_INFO) {
    const decoded = decodeRtRoutingInfo(bytes, at);
    if (typeof decoded === 'number') return { advance: -1, text: '\n\t      (illegal prefix length)' };
    return { advance: decoded.advance, text: `\n\t      ${decoded.text}` };
  }
  if (family === AFI_IPV4 && subsequent === SAFI_MULTICAST_VPN) {
    const decoded = decodeMulticastVpn(bytes, at, name);
    return { advance: decoded.advance, text: `\n\t      ${decoded.text}` };
  }
  if (family === AFI_IPV4 && subsequent === SAFI_MDT) {
    const decoded = decodeMdtVpnNlri(bytes, at, name);
    if (typeof decoded === 'number') return { advance: -1, text: '\n\t    (illegal prefix length)' };
    return { advance: decoded.advance, text: `\n\t      ${decoded.text}` };
  }
  if (isVpn(subsequent)) {
    const decoded = decodeLabeledVpnPrefix(bytes, at, name, addressBytes);
    if (typeof decoded === 'number') return { advance: -1, text: '\n\t    (illegal prefix length)' };
    return { advance: decoded.advance, text: `\n\t      ${decoded.text}` };
  }
  if (subsequent === SAFI_LABELED_UNICAST) {
    const decoded = decodeLabeledPrefix(bytes, at, itemLength, name, addressBytes);
    if (decoded === -2) throw new Truncated();
    if (decoded === -3) return { advance: -3, text: '' };
    if (typeof decoded === 'number') return { advance: -1, text: '\n\t    (illegal prefix length)' };
    return { advance: decoded.advance, text: `\n\t      ${decoded.text}` };
  }
  const pathId = addPath ? u32(bytes, at) : 0;
  const decoded = family === AFI_IPV6 ? decodePrefix6(bytes, addPath ? at + 4 : at, itemLength, name) : decodePrefix4(bytes, addPath ? at + 4 : at, itemLength, name);
  if (decoded === -2) return { advance: -2, text: '' };
  if (typeof decoded === 'number') return { advance: -1, text: `\n\t    (illegal prefix length)${addPath ? `   Path Id: ${pathId}` : ''}` };
  return { advance: decoded.advance + (addPath ? 4 : 0), text: `\n\t      ${decoded.text}${addPath ? `   Path Id: ${pathId}` : ''}` };
}

function nextHopText(family: number, subsequent: number, bytes: readonly number[], at: number, length: number, name: AddressName): string {
  let text = '';
  let remaining = length;
  let cursor = at;
  let count = 0;
  while (remaining !== 0) {
    if (count++ > 0) text += ', ';
    const addressBytes = family === AFI_IPV6 ? 16 : 4;
    const rdBytes = family !== AFI_VPLS && isVpn(subsequent) ? ROUTE_DISTINGUISHER_BYTES : 0;
    if (remaining < addressBytes + rdBytes) {
      text += 'invalid len';
      cursor += remaining;
      remaining = 0;
    } else {
      const address = addressBytes === 4 ? dotted(bytes, cursor + rdBytes, name) : name(ipv6Text(bytes, cursor + rdBytes));
      text += rdBytes === 0 ? address : `RD: ${routeDistinguisher(bytes, cursor)}, ${address}`;
      cursor += addressBytes + rdBytes;
      remaining -= addressBytes + rdBytes;
    }
  }
  return text;
}

function asPathSize(type: number, bytes: readonly number[], at: number, length: number): number {
  if (type === ATTRIBUTE_AS4_PATH) return 4;
  let cursor = at;
  while (cursor < at + length) {
    const segment = bytes[cursor];
    if (segment === undefined || segment < 1 || segment > 4) return 4;
    cursor += 2 + (bytes[cursor + 1] ?? 0) * 2;
  }
  return cursor === at + length ? 2 : 4;
}

function printNlriRun(
  family: number, subsequent: number, bytes: readonly number[], start: number, end: number, itemLength: number, name: AddressName,
): string {
  const addPath = (family === AFI_IPV4 || family === AFI_IPV6) && !isVpn(subsequent) && subsequent !== SAFI_LABELED_UNICAST && subsequent !== SAFI_RT_ROUTING_INFO
    && addPathLikely(bytes, start, end - start, family === AFI_IPV6 ? 128 : 32);
  let text = '';
  let cursor = start;
  while (cursor < end) {
    const decoded = nlriText(family, subsequent, bytes, cursor, itemLength, addPath, name);
    text += decoded.text;
    if (decoded.advance < 0) break;
    cursor += decoded.advance;
  }
  return text;
}

function attributeText(type: number, bytes: readonly number[], at: number, length: number, name: AddressName, verbose: number, level = 0): string {
  const end = at + length;
  let trailing = length;
  let text = '';
  switch (type) {
    case ATTRIBUTE_ORIGIN:
      text += length !== 1 ? 'invalid len' : lookup(ORIGIN_NAMES, u8(bytes, at), 'Unknown Origin Typecode');
      break;
    case ATTRIBUTE_AS4_PATH:
    case ATTRIBUTE_AS_PATH: {
      if (length % 2 !== 0) { text += 'invalid len'; break; }
      if (length === 0) { text += 'empty'; break; }
      const size = asPathSize(type, bytes, at, length);
      let cursor = at;
      while (cursor < end) {
        const segment = u8(bytes, cursor);
        text += lookup(AS_SEGMENT_OPEN, segment, '?');
        for (let i = 0; i < u8(bytes, cursor + 1) * size; i += size) {
          ensure(bytes, cursor + 2 + i, size);
          text += `${asText(size === 2 ? u16(bytes, cursor + i + 2) : u32(bytes, cursor + i + 2))} `;
        }
        text += lookup(AS_SEGMENT_CLOSE, segment, '?');
        cursor += 2 + u8(bytes, cursor + 1) * size;
      }
      break;
    }
    case ATTRIBUTE_NEXT_HOP:
      text += length !== 4 ? 'invalid len' : dotted(bytes, at, name);
      break;
    case ATTRIBUTE_MED:
    case ATTRIBUTE_LOCAL_PREF:
      text += length !== 4 ? 'invalid len' : String(u32(bytes, at));
      break;
    case ATTRIBUTE_ATOMIC_AGGREGATE:
      if (length !== 0) text += 'invalid len';
      break;
    case ATTRIBUTE_AGGREGATOR:
      if (length !== 6 && length !== 8) text += 'invalid len';
      else {
        ensure(bytes, at, length);
        text += length === 6 ? ` AS #${asText(u16(bytes, at))}, origin ${dotted(bytes, at + 2, name)}` : ` AS #${asText(u32(bytes, at))}, origin ${dotted(bytes, at + 4, name)}`;
      }
      break;
    case ATTRIBUTE_AGGREGATOR4:
      text += length !== 8 ? 'invalid len' : ` AS #${asText(u32(bytes, at))}, origin ${dotted(bytes, at + 4, name)}`;
      break;
    case ATTRIBUTE_COMMUNITIES: {
      if (length % 4 !== 0) { text += 'invalid len'; break; }
      for (let remaining = length, cursor = at; remaining !== 0; remaining -= 4, cursor += 4) {
        const community = u32(bytes, cursor);
        text += WELL_KNOWN_COMMUNITIES[community] ?? `${(community >>> 16) & 0xffff}:${community & 0xffff}${remaining > 4 ? ', ' : ''}`;
      }
      break;
    }
    case ATTRIBUTE_ORIGINATOR_ID:
      text += length !== 4 ? 'invalid len' : dotted(bytes, at, name);
      break;
    case ATTRIBUTE_CLUSTER_LIST:
      if (length % 4 !== 0) { text += 'invalid len'; break; }
      for (let remaining = length, cursor = at; remaining !== 0; remaining -= 4, cursor += 4) text += `${dotted(bytes, cursor, name)}${remaining > 4 ? ', ' : ''}`;
      break;
    case ATTRIBUTE_MP_REACH: {
      if (length < 3) throw new Truncated();
      const header = addressFamilyHeader(bytes, at);
      text += header.text;
      if (!header.supported) return `${text}\n\t    no AFI ${header.family} / SAFI ${header.subsequent} decoder${verbose <= 1 ? hexPrintLines(bytes.slice(at, end), '\n\t    ') : ''}`;
      let cursor = at + 3;
      let remaining = length - 3;
      if (remaining < 1) throw new Truncated();
      const nextHopLength = u8(bytes, cursor);
      cursor += 1;
      remaining -= 1;
      if (nextHopLength !== 0) {
        if (remaining < nextHopLength) throw new Truncated();
        text += `\n\t    nexthop: ${nextHopText(header.family, header.subsequent, bytes, cursor, nextHopLength, name)}`;
        cursor += nextHopLength;
        remaining -= nextHopLength;
      }
      text += `, nh-length: ${nextHopLength}`;
      if (remaining < 1) throw new Truncated();
      let snpa = u8(bytes, cursor);
      cursor += 1;
      remaining -= 1;
      if (snpa !== 0) {
        text += `\n\t    ${snpa} SNPA`;
        for (; snpa !== 0; snpa--) {
          if (remaining < 1) throw new Truncated();
          const snpaLength = u8(bytes, cursor);
          text += `\n\t      ${snpaLength} bytes`;
          cursor += 1;
          remaining -= 1;
          if (remaining < snpaLength) throw new Truncated();
          cursor += snpaLength;
          remaining -= snpaLength;
        }
      } else text += ', no SNPA';
      text += printNlriRun(header.family, header.subsequent, bytes, cursor, end, length, name);
      break;
    }
    case ATTRIBUTE_MP_UNREACH: {
      ensure(bytes, at, MINIMUM_MP_NLRI);
      const header = addressFamilyHeader(bytes, at);
      text += header.text;
      if (!header.supported) return `${text}\n\t    no AFI ${header.family} / SAFI ${header.subsequent} decoder${verbose <= 1 ? hexPrintLines(bytes.slice(at, end), '\n\t    ') : ''}`;
      if (length === MINIMUM_MP_NLRI) text += '\n\t      End-of-Rib Marker (empty NLRI)';
      text += printNlriRun(header.family, header.subsequent, bytes, at + 3, end, length, name);
      break;
    }
    case ATTRIBUTE_EXTENDED_COMMUNITIES: {
      if (length % 8 !== 0) { text += 'invalid len'; break; }
      for (let remaining = length, cursor = at; remaining !== 0; remaining -= 8, cursor += 8) {
        if (remaining < 2) throw new Truncated();
        const type16 = u16(bytes, cursor);
        const flags = bitTokens([[0x8000, 'vendor-specific'], [0x4000, 'non-transitive']], type16);
        text += `\n\t    ${lookup(EXTENDED_COMMUNITY_NAMES, type16, 'unknown extd community typecode')} (0x${type16.toString(16).padStart(4, '0')}), Flags [${flags}]`;
        if (remaining < 8) throw new Truncated();
        ensure(bytes, cursor, 8);
        text += `: ${extendedCommunityText(bytes, cursor, name)}`;
      }
      break;
    }
    case ATTRIBUTE_LARGE_COMMUNITY: {
      if (length === 0 || length % 12 !== 0) { text += 'invalid len'; break; }
      text += '\n\t    ';
      for (let remaining = length, cursor = at; remaining !== 0; remaining -= 12, cursor += 12) {
        text += `${u32(bytes, cursor)}:${u32(bytes, cursor + 4)}:${u32(bytes, cursor + 8)}${remaining > 12 ? ', ' : ''}`;
      }
      trailing = 0;
      break;
    }
    case ATTRIBUTE_PMSI_TUNNEL: {
      ensure(bytes, at, PMSI_TUNNEL_HEADER_BYTES);
      if (length < PMSI_TUNNEL_HEADER_BYTES) throw new Truncated();
      const tunnelType = u8(bytes, at + 1);
      text += `\n\t    Tunnel-type ${lookup(PMSI_TUNNEL_NAMES, tunnelType, 'Unknown')} (${tunnelType}), Flags [${bitTokens([[0x01, 'Leaf Information required']], u8(bytes, at))}], MPLS Label ${u24(bytes, at + 2) >> 4}`;
      const body = at + PMSI_TUNNEL_HEADER_BYTES;
      switch (tunnelType) {
        case 4:
        case 5:
          text += `\n\t      Sender ${dotted(bytes, body, name)}, P-Group ${dotted(bytes, body + 4, name)}`;
          break;
        case 3:
          text += `\n\t      Root-Node ${dotted(bytes, body, name)}, P-Group ${dotted(bytes, body + 4, name)}`;
          break;
        case 6:
          text += `\n\t      Tunnel-Endpoint ${dotted(bytes, body, name)}`;
          break;
        case 2:
        case 7:
          text += `\n\t      Root-Node ${dotted(bytes, body, name)}, LSP-ID 0x${u32(bytes, body + 4).toString(16).padStart(8, '0')}`;
          break;
        case 1:
          text += `\n\t      Extended-Tunnel-ID ${dotted(bytes, body, name)}, P2MP-ID 0x${u32(bytes, body + 4).toString(16).padStart(8, '0')}`;
          break;
        default:
          if (verbose <= 1) {
            ensure(bytes, body, length - PMSI_TUNNEL_HEADER_BYTES);
            text += hexPrintLines(bytes.slice(body, end), '\n\t      ');
          }
      }
      break;
    }
    case ATTRIBUTE_AIGP: {
      let cursor = at;
      let left = length;
      while (left >= 3) {
        const kind = u8(bytes, cursor);
        let tlvLength = u16(bytes, cursor + 1);
        cursor += 3;
        left -= 3;
        text += `\n\t    ${lookup(AIGP_NAMES, kind, 'Unknown')} TLV (${kind}), length ${tlvLength}`;
        if (tlvLength < 3) throw new Truncated();
        tlvLength -= 3;
        if (left < tlvLength) throw new Truncated();
        if (kind === 1) {
          if (tlvLength < 8) throw new Truncated();
          text += `, metric ${((BigInt(u32(bytes, cursor)) << 32n) | BigInt(u32(bytes, cursor + 4))).toString()}`;
        } else if (verbose <= 1) {
          ensure(bytes, cursor, tlvLength);
          text += hexPrintLines(bytes.slice(cursor, cursor + tlvLength), '\n\t      ');
        }
        cursor += tlvLength;
        left -= tlvLength;
      }
      break;
    }
    case ATTRIBUTE_ATTR_SET: {
      ensure(bytes, at, 4);
      if (length < 4) throw new Truncated();
      text += `\n\t    Origin AS: ${asText(u32(bytes, at))}`;
      let cursor = at + 4;
      let left = length - 4;
      while (left !== 0) {
        ensure(bytes, cursor, 2);
        if (left < 2) { text += ' [path attr too short]'; break; }
        const flags = u8(bytes, cursor);
        const innerType = u8(bytes, cursor + 1);
        cursor += 2;
        left -= 2;
        const lengthBytes = (flags & 0x10) !== 0 ? 2 : 1;
        ensure(bytes, cursor, lengthBytes);
        if (left < lengthBytes) { text += ' [path attr too short]'; break; }
        const innerLength = lengthBytes === 2 ? u16(bytes, cursor) : u8(bytes, cursor);
        cursor += lengthBytes;
        left -= lengthBytes;
        text += `\n\t      ${lookup(ATTRIBUTE_NAMES, innerType, 'Unknown Attribute')} (${innerType}), length: ${innerLength}`;
        if (flags !== 0) {
          text += `, Flags [${(flags & 0x80) !== 0 ? 'O' : ''}${(flags & 0x40) !== 0 ? 'T' : ''}${(flags & 0x20) !== 0 ? 'P' : ''}${(flags & 0x10) !== 0 ? 'E' : ''}`;
          if ((flags & 0xf) !== 0) text += `+${(flags & 0xf).toString(16)}`;
          text += ']';
        }
        text += ': ';
        if (left < innerLength) { text += ' [path attr too short]'; break; }
        text += level === ATTRIBUTE_SET_MAXIMUM_LEVEL ? '(too many nested levels, not recursing)' : attributeText(innerType, bytes, cursor, innerLength, name, verbose, level + 1);
        cursor += innerLength;
        left -= innerLength;
      }
      trailing = left;
      break;
    }
    default:
      ensure(bytes, at, length);
      text += `\n\t    no Attribute ${type} decoder`;
      if (verbose <= 1) text += hexPrintLines(bytes.slice(at, end), '\n\t    ');
      return text;
  }
  if (verbose > 1 && trailing > 0) {
    ensure(bytes, at, length);
    text += hexPrintLines(bytes.slice(at, end), '\n\t    ');
  }
  return text;
}

function capabilitiesText(bytes: readonly number[], at: number, length: number, verbose: number): string {
  let text = '';
  try {
    let i = 0;
    while (i < length) {
      const code = u8(bytes, at + i);
      const size = u8(bytes, at + i + 1);
      text += `\n\t      ${lookup(CAPABILITY_NAMES, code, 'Unknown')} (${code}), length: ${size}`;
      ensure(bytes, at + i + 2, size);
      const body = at + i + 2;
      let stop = false;
      switch (code) {
        case 1:
          if (size < 4) { text += ' (too short, < 4)'; stop = true; break; }
          text += `\n\t\tAFI ${lookup(ADDRESS_FAMILY_NAMES, u16(bytes, body), 'Unknown')} (${u16(bytes, body)}), SAFI ${lookup(SUBSEQUENT_NAMES, u8(bytes, body + 3), 'Unknown')} (${u8(bytes, body + 3)})`;
          break;
        case 8:
          for (let left = size, offset = 0; left >= 4; left -= 4, offset += 4) {
            text += `\n\t\tAFI ${lookup(ADDRESS_FAMILY_NAMES, u16(bytes, body + offset), 'Unknown')} (${u16(bytes, body + offset)}), SAFI ${lookup(SUBSEQUENT_NAMES, u8(bytes, body + offset + 2), 'Unknown')} (${u8(bytes, body + offset + 2)}), Count: ${u8(bytes, body + offset + 3)}`;
          }
          break;
        case 64:
          if (size < 2) { text += ' (too short, < 2)'; stop = true; break; }
          text += `\n\t\tRestart Flags: [${(u8(bytes, body) & 0x80) !== 0 ? 'R' : 'none'}], Restart Time ${u16(bytes, body) & 0xfff}s`;
          for (let left = size - 2, offset = 2; left >= 4; left -= 4, offset += 4) {
            text += `\n\t\t  AFI ${lookup(ADDRESS_FAMILY_NAMES, u16(bytes, body + offset), 'Unknown')} (${u16(bytes, body + offset)}), SAFI ${lookup(SUBSEQUENT_NAMES, u8(bytes, body + offset + 2), 'Unknown')} (${u8(bytes, body + offset + 2)}), Forwarding state preserved: ${(u8(bytes, body + offset + 3) & 0x80) !== 0 ? 'yes' : 'no'}`;
          }
          break;
        case 2: case 71: case 128:
          break;
        case 65:
          if (size < 4) { text += ' (too short, < 4)'; stop = true; break; }
          text += `\n\t\t 4 Byte AS ${asText(u32(bytes, body))}`;
          break;
        case 69:
          if (size === 0) { text += ' (bogus)'; break; }
          for (let left = size, offset = 0; left !== 0; left -= 4, offset += 4) {
            if (left < 4) { text += INVALID; break; }
            const direction = u8(bytes, body + offset + 3);
            text += `\n\t\tAFI ${lookup(ADDRESS_FAMILY_NAMES, u16(bytes, body + offset), 'Unknown')} (${u16(bytes, body + offset)}), SAFI ${lookup(SUBSEQUENT_NAMES, u8(bytes, body + offset + 2), 'Unknown')} (${u8(bytes, body + offset + 2)}), Send/Receive: ${ADD_PATH_DIRECTIONS[direction] ?? `Bogus (0x${hex2(direction)})`}`;
          }
          break;
        default:
          text += `\n\t\tno decoder for Capability ${code}`;
          if (verbose <= 1) text += hexPrintLines(bytes.slice(body, body + size), '\n\t\t');
          break;
      }
      if (stop) return text;
      if (verbose > 1 && size !== 0) text += hexPrintLines(bytes.slice(body, body + size), '\n\t\t');
      i += 2 + size;
    }
  } catch (error) {
    if (!(error instanceof Truncated)) throw error;
    text += TRUNCATED;
  }
  return text;
}

function openText(bytes: readonly number[], at: number, length: number, name: AddressName, verbose: number): string {
  let text = '';
  try {
    if (length < OPEN_BYTES) throw new Truncated();
    text += `\n\t  Version ${u8(bytes, at + 19)}, my AS ${asText(u16(bytes, at + 20))}, Holdtime ${u16(bytes, at + 22)}s, ID ${dotted(bytes, at + 24, name)}`;
    const optionsLength = u8(bytes, at + 28);
    text += `\n\t  Optional parameters, length: ${optionsLength}`;
    const options = at + OPEN_BYTES;
    const available = length - OPEN_BYTES;
    let i = 0;
    while (i < optionsLength) {
      const optionType = u8(bytes, options + i);
      const optionLength = u8(bytes, options + i + 1);
      if (available < 2 + i) throw new Truncated();
      if (2 + i + optionLength > optionsLength) {
        text += `\n\t     Option ${optionType}, length: ${optionLength}, goes past the end of the options`;
        break;
      }
      text += `\n\t    Option ${lookup(OPTION_NAMES, optionType, 'Unknown')} (${optionType}), length: ${optionLength}`;
      if (optionType === 2) text += capabilitiesText(bytes, options + 2 + i, optionLength, verbose);
      else text += `\n\t      no decoder for option ${optionType}`;
      i += 2 + optionLength;
    }
  } catch (error) {
    if (!(error instanceof Truncated)) throw error;
    text += TRUNCATED;
  }
  return text;
}

function prefixList(
  bytes: readonly number[], start: number, total: number, name: AddressName,
): { text: string; end: number; remaining: number } {
  let remaining = total;
  let cursor = start;
  let text = '';
  const addPath = addPathLikely(bytes, cursor, remaining, 32);
  while (remaining !== 0) {
    let pathId = 0;
    if (addPath) {
      if (remaining < 4) { cursor += remaining; break; }
      pathId = u32(bytes, cursor);
      cursor += 4;
      remaining -= 4;
    }
    const decoded = decodePrefix4(bytes, cursor, remaining, name);
    if (decoded === -1) { text += '\n\t    (illegal prefix length)'; break; }
    if (decoded === -2) throw new Truncated();
    if (typeof decoded === 'number') break;
    text += `\n\t    ${decoded.text}${addPath ? `   Path Id: ${pathId}` : ''}`;
    cursor += decoded.advance;
    remaining -= decoded.advance;
  }
  return { text, end: cursor, remaining };
}

function updateText(bytes: readonly number[], at: number, length: number, name: AddressName, verbose: number): string {
  let text = '';
  try {
    if (length < HEADER_BYTES) throw new Truncated();
    let cursor = at + HEADER_BYTES;
    let left = length - HEADER_BYTES;
    if (left < 2) throw new Truncated();
    let withdrawnLength = u16(bytes, cursor);
    cursor += 2;
    left -= 2;
    if (withdrawnLength > 1) {
      if (left < withdrawnLength) throw new Truncated();
      text += '\n\t  Withdrawn routes:';
      const listed = prefixList(bytes, cursor, withdrawnLength, name);
      text += listed.text;
      left -= listed.end - cursor;
      cursor = listed.end;
      withdrawnLength = listed.remaining;
    } else {
      if (left < withdrawnLength) throw new Truncated();
      cursor += withdrawnLength;
      left -= withdrawnLength;
    }
    if (left < 2) throw new Truncated();
    let attributesLength = u16(bytes, cursor);
    cursor += 2;
    left -= 2;
    if (withdrawnLength === 0 && attributesLength === 0 && left === 0) return `${text}\n\t  End-of-Rib Marker (empty NLRI)`;
    if (attributesLength !== 0) {
      if (left < attributesLength) throw new Truncated();
      while (attributesLength !== 0) {
        if (left < 2) throw new Truncated();
        if (attributesLength < 2) {
          text += '\n\t  [path attrs too short]';
          cursor += attributesLength;
          left -= attributesLength;
          break;
        }
        const flags = u8(bytes, cursor);
        const type = u8(bytes, cursor + 1);
        cursor += 2;
        attributesLength -= 2;
        left -= 2;
        const lengthBytes = (flags & 0x10) !== 0 ? 2 : 1;
        ensure(bytes, cursor, lengthBytes);
        if (left < lengthBytes) throw new Truncated();
        if (attributesLength < lengthBytes) {
          text += '\n\t  [path attrs too short]';
          cursor += attributesLength;
          left -= attributesLength;
          break;
        }
        const size = lengthBytes === 2 ? u16(bytes, cursor) : u8(bytes, cursor);
        cursor += lengthBytes;
        attributesLength -= lengthBytes;
        left -= lengthBytes;
        text += `\n\t  ${lookup(ATTRIBUTE_NAMES, type, 'Unknown Attribute')} (${type}), length: ${size}`;
        if (flags !== 0) {
          text += `, Flags [${(flags & 0x80) !== 0 ? 'O' : ''}${(flags & 0x40) !== 0 ? 'T' : ''}${(flags & 0x20) !== 0 ? 'P' : ''}${(flags & 0x10) !== 0 ? 'E' : ''}`;
          if ((flags & 0xf) !== 0) text += `+${(flags & 0xf).toString(16)}`;
          text += ']: ';
        }
        if (attributesLength < size) {
          text += ' [path attrs too short]';
          cursor += attributesLength;
          left -= attributesLength;
          break;
        }
        if (left < size) throw new Truncated();
        text += attributeText(type, bytes, cursor, size, name, verbose);
        cursor += size;
        attributesLength -= size;
        left -= size;
      }
    }
    if (left !== 0) {
      text += '\n\t  Updated routes:';
      const addPath = addPathLikely(bytes, cursor, left, 32);
      while (left !== 0) {
        let pathId = 0;
        if (addPath) {
          if (left < 4) throw new Truncated();
          pathId = u32(bytes, cursor);
          cursor += 4;
          left -= 4;
        }
        const decoded = decodePrefix4(bytes, cursor, left, name);
        if (decoded === -1) { text += '\n\t    (illegal prefix length)'; break; }
        if (decoded === -2) throw new Truncated();
        if (typeof decoded === 'number') break;
        text += `\n\t    ${decoded.text}${addPath ? `   Path Id: ${pathId}` : ''}`;
        cursor += decoded.advance;
        left -= decoded.advance;
      }
    }
  } catch (error) {
    if (!(error instanceof Truncated)) throw error;
    text += TRUNCATED;
  }
  return text;
}

function notificationText(bytes: readonly number[], at: number, length: number): string {
  let text = '';
  try {
    u8(bytes, at + NOTIFICATION_BYTES - 1);
    if (length < NOTIFICATION_BYTES) return text;
    const major = u8(bytes, at + 19);
    const minor = u8(bytes, at + 20);
    text += `, ${lookup(MAJOR_NAMES, major, 'Unknown Error')} (${major})`;
    if (SUBCODE_MAJORS.has(major)) {
      const separator = COMMA_SUBCODE_MAJORS.has(major) ? ', ' : ' ';
      text += `${separator}subcode ${MINOR_NAMES[major]?.[minor] ?? 'Unknown'} (${minor})`;
    }
    if (major === 6) {
      const data = at + NOTIFICATION_BYTES;
      if (minor === 1 && length >= NOTIFICATION_BYTES + 7) {
        text += `, AFI ${lookup(ADDRESS_FAMILY_NAMES, u16(bytes, data), 'Unknown')} (${u16(bytes, data)}), SAFI ${lookup(SUBSEQUENT_NAMES, u8(bytes, data + 2), 'Unknown')} (${u8(bytes, data + 2)}), Max Prefixes: ${u32(bytes, data + 3)}`;
      }
      if ((minor === 2 || minor === 4) && length >= NOTIFICATION_BYTES + 1) {
        const communicationLength = u8(bytes, data);
        let offset = 0;
        if (communicationLength > length - (NOTIFICATION_BYTES + 1)) text += ', invalid Shutdown Communication length';
        else if (communicationLength === 0) {
          text += ', empty Shutdown Communication';
          offset += 1;
        } else {
          text += `, Shutdown Communication (length: ${communicationLength}): "${String.fromCharCode(...bytes.slice(data + 1, data + 1 + communicationLength))}"`;
          offset += communicationLength + 1;
        }
        const rest = length - (offset + NOTIFICATION_BYTES);
        if (rest > 0) text += `, Data: (length: ${rest})${hexPrintLines(bytes.slice(data + offset, data + offset + rest), '\n\t\t')}`;
      }
    }
  } catch (error) {
    if (!(error instanceof Truncated)) throw error;
    text += TRUNCATED;
  }
  return text;
}

function routeRefreshText(bytes: readonly number[], at: number, length: number, verbose: number): string {
  try {
    u8(bytes, at + ROUTE_REFRESH_BYTES - 1);
    if (length < ROUTE_REFRESH_BYTES) return '';
    const family = u16(bytes, at + 19);
    const subsequent = u8(bytes, at + 22);
    let text = `\n\t  AFI ${lookup(ADDRESS_FAMILY_NAMES, family, 'Unknown')} (${family}), SAFI ${lookup(SUBSEQUENT_NAMES, subsequent, 'Unknown')} (${subsequent})`;
    if (verbose > 1) text += hexPrintLines(bytes.slice(at + 19, at + length), '\n\t  ');
    return text;
  } catch (error) {
    if (!(error instanceof Truncated)) throw error;
    return TRUNCATED;
  }
}

function messageText(bytes: readonly number[], at: number, length: number, name: AddressName, verbose: number): string {
  const type = u8(bytes, at + 18);
  let text = `\n\t${lookup(MESSAGE_NAMES, type, 'Unknown')} Message (${type}), length: ${length}`;
  switch (type) {
    case 1:
      return text + openText(bytes, at, length, name, verbose);
    case 2:
      return text + updateText(bytes, at, length, name, verbose);
    case 3:
      return text + notificationText(bytes, at, length);
    case 4:
      return text;
    case 5:
      return text + routeRefreshText(bytes, at, length, verbose);
    default:
      text += `\n\t  no Message ${type} decoder`;
      return text + hexPrintLines(bytes.slice(at, at + length), '\n\t  ');
  }
}

function isMarker(bytes: readonly number[], at: number): boolean {
  for (let i = 0; i < 16; i++) if (bytes[at + i] !== 0xff) return false;
  return true;
}

export function bgpText(bytes: readonly number[], verbose: number, name: AddressName): string {
  let text = ': BGP';
  if (verbose < 1) return text;
  let cursor = 0;
  let start = 0;
  while (cursor < bytes.length) {
    if (bytes[cursor] !== 0xff) { cursor++; continue; }
    if (cursor + 16 > bytes.length) break;
    if (!isMarker(bytes, cursor)) { cursor++; continue; }
    if (cursor + HEADER_BYTES > bytes.length) return text + TRUNCATED;
    if (start !== cursor) text += TRUNCATED;
    const size = (bytes[cursor + 16] << 8) | bytes[cursor + 17];
    if (size < HEADER_BYTES) {
      text += `\nmessage length ${size} < ${HEADER_BYTES}${INVALID}`;
      break;
    }
    if (cursor + size <= bytes.length) {
      text += messageText(bytes, cursor, size, name, verbose);
      cursor += size;
      start = cursor;
    } else {
      text += `\n[|BGP ${lookup(MESSAGE_NAMES, bytes[cursor + 18], 'Unknown Message Type')}]`;
      break;
    }
  }
  return text;
}

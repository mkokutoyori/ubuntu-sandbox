import { VID_WILDCARD } from '../../../../layers/link/vlan/VlanId';
import { IPAddress, IP_PROTO_AH, IP_PROTO_ESP, IP_PROTO_ICMP, IP_PROTO_TCP, IP_PROTO_UDP } from '@/network/core/types';
import { isMulticastIpv4 } from '@/network/core/ip';
import { decodeEncapsulated, linkLength, type CaptureFrame } from './CaptureFrame';
import { RejectPacket, parseRelation, relexFilter, startsArithmetic } from './TcpdumpExpression';

export type CapturePredicate = (f: CaptureFrame) => boolean;

export interface FilterOk {
  ok: true;
  predicate: CapturePredicate;
  constant?: boolean;
}
export interface FilterErr {
  ok: false;
  message: string;
}
export type FilterResult = FilterOk | FilterErr;

const MAC_RE = /^[0-9a-fA-F]{2}(:[0-9a-fA-F]{2}){5}$/;

const SYNTAX_ERROR = "tcpdump: can't parse filter expression: syntax error";
const MAXIMUM_VLAN_TAG = VID_WILDCARD;
const MAXIMUM_PORT = 65535;

export interface FilterLink {
  readonly kind: 'ethernet' | 'cooked' | 'loopback' | 'raw';
  readonly description: string;
}

const ETHERNET_LINK: FilterLink = { kind: 'ethernet', description: 'Ethernet' };

const ETHERNET_ADDRESSES_ONLY = 'ethernet addresses supported only on ethernet/FDDI/token ring/802.11/ATM LANE/Fibre Channel';
const MULTICAST_FILTERS_ONLY = 'link-layer multicast filters supported only on ethernet/FDDI/token ring/ARCNET/802.11/ATM LANE/Fibre Channel';
const NOT_A_BROADCAST_LINK = 'not a broadcast link';

export interface FilterNames {
  servicePort(name: string, protocol?: 'tcp' | 'udp'): number | null;
  hostAddress(name: string): string | null;
  protocolNumber(name: string): number | null;
  networkNumber(name: string): string | null;
}

function syntaxError(): FilterErr {
  return { ok: false, message: SYNTAX_ERROR };
}

function failure(message: string): FilterErr {
  return { ok: false, message: `tcpdump: ${message}` };
}

interface NetworkNumber {
  value: number;
  bits: number;
}

const DOTTED_NUMBER = /^\d+(\.\d+){0,3}$/;

function networkNumberOf(token: string): NetworkNumber | null {
  if (!DOTTED_NUMBER.test(token)) return null;
  const parts = token.split('.');
  if (parts.some((p) => Number(p) > 255)) return null;
  let value = 0;
  for (const part of parts) value = value * 256 + Number(part);
  return { value: value * 2 ** (8 * (4 - parts.length)), bits: 8 * parts.length };
}

function dottedOf(value: number): string {
  return [24, 16, 8, 0].map((shift) => Math.floor(value / 2 ** shift) % 256).join('.');
}

function maskValueOf(bits: number): number {
  return bits === 0 ? 0 : (0xffffffff - (2 ** (32 - bits) - 1));
}

const ALWAYS: CapturePredicate = () => true;

function isMulticastMac(mac: string | undefined): boolean {
  if (!mac) return false;
  const firstByte = parseInt(mac.split(':')[0] ?? '00', 16);
  return (firstByte & 0x01) === 1;
}

function isBroadcastMac(mac: string | undefined): boolean {
  return (mac ?? '').toLowerCase() === 'ff:ff:ff:ff:ff:ff';
}

function isMulticastIp(ip: string | undefined): boolean {
  if (!ip) return false;
  if (ip.includes(':')) return ip.toLowerCase().startsWith('ff');
  return isMulticastIpv4(ip);
}

function isBroadcastIp(ip: string | undefined): boolean {
  return ip === '255.255.255.255';
}

const IS_MULTICAST: CapturePredicate = (f) => isMulticastMac(f.dstMac) || isMulticastIp(f.dstIp);
const IS_BROADCAST: CapturePredicate = (f) => isBroadcastMac(f.dstMac) || isBroadcastIp(f.dstIp);

function isInt(token: string): boolean {
  return /^\d+$/.test(token);
}

const GENEVE_PORT = 6081;
const GENEVE_HEADER_BYTES = 8;
const MAXIMUM_GENEVE_VNI = 0xffffff;

function geneveHeaderAt(frame: CaptureFrame): number | null {
  if (frame.l4 !== 'udp' || frame.dstPort !== GENEVE_PORT || frame.raw === undefined) return null;
  const at = frame.rawLinkOffset + (frame.l3 === 'ipv4' ? frame.ipHeaderLen ?? 20 : 40) + 8;
  return at + GENEVE_HEADER_BYTES <= frame.raw.length ? at : null;
}

function geneveVni(frame: CaptureFrame, at: number): number {
  const raw = frame.raw!;
  return (raw[at + 4] << 16) | (raw[at + 5] << 8) | raw[at + 6];
}

function geneveInnerView(frame: CaptureFrame): CaptureFrame | null {
  const at = geneveHeaderAt(frame);
  if (at === null) return null;
  const raw = frame.raw!;
  const protocol = (raw[at + 2] << 8) | raw[at + 3];
  const innerAt = at + GENEVE_HEADER_BYTES + (raw[at] & 0x3f) * 4;
  const inner = raw.slice(innerAt);
  return decodeEncapsulated(protocol, inner, inner.length)?.frame ?? null;
}

function numberOf(token: string): number | null {
  if (/^0x[0-9a-f]+$/i.test(token)) return parseInt(token, 16);
  if (/^0[0-7]+$/.test(token)) return parseInt(token, 8);
  if (/^\d+$/.test(token)) return parseInt(token, 10);
  return null;
}

class Parser {
  private pos = 0;
  private insideGeneve = false;
  constructor(private readonly tokens: string[], private readonly names?: FilterNames, private readonly link: FilterLink = ETHERNET_LINK) {}

  parse(): FilterResult {
    if (this.tokens.length === 0) return { ok: true, predicate: ALWAYS };
    const result = this.parseOr();
    if (!result.ok) return result;
    if (this.pos < this.tokens.length) {
      return syntaxError();
    }
    return result;
  }

  private peek(): string | undefined {
    return this.tokens[this.pos];
  }

  private next(): string | undefined {
    return this.tokens[this.pos++];
  }

  private parseOr(): FilterResult {
    let left = this.parseAnd();
    if (!left.ok) return left;
    while (this.peek() === 'or' || this.peek() === '||') {
      this.next();
      const right = this.parseAnd();
      if (!right.ok) return right;
      const l = left.predicate;
      const r = right.predicate;
      left = { ok: true, predicate: (f) => l(f) || r(f), constant: orConstant(left.constant, right.constant) };
    }
    return left;
  }

  private parseAnd(): FilterResult {
    let left = this.parseNot();
    if (!left.ok) return left;
    while (this.peek() === 'and' || this.peek() === '&&') {
      this.next();
      const right = this.parseNot();
      if (!right.ok) return right;
      const l = left.predicate;
      const r = right.predicate;
      left = { ok: true, predicate: (f) => l(f) && r(f), constant: andConstant(left.constant, right.constant) };
    }
    return left;
  }

  private parseNot(): FilterResult {
    if (this.peek() === 'not' || this.peek() === '!') {
      this.next();
      const inner = this.parseNot();
      if (!inner.ok) return inner;
      const p = inner.predicate;
      return { ok: true, predicate: (f) => !p(f), constant: inner.constant === undefined ? undefined : !inner.constant };
    }
    return this.parsePrimary();
  }

  private parsePrimary(): FilterResult {
    const token = this.peek();
    if (token === undefined) {
      return syntaxError();
    }
    if (token === '(') {
      const relation = this.parseRelationHere();
      if (relation !== null) return relation;
      this.next();
      const inner = this.parseOr();
      if (!inner.ok) return inner;
      if (this.peek() !== ')') {
        return syntaxError();
      }
      this.next();
      return inner;
    }
    if (token === ')') {
      return syntaxError();
    }
    return this.parseExpression();
  }

  private parseExpression(): FilterResult {
    const insideGeneve = this.insideGeneve;
    const result = this.parseLeaf();
    if (!result.ok || !insideGeneve) return result;
    const predicate = result.predicate;
    return { ok: true, predicate: (f) => {
      const view = geneveInnerView(f);
      return view !== null && predicate(view);
    } };
  }

  private parseGeneve(): FilterResult {
    const written = this.peek();
    const vni = written === undefined ? null : numberOf(written);
    if (vni !== null) this.next();
    if (vni !== null && vni > MAXIMUM_GENEVE_VNI) return failure(`Geneve VNI ${vni} greater than maximum ${MAXIMUM_GENEVE_VNI}`);
    this.insideGeneve = true;
    return { ok: true, predicate: (f) => {
      const at = geneveHeaderAt(f);
      if (at === null || (f.raw![at] & 0xc0) !== 0) return false;
      return vni === null || geneveVni(f, at) === vni;
    } };
  }

  private parseRelationHere(): FilterResult | null {
    const relation = parseRelation(this.tokens, this.pos);
    if (!relation.ok) return null;
    this.pos = relation.next;
    return { ok: true, predicate: relation.predicate, constant: relation.constant };
  }

  private parseLeaf(): FilterResult {
    if (startsArithmetic(this.peek())) {
      const relation = parseRelation(this.tokens, this.pos);
      if (!relation.ok) return relation;
      this.pos = relation.next;
      return { ok: true, predicate: relation.predicate, constant: relation.constant };
    }
    let dir: 'src' | 'dst' | null = null;
    if (this.peek() === 'src' || this.peek() === 'dst') {
      const lookahead = this.tokens[this.pos + 1];
      if (lookahead === 'port' || lookahead === 'portrange' || lookahead === 'net' || lookahead === 'host' || (lookahead && !isKeyword(lookahead))) {
        dir = this.next() as 'src' | 'dst';
      }
    }

    const token = this.next();
    if (token === undefined) {
      return syntaxError();
    }

    switch (token) {
      case 'ip':
        return this.maybeQualifiedIp('ipv4');
      case 'ip6':
        return this.maybeQualifiedIp('ipv6');
      case 'arp':
        return this.hasArp() ? { ok: true, predicate: (f) => f.l3 === 'arp' } : { ok: true, predicate: () => false, constant: false };
      case 'tcp':
        return this.protoOrPort((f) => f.l4 === 'tcp' || f.ipProtocol === IP_PROTO_TCP, dir, 'tcp');
      case 'udp':
        return this.protoOrPort((f) => f.l4 === 'udp' || f.ipProtocol === IP_PROTO_UDP, dir, 'udp');
      case 'icmp':
        return this.maybeSlice((f) => f.l4 === 'icmp' || (f.l3 === 'ipv4' && f.ipProtocol === IP_PROTO_ICMP));
      case 'icmp6':
        return { ok: true, predicate: (f) => f.l4 === 'icmp6' };
      case 'vlan':
        return this.link.kind === 'ethernet' ? this.parseVlan() : failure(`no VLAN support for ${this.link.description}`);
      case 'multicast':
        return this.link.kind === 'ethernet' ? { ok: true, predicate: IS_MULTICAST } : failure(MULTICAST_FILTERS_ONLY);
      case 'broadcast':
        return this.link.kind === 'ethernet' ? { ok: true, predicate: IS_BROADCAST } : failure(NOT_A_BROADCAST_LINK);
      case 'geneve':
        return this.parseGeneve();
      case 'less':
        return this.parseSize('less');
      case 'greater':
        return this.parseSize('greater');
      case 'proto':
        return this.parseProto();
      case 'ether':
        return this.parseEther();
      case 'host':
        return this.parseHost(dir);
      case 'net':
        return this.parseNet(dir);
      case 'port':
        return this.parsePort(dir);
      case 'portrange':
        return this.parsePortrange(dir);
      default: {
        const protocol = PCAP_PROTOCOL_NAMES[token];
        if (protocol !== undefined) return { ok: true, predicate: (f) => f.ipProtocol === protocol };
        return this.parseBareValue(token, dir);
      }
    }
  }

  private maybeQualifiedIp(kind: 'ipv4' | 'ipv6'): FilterResult {
    if (this.peek() === 'multicast') {
      this.next();
      if (kind === 'ipv6') return { ok: true, predicate: (f) => f.l3 === 'ipv6' && (f.dstIp ?? '').toLowerCase().startsWith('ff') };
      return { ok: true, predicate: (f) => f.l3 === 'ipv4' && IS_MULTICAST(f) };
    }
    if (this.peek() === 'broadcast' && kind === 'ipv4') {
      this.next();
      return { ok: true, predicate: (f) => f.l3 === 'ipv4' && IS_BROADCAST(f) };
    }
    const next = this.peek();
    if (next === 'proto' || next === 'host' || next === 'net' || next === 'src' || next === 'dst') {
      const qualified = this.parseLeaf();
      if (!qualified.ok) return qualified;
      const q = qualified.predicate;
      return { ok: true, predicate: (f) => f.l3 === kind && q(f) };
    }
    return { ok: true, predicate: (f) => f.l3 === kind };
  }

  private protoOrPort(base: CapturePredicate, dir: 'src' | 'dst' | null, protocol: 'tcp' | 'udp'): FilterResult {
    let direction = dir;
    const qualified = this.peek() === 'src' || this.peek() === 'dst';
    const after = qualified ? this.tokens[this.pos + 1] : this.peek();
    if (after !== 'port' && after !== 'portrange') {
      return qualified ? syntaxError() : this.maybeSlice(base);
    }
    if (qualified) direction = this.next() as 'src' | 'dst';
    const keyword = this.next();
    const ports = keyword === 'port'
      ? this.parsePort(direction, protocol)
      : this.parsePortrange(direction, protocol);
    if (!ports.ok) return ports;
    const p = ports.predicate;
    return { ok: true, predicate: (f) => base(f) && p(f) };
  }

  private maybeSlice(base: CapturePredicate): FilterResult {
    return { ok: true, predicate: base };
  }

  private parseVlan(): FilterResult {
    const nxt = this.peek();
    if (nxt !== undefined && nxt !== 'and' && nxt !== 'or' && nxt !== '&&' && nxt !== '||' && nxt !== ')') {
      if (!isInt(nxt)) return syntaxError();
      const id = parseInt(this.next()!, 10);
      if (id > MAXIMUM_VLAN_TAG) {
        return failure(`VLAN tag ${id} greater than maximum ${MAXIMUM_VLAN_TAG}`);
      }
      return { ok: true, predicate: (f) => f.vlanId === id };
    }
    return { ok: true, predicate: (f) => f.vlanId !== undefined };
  }

  private parseSize(kind: 'less' | 'greater'): FilterResult {
    const value = this.next();
    if (value === undefined || !isInt(value)) return syntaxError();
    const n = parseInt(value, 10);
    if (kind === 'less') return { ok: true, predicate: (f) => linkLength(f) <= n };
    return { ok: true, predicate: (f) => linkLength(f) >= n };
  }

  private parseProto(): FilterResult {
    const value = this.next();
    if (value === undefined || isKeyword(value)) return syntaxError();
    let n: number | null;
    if (isInt(value)) {
      n = parseInt(value, 10);
    } else {
      const name = value.startsWith('\\') ? value.slice(1) : value;
      n = this.names?.protocolNumber(name) ?? null;
      if (n === null) return failure(`unknown ip proto '${name}'`);
    }
    const protocol = n;
    return {
      ok: true,
      predicate: (f) => f.ipProtocol === protocol
        || (protocol === IP_PROTO_ICMP && f.l4 === 'icmp')
        || (protocol === IP_PROTO_TCP && f.l4 === 'tcp')
        || (protocol === IP_PROTO_UDP && f.l4 === 'udp'),
    };
  }

  private hasArp(): boolean {
    return this.link.kind === 'ethernet' || this.link.kind === 'cooked';
  }

  private parseEther(): FilterResult {
    if (this.link.kind !== 'ethernet') {
      const following = this.peek();
      if (following === 'broadcast') return failure(NOT_A_BROADCAST_LINK);
      if (following === 'multicast') return failure(MULTICAST_FILTERS_ONLY);
      if (following === 'src' || following === 'dst' || following === 'host') return failure(ETHERNET_ADDRESSES_ONLY);
    }
    if (this.peek() === 'proto') {
      this.next();
      const word = this.next();
      if (word === undefined || !/^(0[xX][0-9a-fA-F]+|[0-9]+)$/.test(word)) return syntaxError();
      const ethertype = Number(word);
      return { ok: true, predicate: (f) => f.etherType === ethertype };
    }
    let which: 'src' | 'dst' | 'host' = 'host';
    if (this.peek() === 'src' || this.peek() === 'dst' || this.peek() === 'host') {
      which = this.next() as 'src' | 'dst' | 'host';
    }
    const mac = this.next();
    if (mac === undefined || isKeyword(mac)) return syntaxError();
    if (!MAC_RE.test(mac)) {
      return failure(mac.includes(':') ? `bogus ethernet address ${mac}` : `unknown ether host: ${mac}`);
    }
    const m = mac.toLowerCase();
    if (which === 'src') return { ok: true, predicate: (f) => f.srcMac.toLowerCase() === m };
    if (which === 'dst') return { ok: true, predicate: (f) => f.dstMac.toLowerCase() === m };
    return { ok: true, predicate: (f) => f.srcMac.toLowerCase() === m || f.dstMac.toLowerCase() === m };
  }

  private parseHost(dir: 'src' | 'dst' | null): FilterResult {
    const value = this.next();
    if (value === undefined || isKeyword(value)) return syntaxError();
    return this.hostByName(value, dir);
  }

  private hostByName(value: string, dir: 'src' | 'dst' | null): FilterResult {
    if (value.includes(':')) {
      return { ok: true, predicate: (f) => f.srcIp === value || f.dstIp === value };
    }
    if (DOTTED_NUMBER.test(value)) {
      const number = networkNumberOf(value);
      if (number === null) return failure(`invalid IPv4 address '${value}'`);
      return { ok: true, predicate: netPredicate(dottedOf(number.value), maskValueOf(number.bits), dir) };
    }
    const address = this.names?.hostAddress(value) ?? null;
    if (address === null) return failure(`unknown host '${value}'`);
    return { ok: true, predicate: hostPredicate(address, dir) };
  }

  private parseNet(dir: 'src' | 'dst' | null): FilterResult {
    const value = this.next();
    if (value === undefined || isKeyword(value)) return syntaxError();
    const [addressText, lengthText] = value.split('/');
    const numeric = DOTTED_NUMBER.test(addressText);
    const named = numeric ? null : this.names?.networkNumber(addressText) ?? null;
    if (!numeric && named === null) return failure(`unknown network '${addressText}'`);
    const number = networkNumberOf(named ?? addressText);
    if (number === null) return failure(`invalid IPv4 address '${addressText}'`);
    let bits = number.bits;
    let maskValue = maskValueOf(bits);
    let shown = value;
    if (lengthText !== undefined) {
      if (!isInt(lengthText)) return syntaxError();
      bits = parseInt(lengthText, 10);
      if (bits > 32) return failure('mask length must be <= 32');
      maskValue = maskValueOf(bits);
    } else if (this.peek() === 'mask') {
      this.next();
      const maskText = this.next();
      if (maskText === undefined || isKeyword(maskText)) return syntaxError();
      if (!DOTTED_NUMBER.test(maskText)) return syntaxError();
      const maskNumber = networkNumberOf(maskText);
      if (maskNumber === null) return failure(`invalid IPv4 address '${maskText}'`);
      maskValue = maskNumber.value;
      shown = `${value} mask ${maskText}`;
    }
    const networkValue = number.value;
    if (((networkValue & ~maskValue) >>> 0) !== 0) {
      return failure(lengthText !== undefined
        ? `non-network bits set in "${addressText}/${bits}"`
        : `non-network bits set in "${shown}"`);
    }
    return { ok: true, predicate: netPredicate(dottedOf(networkValue), maskValue >>> 0, dir) };
  }

  private parsePort(dir: 'src' | 'dst' | null, protocol?: 'tcp' | 'udp'): FilterResult {
    const value = this.next();
    if (value === undefined || isKeyword(value)) return syntaxError();
    const port = this.portNumberOf(value, protocol);
    if (typeof port === 'string') return failure(port);
    if (dir === 'src') return { ok: true, predicate: (f) => f.srcPort === port };
    if (dir === 'dst') return { ok: true, predicate: (f) => f.dstPort === port };
    return { ok: true, predicate: (f) => f.srcPort === port || f.dstPort === port };
  }

  private portNumberOf(value: string, protocol?: 'tcp' | 'udp'): number | string {
    if (isInt(value)) {
      const n = parseInt(value, 10);
      return n > MAXIMUM_PORT ? `illegal port number ${n} > ${MAXIMUM_PORT}` : n;
    }
    const named = this.names?.servicePort(value, protocol) ?? null;
    return named === null ? `unknown port '${value}'` : named;
  }

  private parsePortrange(dir: 'src' | 'dst' | null, protocol?: 'tcp' | 'udp'): FilterResult {
    const value = this.next();
    if (value === undefined || isKeyword(value)) return syntaxError();
    const bounds = /^([^-]+)-([^-]+)$/.exec(value);
    if (!bounds) return failure(`unknown port in range '${value}'`);
    const first = this.portNumberOf(bounds[1], protocol);
    const second = this.portNumberOf(bounds[2], protocol);
    if (typeof first === 'string' && !isInt(bounds[1])) return failure(`unknown port in range '${value}'`);
    if (typeof second === 'string' && !isInt(bounds[2])) return failure(`unknown port in range '${value}'`);
    if (typeof first === 'string') return failure(first);
    if (typeof second === 'string') return failure(second);
    const lo = Math.min(first, second);
    const hi = Math.max(first, second);
    const inRange = (p: number | undefined) => p !== undefined && p >= lo && p <= hi;
    if (dir === 'src') return { ok: true, predicate: (f) => inRange(f.srcPort) };
    if (dir === 'dst') return { ok: true, predicate: (f) => inRange(f.dstPort) };
    return { ok: true, predicate: (f) => inRange(f.srcPort) || inRange(f.dstPort) };
  }

  private parseBareValue(token: string, dir: 'src' | 'dst' | null): FilterResult {
    if (isKeyword(token) || /[[\]&|=<>!]/.test(token)) return syntaxError();
    return this.hostByName(token, dir);
  }
}

function hostPredicate(ip: string, dir: 'src' | 'dst' | null): CapturePredicate {
  if (dir === 'src') return (f) => f.srcIp === ip || f.arpSenderIp === ip;
  if (dir === 'dst') return (f) => f.dstIp === ip || f.arpTargetIp === ip;
  return (f) =>
    f.srcIp === ip || f.dstIp === ip || f.arpSenderIp === ip || f.arpTargetIp === ip;
}

function ipv4Value(ip: string | undefined): number | null {
  if (!ip || !IPAddress.isValid(ip)) return null;
  return networkNumberOf(ip)?.value ?? null;
}

function netPredicate(network: string, mask: number, dir: 'src' | 'dst' | null): CapturePredicate {
  const net = ipv4Value(network)!;
  const matches = (ip?: string) => {
    const value = ipv4Value(ip);
    return value !== null && ((value & mask) >>> 0) === net;
  };
  if (dir === 'src') return (f) => matches(f.srcIp) || matches(f.arpSenderIp);
  if (dir === 'dst') return (f) => matches(f.dstIp) || matches(f.arpTargetIp);
  return (f) => matches(f.srcIp) || matches(f.dstIp) || matches(f.arpSenderIp) || matches(f.arpTargetIp);
}

const PCAP_PROTOCOL_NAMES: Readonly<Record<string, number>> = {
  igmp: 2, igrp: 9, pim: 103, vrrp: 112, sctp: 132, esp: IP_PROTO_ESP, ah: IP_PROTO_AH,
};

const KEYWORDS = new Set([
  ...Object.keys(PCAP_PROTOCOL_NAMES),
  'ip', 'ip6', 'arp', 'tcp', 'udp', 'icmp', 'icmp6', 'vlan', 'multicast', 'broadcast', 'geneve',
  'less', 'greater', 'proto', 'ether', 'host', 'net', 'port', 'portrange', 'mask',
  'and', 'or', 'not', '&&', '||', '!', '(', ')', 'src', 'dst',
]);

function isKeyword(token: string): boolean {
  return KEYWORDS.has(token);
}

function andConstant(left: boolean | undefined, right: boolean | undefined): boolean | undefined {
  if (left === false || right === false) return false;
  if (left === true && right === true) return true;
  return undefined;
}

function orConstant(left: boolean | undefined, right: boolean | undefined): boolean | undefined {
  if (left === true || right === true) return true;
  if (left === false && right === false) return false;
  return undefined;
}

function guardedAgainstRejection(predicate: CapturePredicate): CapturePredicate {
  return (frame) => {
    try {
      return predicate(frame);
    } catch (stop) {
      if (stop instanceof RejectPacket) return false;
      throw stop;
    }
  };
}

function linkLayerView(frame: CaptureFrame): CaptureFrame {
  return {
    ...frame, l3: 'other', l4: 'none', srcIp: undefined, dstIp: undefined, ipProtocol: undefined,
    srcPort: undefined, dstPort: undefined, icmpType: undefined, tcpFlags: undefined,
  };
}

export function compileFilter(tokens: string[], names?: FilterNames, link?: FilterLink): FilterResult {
  const result = new Parser(relexFilter(tokens.join(' ')), names, link).parse();
  if (!result.ok) return result;
  if (result.constant === false) return failure('expression rejects all packets');
  const predicate = result.predicate;
  return { ok: true, predicate: guardedAgainstRejection((f) => predicate(f.mplsStack === undefined ? f : linkLayerView(f))) };
}

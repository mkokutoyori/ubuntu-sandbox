import { printableByte } from './TcpdumpHex';
import { ipv6Text } from './TcpdumpTokens';
import { LongjmpTruncated, Truncated, signalLongjmp } from './TcpdumpTruncated';

export const ISAKMP_PORT = 500;
export const ISAKMP_PORT_NATT = 4500;
const ISAKMP_PORT_USER1 = 7500;
const ISAKMP_PORT_USER2 = 8500;

const HEADER_BYTES = 28;
const GENERIC_BYTES = 4;
const MAXIMUM_INITIATORS = 20;
const FLAG_E = 0x01;
const FLAG_C = 0x02;
const FLAG_I = 0x08;
const FLAG_V = 0x10;
const FLAG_R = 0x20;
const NP_NONE = 0;
const NP_SA = 1;
const NP_P = 2;
const NP_T = 3;
const NP_KE = 4;
const NP_ID = 5;
const NP_CERT = 6;
const NP_CR = 7;
const NP_HASH = 8;
const NP_SIG = 9;
const NP_NONCE = 10;
const NP_N = 11;
const NP_D = 12;
const NP_VID = 13;
const NP_V2E = 46;
const TRUNCATED = ' [|isakmp]';
const NATT_TRUNCATED = ' [|isakmp_rfc3948]';

const PROTOCOL_IDS: readonly (string | null)[] = [null, 'isakmp', 'ipsec-ah', 'ipsec-esp', 'ipcomp'];

const PAYLOAD_NAMES: readonly string[] = [
  'none', 'sa', 'p', 't', 'ke', 'id', 'cert', 'cr', 'hash',
  'sig', 'nonce', 'n', 'd', 'vid',
  'pay14', 'pay15', 'pay16', 'pay17', 'pay18',
  'pay19', 'pay20', 'pay21', 'pay22', 'pay23',
  'pay24', 'pay25', 'pay26', 'pay27', 'pay28',
  'pay29', 'pay30', 'pay31', 'pay32',
  'v2sa', 'v2ke', 'v2IDi', 'v2IDr', 'v2cert',
  'v2cr', 'v2auth', 'v2nonce', 'v2n', 'v2d',
  'v2vid', 'v2TSi', 'v2TSr', 'v2e', 'v2cp',
  'v2eap',
];

const EXCHANGE_NAMES: readonly (string | null)[] = [
  'none', 'base', 'ident', 'auth', 'agg', 'inf', null, null,
  null, null, null, null, null, null, null, null,
  null, null, null, null, null, null, null, null,
  null, null, null, null, null, null, null, null,
  'oakley-quick', 'oakley-newgroup',
  'ikev2_init', 'ikev2_auth', 'child_sa', 'inf2',
];

const V1_TRANSFORM_IDS: readonly (string | null)[] = [null, 'ike'];
const V2_TRANSFORM_TYPES: readonly (string | null)[] = [null, 'encr', 'prf', 'integ', 'dh', 'esn'];
const AH_IDS: readonly (string | null)[] = [null, '(reserved)', 'md5', 'sha', '1des', 'sha2-256', 'sha2-384', 'sha2-512'];
const PRF_IDS: readonly (string | null)[] = [null, 'hmac-md5', 'hmac-sha', 'hmac-tiger', 'aes128_xcbc'];
const INTEG_IDS: readonly (string | null)[] = [null, 'hmac-md5', 'hmac-sha', 'dec-mac', 'kpdk-md5', 'aes-xcbc'];
const ESN_IDS: readonly (string | null)[] = ['no-esn', 'esn'];
const DH_IDS: readonly (string | null)[] = [
  null, 'modp768', 'modp1024', 'EC2N 2^155', 'EC2N 2^185', 'modp1536', 'iana-grp06', 'iana-grp07', 'iana-grp08', 'iana-grp09',
  'iana-grp10', 'iana-grp11', 'iana-grp12', 'iana-grp13', 'modp2048', 'modp3072', 'modp4096', 'modp6144', 'modp8192',
];
const ESP_IDS: readonly (string | null)[] = [
  null, '1des-iv64', '1des', '3des', 'rc5', 'idea', 'cast', 'blowfish', '3idea', '1des-iv32', 'rc4', 'null', 'aes',
];
const IPCOMP_IDS: readonly (string | null)[] = [null, 'oui', 'deflate', 'lzs'];
const ID_TYPES: readonly string[] = ['IPv4', 'IPv4net', 'IPv6', 'IPv6net'];
const IPSEC_ID_TYPES: readonly (string | null)[] = [
  null, 'IPv4', 'FQDN', 'user FQDN', 'IPv4net', 'IPv6', 'IPv6net', 'IPv4range', 'IPv6range', 'ASN1 DN', 'ASN1 GN', 'keyid',
];
const CERT_TYPES: readonly string[] = ['none', 'pkcs7', 'pgp', 'dns', 'x509sign', 'x509ke', 'kerberos', 'crl', 'arl', 'spki', 'x509attr'];
const AUTH_METHODS: readonly string[] = ['invalid', 'rsasig', 'shared-secret', 'dsssig'];
const NOTIFY_ERRORS: readonly (string | null)[] = [
  null, 'INVALID-PAYLOAD-TYPE', 'DOI-NOT-SUPPORTED', 'SITUATION-NOT-SUPPORTED', 'INVALID-COOKIE', 'INVALID-MAJOR-VERSION',
  'INVALID-MINOR-VERSION', 'INVALID-EXCHANGE-TYPE', 'INVALID-FLAGS', 'INVALID-MESSAGE-ID', 'INVALID-PROTOCOL-ID', 'INVALID-SPI',
  'INVALID-TRANSFORM-ID', 'ATTRIBUTES-NOT-SUPPORTED', 'NO-PROPOSAL-CHOSEN', 'BAD-PROPOSAL-SYNTAX', 'PAYLOAD-MALFORMED',
  'INVALID-KEY-INFORMATION', 'INVALID-ID-INFORMATION', 'INVALID-CERT-ENCODING', 'INVALID-CERTIFICATE', 'CERT-TYPE-UNSUPPORTED',
  'INVALID-CERT-AUTHORITY', 'INVALID-HASH-INFORMATION', 'AUTHENTICATION-FAILED', 'INVALID-SIGNATURE', 'ADDRESS-NOTIFICATION',
  'NOTIFY-SA-LIFETIME', 'CERTIFICATE-UNAVAILABLE', 'UNSUPPORTED-EXCHANGE-TYPE', 'UNEQUAL-PAYLOAD-LENGTHS',
];
const IPSEC_NOTIFY_ERRORS: readonly string[] = ['RESERVED'];
const NOTIFY_STATUSES: readonly string[] = ['CONNECTED'];
const IPSEC_NOTIFY_STATUSES: readonly string[] = ['RESPONDER-LIFETIME', 'REPLAY-STATUS', 'INITIAL-CONTACT'];
const IPSECDOI_NTYPE_RESPONDER_LIFETIME = 24576;
const IPSECDOI_NTYPE_REPLAY_STATUS = 24577;

interface AttributeMap { type: string | null; count: number; values: readonly (string | null)[] }

const NO_VALUES: readonly (string | null)[] = [null];
const attribute = (type: string | null, count = 0, values: readonly (string | null)[] = NO_VALUES): AttributeMap => ({ type, count, values });
const SA_LIFE_TYPES: readonly (string | null)[] = [null, 'sec', 'kb'];
const IPSEC_ATTRIBUTES: readonly AttributeMap[] = [
  attribute(null),
  attribute('lifetype', 3, SA_LIFE_TYPES),
  attribute('life'),
  attribute('group desc', 18, DH_IDS),
  attribute('enc mode', 3, [null, 'tunnel', 'transport']),
  attribute('auth', 5, [null, 'hmac-md5', 'hmac-sha1', '1des-mac', 'keyed']),
  attribute('keylen'),
  attribute('rounds'),
  attribute('dictsize'),
  attribute('privalg'),
];
const ENCRYPTION_ATTRIBUTES: readonly AttributeMap[] = [
  ...new Array<AttributeMap>(14).fill(attribute(null)),
  attribute('keylen', 14),
];
const OAKLEY_ATTRIBUTES: readonly AttributeMap[] = [
  attribute(null),
  attribute('enc', 8, [null, '1des', 'idea', 'blowfish', 'rc5', '3des', 'cast', 'aes']),
  attribute('hash', 7, [null, 'md5', 'sha1', 'tiger', 'sha2-256', 'sha2-384', 'sha2-512']),
  attribute('auth', 6, [null, 'preshared', 'dss', 'rsa sig', 'rsa enc', 'rsa enc revised']),
  attribute('group desc', 18, DH_IDS),
  attribute('group type', 4, [null, 'MODP', 'ECP', 'EC2N']),
  attribute('group prime'),
  attribute('group gen1'),
  attribute('group gen2'),
  attribute('group curve A'),
  attribute('group curve B'),
  attribute('lifetype', 3, SA_LIFE_TYPES),
  attribute('lifeduration'),
  attribute('prf'),
  attribute('keylen'),
  attribute('field'),
  attribute('order'),
];

const V2_NOTIFY_NAMES: ReadonlyMap<number, { name: string; spi: boolean; data?: boolean }> = new Map([
  [1, { name: 'unsupported_critical_payload', spi: false }],
  [4, { name: 'invalid_ike_spi', spi: true }],
  [5, { name: 'invalid_major_version', spi: false }],
  [7, { name: 'invalid_syntax', spi: true }],
  [9, { name: 'invalid_message_id', spi: true }],
  [11, { name: 'invalid_spi', spi: true }],
  [14, { name: 'no_protocol_chosen', spi: true }],
  [17, { name: 'invalid_ke_payload', spi: true }],
  [24, { name: 'authentication_failed', spi: true }],
  [34, { name: 'single_pair_required', spi: true }],
  [35, { name: 'no_additional_sas', spi: false }],
  [36, { name: 'internal_address_failure', spi: false }],
  [37, { name: 'failed:cp_required', spi: false }],
  [39, { name: 'invalid_selectors', spi: false }],
  [16384, { name: 'initial_contact', spi: false }],
  [16385, { name: 'set_window_size', spi: false }],
  [16386, { name: 'additional_ts_possible', spi: false }],
  [16387, { name: 'ipcomp_supported', spi: false }],
  [16388, { name: 'nat_detection_source_ip', spi: true }],
  [16389, { name: 'nat_detection_destination_ip', spi: true }],
  [16390, { name: 'cookie', spi: true, data: true }],
  [16391, { name: 'use_transport_mode', spi: false }],
  [16392, { name: 'http_cert_lookup_supported', spi: false }],
  [16393, { name: 'rekey_sa', spi: true }],
  [16394, { name: 'tfc_padding_not_supported', spi: false }],
  [16395, { name: 'non_first_fragment_also', spi: false }],
]);

interface CookieEntry { initiator: string; version: 0 | 4 | 6; initiatorAddress: string; responderAddress: string }

export class IsakmpCookies {
  private readonly entries: CookieEntry[] = Array.from({ length: MAXIMUM_INITIATORS }, () => ({
    initiator: '0000000000000000', version: 0 as const, initiatorAddress: '', responderAddress: '',
  }));
  private next = 0;

  find(initiator: string): number {
    return this.entries.findIndex((entry) => entry.initiator === initiator);
  }

  record(initiator: string, version: 4 | 6, source: string, destination: string): void {
    if (this.find(initiator) >= 0) return;
    this.entries[this.next] = { initiator, version, initiatorAddress: source, responderAddress: destination };
    this.next = (this.next + 1) % MAXIMUM_INITIATORS;
  }

  isInitiator(index: number, version: 4 | 6, source: string): boolean {
    const entry = this.entries[index];
    return entry.version === version && entry.initiatorAddress === source;
  }

  isResponder(index: number, version: 4 | 6, source: string): boolean {
    const entry = this.entries[index];
    return entry.version === version && entry.responderAddress === source;
  }
}

export interface IsakmpContext {
  verbose: number;
  numeric: boolean;
  cookies: IsakmpCookies;
  ipVersion: 4 | 6;
  source: string;
  destination: string;
  host(address: string): string;
  protocolName(number: number): string | null;
}

export function isIsakmpPort(port: number): boolean {
  return port === ISAKMP_PORT || port === ISAKMP_PORT_USER1 || port === ISAKMP_PORT_USER2;
}

export function isIsakmpNattPort(port: number): boolean {
  return port === ISAKMP_PORT_NATT;
}

function lookup(table: readonly (string | null)[], index: number): string {
  const value = index < table.length ? table[index] : null;
  return value ?? `#${index}`;
}

function payloadName(index: number): string {
  return lookup(PAYLOAD_NAMES, index);
}

class Printer {
  out = '';

  constructor(private readonly bytes: readonly number[], private readonly context: IsakmpContext) {}

  private get end(): number {
    return this.bytes.length;
  }

  private emit(text: string): void {
    this.out += text;
  }

  private u8(at: number): number {
    if (at < 0 || at >= this.bytes.length) throw new LongjmpTruncated();
    return this.bytes[at];
  }

  private u16(at: number): number {
    return (this.u8(at) << 8) | this.u8(at + 1);
  }

  private u32(at: number): number {
    return ((this.u8(at) << 24) | (this.u8(at + 1) << 16) | (this.u8(at + 2) << 8) | this.u8(at + 3)) >>> 0;
  }

  private fits(at: number, length: number): boolean {
    return length === 0 || (at >= 0 && at + length <= this.end);
  }

  private hex(at: number, length: number): void {
    for (let i = 0; i < length; i++) this.emit(this.bytes[at + i].toString(16).padStart(2, '0'));
  }

  private raw(at: number, length: number): boolean {
    if (!this.fits(at, length)) return false;
    this.hex(at, length);
    return true;
  }

  private someData(at: number, ep: number): boolean {
    let end = ep - 20;
    let tail = 20;
    let length = ep - at;
    if (length < 0 || length > 10) length = 10;
    if (end < at + length) {
      end = at + length;
      tail = ep - end;
    }
    this.emit(' data=(');
    if (!this.raw(at, length)) return false;
    this.emit('...');
    if (tail !== 0 && !this.raw(end, tail)) return false;
    this.emit(')');
    return true;
  }

  private attributeLength(at: number): number {
    return (this.u8(at) & 0x80) !== 0 ? 4 : 4 + this.u16(at + 2);
  }

  private attributeMapPrint(at: number, ep2: number, map: readonly AttributeMap[] | null): number | null {
    const total = this.attributeLength(at);
    if (ep2 < at + total) {
      this.emit('[|attr]');
      return ep2 + 1;
    }
    this.emit('(');
    const type = this.u16(at) & 0x7fff;
    const known = map !== null && type < map.length && map[type].type !== null;
    this.emit(known ? `type=${map![type].type} ` : `type=#${type} `);
    if ((this.u8(at) & 0x80) !== 0) {
      this.emit('value=');
      if (map === null) this.u8(at + 2);
      const value = map === null ? 0 : this.u16(at + 2);
      const named = map !== null && type < map.length && value < map[type].count ? map[type].values[value] : null;
      if (named) {
        this.emit(named);
      } else if (!this.raw(at + 2, 2)) {
        this.emit(')');
        return null;
      }
    } else {
      this.emit(`len=${total - 4} value=`);
      if (!this.raw(at + 4, total - 4)) {
        this.emit(')');
        return null;
      }
    }
    this.emit(')');
    return at + total;
  }

  private attributePrint(at: number, ep2: number): number | null {
    return this.attributeMapPrint(at, ep2, null);
  }

  private trunc(payload: number): null {
    this.emit(` [|${payloadName(payload)}]`);
    return null;
  }

  private v1Subpayloads(np: number, extAt: number, ep: number, phase: number, doi: number, proto: number, depth: number): number | null {
    let cp = extAt;
    let ext = extAt;
    let next = np;
    while (next !== NP_NONE) {
      if (!this.fits(ext, GENERIC_BYTES)) return this.trunc(next);
      const itemLength = this.u16(ext + 2);
      if (!this.fits(ext, itemLength)) return this.trunc(next);
      depth++;
      this.emit(`\n${'    '.repeat(depth)}(`);
      const result = this.subpayload(next, ext, ep, phase, doi, proto, depth, false);
      this.emit(')');
      depth--;
      if (result === null) return null;
      cp = result;
      next = this.u8(ext);
      ext = cp;
    }
    return cp;
  }

  private v2Subpayloads(np: number, extAt: number, ep: number, phase: number, doi: number, proto: number, depth: number): number | null {
    let cp = extAt;
    let ext = extAt;
    let next = np;
    while (next !== NP_NONE) {
      if (!this.fits(ext, GENERIC_BYTES)) return this.trunc(next);
      if (!this.fits(ext, this.u16(ext + 2))) return this.trunc(next);
      depth++;
      this.emit(`\n${'    '.repeat(depth)}(`);
      const result = this.subpayload(next, ext, ep, phase, doi, proto, depth, true);
      this.emit(')');
      depth--;
      if (result === null) return null;
      cp = result;
      next = this.u8(ext);
      ext = cp;
    }
    return cp;
  }

  private subpayload(np: number, ext: number, ep: number, phase: number, doi: number, proto: number, depth: number, v2: boolean): number | null {
    if (!this.fits(ext, GENERIC_BYTES)) {
      this.emit(TRUNCATED);
      return null;
    }
    const itemLength = this.u16(ext + 2);
    if (itemLength <= 4) return null;
    if (v2 && np === NP_V2E) return this.v2Encrypted(np, ext, itemLength);
    const handled = this.dispatch(np, ext, itemLength, ep, phase, doi, proto, depth);
    if (handled !== undefined) return handled;
    this.emit(payloadName(np));
    return ext + itemLength;
  }

  private dispatch(np: number, ext: number, itemLength: number, ep: number, phase: number, doi: number, proto: number, depth: number): number | null | undefined {
    switch (np) {
      case NP_SA: return this.v1Sa(ext, ep, phase, proto, depth);
      case NP_P: return this.v1Proposal(ext, ep, phase, doi, depth);
      case NP_T: return this.v1Transform(ext, itemLength, ep, proto);
      case NP_KE: return this.v1Keyed(NP_KE, ext, itemLength);
      case NP_ID: return this.v1Identification(ext, itemLength, phase);
      case NP_CERT: return this.v1Certificate(NP_CERT, ext, itemLength);
      case NP_CR: return this.v1Certificate(NP_CR, ext, itemLength);
      case NP_HASH: return this.v1Keyed(NP_HASH, ext, itemLength);
      case NP_SIG: return this.v1Keyed(NP_SIG, ext, itemLength);
      case NP_NONCE: return this.v1Nonce(ext, itemLength, ep);
      case NP_N: return this.v1Notification(ext, itemLength, ep);
      case NP_D: return this.v1Delete(ext);
      case NP_VID: return this.v1Keyed(NP_VID, ext, itemLength);
      case 33: return this.v2SecurityAssociation(np, ext, ep, depth);
      case 34: return this.v2KeyExchange(np, ext, itemLength);
      case 35:
      case 36: return this.v2Identification(np, ext, itemLength);
      case 37:
      case 38:
      case 42:
      case 44:
      case 45:
      case 47:
      case 48: return this.v2Generic(np, ext, itemLength);
      case 39: return this.v2Authentication(np, ext, itemLength, ep);
      case 40: return this.v2Nonce(np, ext, itemLength, ep);
      case 41: return this.v2Notification(ext, itemLength, ep);
      case 43: return this.v2VendorId(np, ext, itemLength);
      default: return undefined;
    }
  }

  private v1Sa(ext: number, ep: number, phase: number, proto: number, depth: number): number | null {
    this.emit(`${payloadName(NP_SA)}:`);
    if (!this.fits(ext, 12)) return this.trunc(NP_SA);
    const doi = this.u32(ext + 4);
    const situation = this.u32(ext + 8);
    if (doi !== 1) {
      this.emit(` doi=${doi}`);
      this.emit(` situation=${situation}`);
      return ext + 12;
    }
    this.emit(' doi=ipsec');
    this.emit(' situation=');
    let count = 0;
    if ((situation & 0x01) !== 0) {
      this.emit('identity');
      count++;
    }
    if ((situation & 0x02) !== 0) {
      this.emit(`${count ? '+' : ''}secrecy`);
      count++;
    }
    if ((situation & 0x04) !== 0) this.emit(`${count ? '+' : ''}integrity`);
    let next = ext + 12;
    if (situation !== 0x01) {
      this.emit(` ident=${this.u32(ext + 4)}`);
      next += 4;
    }
    if (!this.fits(next, GENERIC_BYTES)) return this.trunc(NP_SA);
    return this.v1Subpayloads(NP_P, next, ep, phase, doi, proto, depth);
  }

  private v1Proposal(ext: number, ep: number, phase: number, doi: number, depth: number): number | null {
    this.emit(`${payloadName(NP_P)}:`);
    if (!this.fits(ext, 8)) return this.trunc(NP_P);
    this.emit(` #${this.u8(ext + 4)} protoid=${lookup(PROTOCOL_IDS, this.u8(ext + 5))} transform=${this.u8(ext + 7)}`);
    const spiSize = this.u8(ext + 6);
    if (spiSize) {
      this.emit(' spi=');
      if (!this.raw(ext + 8, spiSize)) return this.trunc(NP_P);
    }
    const next = ext + 8 + spiSize;
    if (!this.fits(next, GENERIC_BYTES)) return this.trunc(NP_P);
    return this.v1Subpayloads(NP_T, next, ep, phase, doi, this.u8(ext + 5), depth);
  }

  private v1Transform(ext: number, itemLength: number, ep: number, proto: number): number | null {
    this.emit(`${payloadName(NP_T)}:`);
    if (!this.fits(ext, 8)) return this.trunc(NP_T);
    let idText: string | null;
    let map: readonly AttributeMap[] | null;
    const id = this.u8(ext + 5);
    switch (proto) {
      case 1: idText = lookup(V1_TRANSFORM_IDS, id); map = OAKLEY_ATTRIBUTES; break;
      case 2: idText = lookup(AH_IDS, id); map = IPSEC_ATTRIBUTES; break;
      case 3: idText = lookup(ESP_IDS, id); map = IPSEC_ATTRIBUTES; break;
      case 4: idText = lookup(IPCOMP_IDS, id); map = IPSEC_ATTRIBUTES; break;
      default: idText = null; map = null; break;
    }
    this.emit(idText ? ` #${this.u8(ext + 4)} id=${idText} ` : ` #${this.u8(ext + 4)} id=${id} `);
    return this.attributeLoop(ext, itemLength, ep, map, NP_T);
  }

  private attributeLoop(ext: number, itemLength: number, ep: number, map: readonly AttributeMap[] | null, payload: number): number | null {
    let cp = ext + 8;
    const ep2 = ext + itemLength;
    while (cp < ep && cp < ep2) {
      const next = map ? this.attributeMapPrint(cp, ep2, map) : this.attributePrint(cp, ep2);
      if (next === null) return this.trunc(payload);
      cp = next;
    }
    if (ep < ep2) this.emit('...');
    return cp;
  }

  private v1Keyed(payload: number, ext: number, itemLength: number): number | null {
    this.emit(`${payloadName(payload)}:`);
    if (!this.fits(ext, GENERIC_BYTES)) return this.trunc(payload);
    this.emit(payload === NP_KE ? ` key len=${itemLength - 4}` : ` len=${itemLength - 4}`);
    if (this.context.verbose > 2 && 4 < itemLength) {
      this.emit(' ');
      if (!this.raw(ext + 4, itemLength - 4)) return this.trunc(payload);
    }
    return ext + itemLength;
  }

  private v1Identification(ext: number, itemLength: number, phase: number): number | null {
    this.emit(`${payloadName(NP_ID)}:`);
    if (!this.fits(ext, 8)) return this.trunc(NP_ID);
    let data: number | null = null;
    let length = 0;
    if (8 < itemLength) {
      data = ext + 8;
      length = itemLength - 8;
    }
    if (phase !== 1 && phase !== 2) {
      this.emit(` idtype=${lookup(ID_TYPES, this.u8(ext + 4))}`);
      this.emit(` doi_data=${this.u32(ext + 4) & 0xffffff}`);
    } else {
      const type = this.u8(ext + 4);
      this.emit(` idtype=${lookup(IPSEC_ID_TYPES, type)}`);
      const protocolId = this.u8(ext + 5);
      const name = !this.context.numeric && protocolId ? this.context.protocolName(protocolId) : null;
      this.emit(name ? ` protoid=${name}` : ` protoid=${protocolId}`);
      this.emit(` port=${this.u16(ext + 6)}`);
      if (length === 0) return ext + itemLength;
      if (data === null || !this.fits(data, length)) return this.trunc(NP_ID);
      length = this.identificationData(type, data, length);
    }
    if (data !== null && length) {
      this.emit(` len=${length}`);
      if (this.context.verbose > 2) {
        this.emit(' ');
        if (!this.raw(data, length)) return this.trunc(NP_ID);
      }
    }
    return ext + itemLength;
  }

  private address4(at: number): string {
    return this.context.host(`${this.bytes[at]}.${this.bytes[at + 1]}.${this.bytes[at + 2]}.${this.bytes[at + 3]}`);
  }

  private address6(at: number): string {
    return this.context.host(ipv6Text(this.bytes, at));
  }

  private identificationData(type: number, data: number, length: number): number {
    switch (type) {
      case 1:
        this.emit(length < 4 ? ` len=${length} [bad: < 4]` : ` len=${length} ${this.address4(data)}`);
        return 0;
      case 2:
      case 3: {
        this.emit(` len=${length} `);
        for (let i = 0; i < length; i++) this.emit(printableByte(this.bytes[data + i]));
        return 0;
      }
      case 4:
        if (length < 8) this.emit(` len=${length} [bad: < 8]`);
        else this.emit(` len=${length} ${this.address4(data)}/${this.bytes[data + 4]}.${this.bytes[data + 5]}.${this.bytes[data + 6]}.${this.bytes[data + 7]}`);
        return 0;
      case 5:
        this.emit(length < 16 ? ` len=${length} [bad: < 16]` : ` len=${length} ${this.address6(data)}`);
        return 0;
      case 6:
        if (length < 32) {
          this.emit(` len=${length} [bad: < 32]`);
        } else {
          let mask = '';
          for (let i = 0; i < 16; i++) mask += this.u8(data + 16 + i).toString(16).padStart(2, '0');
          this.emit(` len=${length} ${this.address6(data)}/0x${mask}`);
        }
        return 0;
      case 7:
        this.emit(length < 8 ? ` len=${length} [bad: < 8]` : ` len=${length} ${this.address4(data)}-${this.address4(data + 4)}`);
        return 0;
      case 8:
        this.emit(length < 32 ? ` len=${length} [bad: < 32]` : ` len=${length} ${this.address6(data)}-${this.address6(data + 16)}`);
        return 0;
      default:
        return length;
    }
  }

  private v1Certificate(payload: number, ext: number, itemLength: number): number | null {
    this.emit(`${payloadName(payload)}:`);
    if (!this.fits(ext, 6)) return this.trunc(payload);
    this.emit(` len=${itemLength - 4}`);
    this.emit(` type=${lookup(CERT_TYPES, this.u8(ext + 4))}`);
    if (this.context.verbose > 2 && 4 < itemLength) {
      this.emit(' ');
      if (!this.raw(ext + 4, itemLength - 4)) return this.trunc(payload);
    }
    return ext + itemLength;
  }

  private v1Nonce(ext: number, itemLength: number, ep: number): number | null {
    this.emit(`${payloadName(NP_NONCE)}:`);
    if (!this.fits(ext, GENERIC_BYTES)) return this.trunc(NP_NONCE);
    this.emit(` n len=${itemLength - 4}`);
    if (itemLength > 4) {
      if (this.context.verbose > 2) {
        this.emit(' ');
        if (!this.raw(ext + 4, itemLength - 4)) return this.trunc(NP_NONCE);
      } else if (this.context.verbose > 1) {
        this.emit(' ');
        if (!this.someData(ext + 4, ep)) return this.trunc(NP_NONCE);
      }
    }
    return ext + itemLength;
  }

  private notifyTypeText(type: number, ipsec: boolean): string {
    if (type < 8192) return lookup(NOTIFY_ERRORS, type);
    if (type < 16384) return ipsec ? lookup(IPSEC_NOTIFY_ERRORS, type - 8192) : `#${type}`;
    if (type < 24576) return lookup(NOTIFY_STATUSES, type - 16384);
    if (type < 32768 && ipsec) return lookup(IPSEC_NOTIFY_STATUSES, type - 24576);
    return `#${type}`;
  }

  private v1Notification(ext: number, itemLength: number, ep: number): number | null {
    this.emit(`${payloadName(NP_N)}:`);
    if (!this.fits(ext, 12)) return this.trunc(NP_N);
    const doi = this.u32(ext + 4);
    const proto = this.u8(ext + 8);
    if (doi !== 1) {
      this.emit(` doi=${doi}`);
      this.emit(` proto=${proto}`);
      this.emit(` type=${this.notifyTypeText(this.u16(ext + 10), false)}`);
      const spiSize = this.u8(ext + 9);
      if (spiSize) {
        this.emit(' spi=');
        if (!this.raw(ext + 12, spiSize)) return this.trunc(NP_N);
      }
      return ext + 12 + spiSize;
    }
    this.emit(' doi=ipsec');
    this.emit(` proto=${lookup(PROTOCOL_IDS, proto)}`);
    const type = this.u16(ext + 10);
    this.emit(` type=${this.notifyTypeText(type, true)}`);
    const spiSize = this.u8(ext + 9);
    if (spiSize) {
      this.emit(' spi=');
      if (!this.raw(ext + 12, spiSize)) return this.trunc(NP_N);
    }
    let cp = ext + 12 + spiSize;
    const ep2 = ext + itemLength;
    if (cp < ep) {
      if (type === IPSECDOI_NTYPE_RESPONDER_LIFETIME) {
        this.emit(' attrs=(');
        while (cp < ep && cp < ep2) {
          const next = this.attributeMapPrint(cp, ep2, OAKLEY_ATTRIBUTES);
          if (next === null) {
            this.emit(')');
            return this.trunc(NP_N);
          }
          cp = next;
        }
        this.emit(')');
      } else if (type === IPSECDOI_NTYPE_REPLAY_STATUS) {
        this.emit(' status=(');
        this.emit(`replay detection ${this.u32(cp) ? 'en' : 'dis'}abled`);
        this.emit(')');
      } else if (this.context.verbose > 3) {
        this.emit(' data=(');
        if (!this.raw(cp, ep - cp)) return this.trunc(NP_N);
        this.emit(')');
      } else if (!this.someData(cp, ep)) {
        return this.trunc(NP_N);
      }
    }
    return ext + itemLength;
  }

  private v1Delete(ext: number): number | null {
    this.emit(`${payloadName(NP_D)}:`);
    if (!this.fits(ext, 12)) return this.trunc(NP_D);
    const doi = this.u32(ext + 4);
    const proto = this.u8(ext + 8);
    if (doi !== 1) {
      this.emit(` doi=${doi}`);
      this.emit(` proto=${proto}`);
    } else {
      this.emit(' doi=ipsec');
      this.emit(` proto=${lookup(PROTOCOL_IDS, proto)}`);
    }
    const spiSize = this.u8(ext + 9);
    this.emit(` spilen=${spiSize}`);
    const count = this.u16(ext + 10);
    this.emit(` nspi=${count}`);
    this.emit(' spi=');
    let q = ext + 12;
    for (let i = 0; i < count; i++) {
      if (i !== 0) this.emit(',');
      if (!this.raw(q, spiSize)) return this.trunc(NP_D);
      q += spiSize;
    }
    return q;
  }

  private payloadHeader(name: string, ext: number): void {
    this.emit(`${name}${(this.u8(ext + 1) & 0x80) !== 0 ? '[C]' : ''}:`);
  }

  private v2Generic(payload: number, ext: number, itemLength: number): number | null {
    if (!this.fits(ext, GENERIC_BYTES)) return this.trunc(payload);
    this.payloadHeader(payloadName(payload), ext);
    this.emit(` len=${itemLength - 4}`);
    if (this.context.verbose > 2 && 4 < itemLength) {
      this.emit(' ');
      if (!this.raw(ext + 4, itemLength - 4)) return this.trunc(payload);
    }
    return ext + itemLength;
  }

  private v2Transform(count: number, ext: number, itemLength: number, ep: number): number | null {
    if (!this.fits(ext, 8)) return this.trunc(NP_T);
    this.payloadHeader(payloadName(NP_T), ext);
    const id = this.u16(ext + 6);
    const type = this.u8(ext + 4);
    let map: readonly AttributeMap[] | null = null;
    let idText: string | null;
    switch (type) {
      case 1: idText = lookup(ESP_IDS, id); map = ENCRYPTION_ATTRIBUTES; break;
      case 2: idText = lookup(PRF_IDS, id); break;
      case 3: idText = lookup(INTEG_IDS, id); break;
      case 4: idText = lookup(DH_IDS, id); break;
      case 5: idText = lookup(ESN_IDS, id); break;
      default: idText = null; break;
    }
    this.emit(` #${count} type=${lookup(V2_TRANSFORM_TYPES, type)} id=${idText ?? id} `);
    return this.attributeLoop(ext, itemLength, ep, map, NP_T);
  }

  private v2Proposal(ext: number, proposalLength: number, ep: number, depth: number): number | null {
    if (!this.fits(ext, 8)) return this.trunc(NP_P);
    this.payloadHeader(payloadName(NP_P), ext);
    let remaining = proposalLength - 4;
    this.emit(` #${this.u8(ext + 4)} protoid=${lookup(PROTOCOL_IDS, this.u8(ext + 5))} transform=${this.u8(ext + 7)} len=${proposalLength}`);
    let cp = ext + 8;
    const spiSize = this.u8(ext + 6);
    const tooLong = (): number => {
      cp += remaining;
      this.emit(` [|${payloadName(NP_P)}]`);
      return cp;
    };
    if (spiSize) {
      if (remaining < spiSize) return tooLong();
      this.emit(' spi=');
      if (!this.raw(cp, spiSize)) return this.trunc(NP_P);
      cp += spiSize;
      remaining -= spiSize;
    }
    let count = 0;
    let cursor = ext;
    for (let np = NP_T; np !== NP_NONE; np = this.u8(cursor)) {
      count++;
      cursor = cp;
      if (remaining < GENERIC_BYTES) return tooLong();
      if (!this.fits(cursor, GENERIC_BYTES)) return this.trunc(NP_P);
      const itemLength = this.u16(cursor + 2);
      if (itemLength <= 4) return this.trunc(NP_P);
      if (remaining < itemLength) return tooLong();
      if (!this.fits(cp, itemLength)) return this.trunc(NP_P);
      depth++;
      this.emit(`\n${'    '.repeat(depth)}(`);
      if (np === NP_T) {
        const result = this.v2Transform(count, cursor, itemLength, ep);
        if (result === null) return null;
        cp = result;
      } else {
        this.emit(payloadName(np));
        cp += itemLength;
      }
      this.emit(')');
      depth--;
      remaining -= itemLength;
    }
    return cp;
  }

  private v2SecurityAssociation(tpay: number, ext1: number, ep: number, depth: number): number | null {
    if (!this.fits(ext1, GENERIC_BYTES)) return this.trunc(tpay);
    this.payloadHeader('sa', ext1);
    let remaining = this.u16(ext1 + 2) - 4;
    this.emit(` len=${remaining}`);
    let cp = ext1 + 4;
    let count = 0;
    let cursor = ext1;
    for (let np = NP_P; np !== NP_NONE; np = this.u8(cursor)) {
      count++;
      cursor = cp;
      if (remaining < GENERIC_BYTES) {
        cp += remaining;
        this.emit(` [|${payloadName(tpay)}]`);
        return cp;
      }
      if (!this.fits(cursor, GENERIC_BYTES)) return this.trunc(tpay);
      const itemLength = this.u16(cursor + 2);
      if (itemLength <= 4) return this.trunc(tpay);
      if (remaining < itemLength) {
        cp += remaining;
        this.emit(` [|${payloadName(tpay)}]`);
        return cp;
      }
      if (!this.fits(cp, itemLength)) return this.trunc(tpay);
      depth++;
      this.emit(`\n${'    '.repeat(depth)}(`);
      if (np === NP_P) {
        const result = this.v2Proposal(cursor, itemLength, ep, depth);
        if (result === null) return null;
        cp = result;
      } else {
        this.emit(payloadName(np));
        cp += itemLength;
      }
      this.emit(')');
      depth--;
      remaining -= itemLength;
    }
    return cp;
  }

  private v2KeyExchange(tpay: number, ext: number, itemLength: number): number | null {
    if (!this.fits(ext, 8)) return this.trunc(tpay);
    this.payloadHeader(payloadName(tpay), ext);
    if (itemLength < 8) {
      this.emit(` len=${itemLength} < 8`);
      return ext + itemLength;
    }
    this.emit(` len=${itemLength - 8} group=${lookup(DH_IDS, this.u16(ext + 4))}`);
    if (this.context.verbose > 2 && 8 < itemLength) {
      this.emit(' ');
      if (!this.raw(ext + 8, itemLength - 8)) return this.trunc(tpay);
    }
    return ext + itemLength;
  }

  private v2Identification(tpay: number, ext: number, itemLength: number): number | null {
    if (!this.fits(ext, 8)) return this.trunc(tpay);
    this.payloadHeader(payloadName(tpay), ext);
    this.emit(` len=${itemLength - 4}`);
    if (this.context.verbose > 2 && 4 < itemLength) {
      this.emit(' ');
      if (!this.raw(ext + 4, itemLength - 4)) return this.trunc(tpay);
    }
    const dataLength = (itemLength - 8) >>> 0;
    const data = ext + 8;
    let ascii = false;
    let hex = false;
    switch (this.u8(ext + 4)) {
      case 1: this.emit(' ipv4:'); hex = true; break;
      case 2: this.emit(' fqdn:'); ascii = true; break;
      case 3: this.emit(' rfc822:'); ascii = true; break;
      case 5: this.emit(' ipv6:'); hex = true; break;
      case 9: this.emit(' dn:'); hex = true; break;
      case 10: this.emit(' gn:'); hex = true; break;
      case 11: this.emit(' keyid:'); hex = true; break;
      default: break;
    }
    if (ascii) {
      if (!this.fits(data, dataLength)) return this.trunc(tpay);
      for (let i = 0; i < dataLength; i++) {
        const c = this.u8(data + i);
        this.emit(c >= 0x20 && c <= 0x7e ? String.fromCharCode(c) : '.');
      }
    }
    if (hex && !this.raw(data, dataLength)) return this.trunc(tpay);
    return ext + itemLength;
  }

  private v2Authentication(tpay: number, ext: number, itemLength: number, ep: number): number | null {
    if (!this.fits(ext, 8)) return this.trunc(tpay);
    this.payloadHeader(payloadName(tpay), ext);
    this.emit(` len=${itemLength - 4} method=${lookup(AUTH_METHODS, this.u8(ext + 4))}`);
    if (itemLength > 4) {
      const authenticationData = ext + 8;
      if (this.context.verbose > 1) {
        this.emit(' authdata=(');
        if (!this.raw(authenticationData, (itemLength - 8) >>> 0)) return this.trunc(tpay);
        this.emit(') ');
      } else if (this.context.verbose && !this.someData(authenticationData, ep)) {
        return this.trunc(tpay);
      }
    }
    return ext + itemLength;
  }

  private v2Nonce(tpay: number, ext: number, itemLength: number, ep: number): number | null {
    if (!this.fits(ext, GENERIC_BYTES)) return this.trunc(tpay);
    this.payloadHeader('nonce', ext);
    this.emit(` len=${itemLength - 4}`);
    if (this.context.verbose > 1 && 4 < itemLength) {
      this.emit(' nonce=(');
      if (!this.raw(ext + 4, itemLength - 4)) return this.trunc(tpay);
      this.emit(') ');
    } else if (this.context.verbose && 4 < itemLength && !this.someData(ext + 4, ep)) {
      return this.trunc(tpay);
    }
    return ext + itemLength;
  }

  private v2Notification(ext: number, itemLength: number, ep: number): number | null {
    if (!this.fits(ext, 8)) return this.trunc(NP_N);
    this.payloadHeader(payloadName(NP_N), ext);
    this.emit(` prot_id=${lookup(PROTOCOL_IDS, this.u8(ext + 4))}`);
    const type = this.u16(ext + 6);
    const known = V2_NOTIFY_NAMES.get(type);
    let showSpi: boolean;
    let name: string;
    if (known) {
      showSpi = known.spi;
      name = known.name;
    } else {
      showSpi = true;
      if (type < 8192) name = 'error';
      else if (type < 16384) name = 'private-error';
      else if (type < 40960) name = 'status';
      else name = 'private-status';
    }
    const showSomeData = known?.data === true;
    this.emit(` type=${type}(${name})`);
    const spiSize = this.u8(ext + 5);
    if (showSpi && spiSize) {
      this.emit(' spi=');
      if (!this.raw(ext + 8, spiSize)) return this.trunc(NP_N);
    }
    const cp = ext + 8 + spiSize;
    if (cp < ep) {
      if (this.context.verbose > 3 || (showSomeData && ep - cp < 30)) {
        this.emit(' data=(');
        if (!this.raw(cp, ep - cp)) return this.trunc(NP_N);
        this.emit(')');
      } else if (showSomeData && !this.someData(cp, ep)) {
        return this.trunc(NP_N);
      }
    }
    return ext + itemLength;
  }

  private v2VendorId(tpay: number, ext: number, itemLength: number): number | null {
    if (!this.fits(ext, GENERIC_BYTES)) return this.trunc(tpay);
    this.payloadHeader(payloadName(tpay), ext);
    this.emit(` len=${itemLength - 4} vid=`);
    const vid = ext + 4;
    const length = itemLength - 4;
    if (!this.fits(vid, length)) return this.trunc(tpay);
    for (let i = 0; i < length; i++) {
      const c = this.u8(vid + i);
      this.emit(c >= 0x20 && c <= 0x7e ? String.fromCharCode(c) : '.');
    }
    if (this.context.verbose > 2 && 4 < length) {
      this.emit(' ');
      if (!this.raw(ext + 4, itemLength - 4)) return this.trunc(tpay);
    }
    return ext + itemLength;
  }

  private v2Encrypted(tpay: number, ext: number, itemLength: number): number | null {
    if (!this.fits(ext, GENERIC_BYTES)) return this.trunc(tpay);
    this.payloadHeader(payloadName(tpay), ext);
    const length = itemLength - 4;
    this.emit(` len=${length}`);
    if (this.context.verbose > 2 && 4 < length) {
      this.emit(' ');
      if (!this.raw(ext + 4, length)) return this.trunc(tpay);
    }
    if (!this.fits(ext + 4, length)) return this.trunc(tpay);
    return null;
  }

  private cookieSide(): string {
    const { cookies, ipVersion, source } = this.context;
    const initiator = this.hexText(0, 8);
    const index = cookies.find(initiator);
    if (index < 0) {
      if (this.isZero(8, 8)) {
        cookies.record(initiator, ipVersion, source, this.context.destination);
        return ' I';
      }
      return ' ?';
    }
    if (cookies.isInitiator(index, ipVersion, source)) return ' I';
    if (cookies.isResponder(index, ipVersion, source)) return ' R';
    return ' ?';
  }

  private hexText(at: number, length: number): string {
    let text = '';
    for (let i = 0; i < length; i++) text += this.bytes[at + i].toString(16).padStart(2, '0');
    return text;
  }

  private isZero(at: number, length: number): boolean {
    for (let i = 0; i < length; i++) if (this.u8(at + i) !== 0) return false;
    return true;
  }

  private tail(declared: number): void {
    if (this.context.verbose && this.u32(24) !== declared) this.emit(` (len mismatch: isakmp ${this.u32(24)}/ip ${declared})`);
  }

  private body(next: number, declared: number, phase: number, v2: boolean): void {
    const ep = this.end;
    this.emit(':');
    const flags = this.u8(19);
    if ((flags & FLAG_E) !== 0) {
      this.emit(` [encrypted ${payloadName(next)}]`);
      this.tail(declared);
      return;
    }
    if (v2) this.v2Subpayloads(next, HEADER_BYTES, ep, phase, 0, 0, 0);
    else this.v1Subpayloads(next, HEADER_BYTES, ep, phase, 0, 0, 0);
    this.tail(declared);
  }

  v1(declared: number): void {
    const phase = this.u32(20) === 0 ? 1 : 2;
    this.emit(phase === 1 ? ` phase ${phase}` : ` phase ${phase}/others`);
    this.emit(this.cookieSide());
    this.emit(` ${lookup(EXCHANGE_NAMES, this.u8(18))}`);
    const flags = this.u8(19);
    if (flags) this.emit(`[${flags & FLAG_E ? 'E' : ''}${flags & FLAG_C ? 'C' : ''}]`);
    if (this.context.verbose) {
      this.body(this.u8(16), declared, phase, false);
    } else {
      this.tail(declared);
    }
  }

  v2(declared: number): void {
    const phase = this.u32(20) === 0 ? 1 : 2;
    this.emit(phase === 1 ? ' parent_sa' : ' child_sa ');
    this.emit(` ${lookup(EXCHANGE_NAMES, this.u8(18))}`);
    const flags = this.u8(19);
    if (flags) this.emit(`[${flags & FLAG_I ? 'I' : ''}${flags & FLAG_V ? 'V' : ''}${flags & FLAG_R ? 'R' : ''}]`);
    if (this.context.verbose) {
      this.body(this.u8(16), declared, phase, true);
    } else {
      this.tail(declared);
    }
  }

  header(declared: number): void {
    this.emit('isakmp');
    const version = this.u8(17);
    const major = (version & 0xf0) >> 4;
    const minor = version & 0x0f;
    if (this.context.verbose) this.emit(` ${major}.${minor}`);
    if (this.context.verbose) this.emit(` msgid ${this.hexText(20, 4)}`);
    if (this.context.verbose > 1) this.emit(` cookie ${this.hexText(0, 8)}->${this.hexText(8, 8)}`);
    this.emit(':');
    if (major === 1) this.v1(declared);
    else if (major === 2) this.v2(declared);
  }
}

export function isakmpText(bytes: readonly number[], length: number, context: IsakmpContext): string {
  const printer = new Printer(bytes, context);
  if (bytes.length < HEADER_BYTES) return TRUNCATED;
  try {
    printer.header(length);
  } catch (error) {
    if (error instanceof Truncated) return printer.out + TRUNCATED;
    throw error;
  }
  return printer.out;
}

export function isakmpNattText(
  bytes: readonly number[], length: number, context: IsakmpContext, encapsulated: (bytes: readonly number[], length: number) => string,
): string {
  if (length === 1 && bytes.length === 0) signalLongjmp();
  if (length === 1 && bytes[0] === 0xff) return 'isakmp-nat-keep-alive';
  if (length < 4) return NATT_TRUNCATED;
  if (bytes.length < 4) {
    signalLongjmp();
    return NATT_TRUNCATED;
  }
  if (bytes[0] === 0 && bytes[1] === 0 && bytes[2] === 0 && bytes[3] === 0) {
    return `NONESP-encap: ${isakmpText(bytes.slice(4), length - 4, context)}`;
  }
  return `UDP-encap: ${encapsulated(bytes, length)}`;
}

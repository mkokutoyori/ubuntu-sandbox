import { bytesToFileText, bytesToHex } from '@/crypto/encoding';
import { parseDer } from '@/network/pki/der/Asn1';
import { ONE_LINE_NAME, printedName } from '@/network/pki/der/NamePrinting';
import { decodeCertificate } from '@/network/pki/der/X509Der';
import { certToPem } from '@/network/pki/pem';
import type { TraceEvent } from '@/network/tls/handshakeTrace';
import { cipherByCode, TLS13_CIPHERS } from '@/network/tls/legacy/cipherString';
import { legacySuiteByCode } from '@/network/tls/legacy/legacyCipherSuites';
import { TlsReader } from '@/network/tls/wire/TlsBytes';
import { signatureSchemeName } from '@/network/tls/wire/TlsRegistry';
import { alertText, MESSAGE_TEXTS, versionText } from './HandshakeTraceText';
import { certificateText } from './OpenSslCertificateText';
import { opensslHexDump } from './OpenSslText';

const TLS_1_3 = 0x0304;
const TLS_1_2 = 0x0303;
const SIGNALLING_SUITES: Readonly<Record<number, string>> = { 0x00ff: 'TLS_EMPTY_RENEGOTIATION_INFO_SCSV', 0x5600: 'TLS_FALLBACK_SCSV' };
const CONTENT_TEXTS: Readonly<Record<number, string>> = { 20: 'ChangeCipherSpec', 21: 'Alert', 22: 'Handshake', 23: 'ApplicationData' };
const EXTENSION = {
  maxFragmentLength: 1, supportedGroups: 10, pointFormats: 11, signatureAlgorithms: 13, applicationProtocol: 16, sessionTicket: 35, earlyData: 42,
  supportedVersions: 43, exchangeModes: 45, keyShare: 51, renegotiation: 65281,
} as const;
const EXTENSION_TEXTS: Readonly<Record<number, string>> = {
  0: 'server_name', 1: 'max_fragment_length', 2: 'client_certificate_url', 3: 'trusted_ca_keys', 4: 'truncated_hmac', 5: 'status_request', 6: 'user_mapping',
  7: 'client_authz', 8: 'server_authz', 9: 'cert_type', 10: 'supported_groups', 11: 'ec_point_formats', 12: 'srp', 13: 'signature_algorithms', 14: 'use_srtp',
  16: 'application_layer_protocol_negotiation', 18: 'signed_certificate_timestamps', 21: 'padding', 22: 'encrypt_then_mac', 23: 'extended_master_secret',
  35: 'session_ticket', 41: 'psk', 42: 'early_data', 43: 'supported_versions', 44: 'cookie_ext', 45: 'psk_key_exchange_modes', 47: 'certificate_authorities',
  49: 'post_handshake_auth', 50: 'signature_algorithms_cert', 51: 'key_share', 13172: 'next_proto_neg', 65281: 'renegotiate',
};
const GROUP_TEXTS: Readonly<Record<number, string>> = {
  23: 'secp256r1 (P-256)', 24: 'secp384r1 (P-384)', 25: 'secp521r1 (P-521)', 26: 'brainpoolP256r1', 27: 'brainpoolP384r1', 28: 'brainpoolP512r1',
  29: 'ecdh_x25519', 30: 'ecdh_x448', 256: 'ffdhe2048', 257: 'ffdhe3072', 258: 'ffdhe4096', 259: 'ffdhe6144', 260: 'ffdhe8192',
};
const POINT_FORMATS: Readonly<Record<number, string>> = { 0: 'uncompressed', 1: 'ansiX962_compressed_prime', 2: 'ansiX962_compressed_char2' };
const FRAGMENT_TEXTS: Readonly<Record<number, string>> = {
  0: 'disabled', 1: 'max_fragment_length := 2^9 (512 bytes)', 2: 'max_fragment_length := 2^10 (1024 bytes)', 3: 'max_fragment_length := 2^11 (2048 bytes)',
  4: 'max_fragment_length := 2^12 (4096 bytes)',
};
const EXCHANGE_MODES: Readonly<Record<number, string>> = { 0: 'psk_ke', 1: 'psk_dhe_ke' };
const CERTIFICATE_TYPES: Readonly<Record<number, string>> = { 1: 'rsa_sign', 2: 'dss_sign', 3: 'rsa_fixed_dh', 4: 'dss_fixed_dh', 64: 'ecdsa_sign' };

export type KeyExchangeName = 'rsa' | 'DHE' | 'ECDHE' | 'PSK' | 'RSAPSK' | 'DHEPSK' | 'ECDHEPSK';

const secretOf = (name: KeyExchangeName): string => (name === 'PSK' ? '' : name.replace(/PSK$/, '').toLowerCase());

const cipherText = (code: number): string => TLS13_CIPHERS.find(({ id }) => (id & 0xffff) === code)?.name ?? cipherByCode(code)?.standardName ?? legacySuiteByCode(code)?.name
  ?? SIGNALLING_SUITES[code] ?? 'UNKNOWN';

const signatureText = (code: number): string => {
  const name = signatureSchemeName(code);
  return /^sigalg/.test(name) ? 'UNKNOWN' : name;
};

const hexCode = (code: number): string => code.toString(16).padStart(4, '0');
const octet = (value: number): string => `0x${value.toString(16).toUpperCase().padStart(2, '0')}`;

class TracePrinter {
  readonly lines: string[] = [];

  constructor(private readonly version: number, private readonly exchange: KeyExchangeName) {}

  put(indent: number, text: string): void {
    this.lines.push(`${' '.repeat(indent)}${text}`);
  }

  hex(indent: number, name: string, bytes: Uint8Array): void {
    this.put(indent, `${name} (len=${bytes.length}): ${bytesToHex(bytes).toUpperCase()}`);
  }

  vector(indent: number, name: string, reader: TlsReader, size: 1 | 2 | 3): void {
    this.hex(indent, name, reader.vector(size).rest());
  }

  private named(indent: number, reader: TlsReader, size: 1 | 2, texts: Readonly<Record<number, string>>): void {
    while (!reader.done) {
      const value = size === 1 ? reader.u8() : reader.u16();
      this.put(indent, `${texts[value] ?? 'UNKNOWN'} (${value})`);
    }
  }

  private versions(indent: number, reader: TlsReader): void {
    while (!reader.done) {
      const value = reader.u16();
      this.put(indent, `${versionText(value, 'UNKNOWN')} (${value})`);
    }
  }

  private schemes(indent: number, reader: TlsReader): void {
    while (!reader.done) {
      const code = reader.u16();
      this.put(indent, `${signatureText(code)} (0x${hexCode(code)})`);
    }
  }

  private group(indent: number, code: number): void {
    this.put(indent, `NamedGroup: ${GROUP_TEXTS[code] ?? 'UNKNOWN'} (${code})`);
  }

  private keyShares(indent: number, reader: TlsReader): void {
    while (!reader.done) {
      this.group(indent, reader.u16());
      this.vector(indent, 'key_exchange: ', reader, 2);
    }
  }

  private extension(indent: number, server: boolean, message: number, type: number, data: Uint8Array): void {
    this.put(indent, `extension_type=${EXTENSION_TEXTS[type] ?? 'UNKNOWN'}(${type}), length=${data.length}`);
    const reader = new TlsReader(data);
    switch (type) {
      case EXTENSION.maxFragmentLength: return this.named(indent + 2, reader, 1, FRAGMENT_TEXTS);
      case EXTENSION.pointFormats: return this.named(indent + 2, reader.vector(1), 1, POINT_FORMATS);
      case EXTENSION.supportedGroups: return this.named(indent + 2, reader.vector(2), 2, GROUP_TEXTS);
      case EXTENSION.signatureAlgorithms: return this.schemes(indent + 2, reader.vector(2));
      case EXTENSION.exchangeModes: return this.named(indent + 2, reader.vector(1), 1, EXCHANGE_MODES);
      case EXTENSION.supportedVersions: return server ? this.versions(indent + 4, reader) : this.versions(indent + 2, reader.vector(1));
      case EXTENSION.applicationProtocol: {
        const names = reader.vector(2);
        while (!names.done) this.put(indent + 2, bytesToFileText(names.vector(1).rest()));
        return undefined;
      }
      case EXTENSION.sessionTicket: return data.length === 0 ? undefined : this.hex(indent + 4, 'ticket', data);
      case EXTENSION.keyShare: return server && data.length === 2 ? this.group(indent + 4, reader.u16()) : this.keyShares(indent + 4, server ? reader : reader.vector(2));
      case EXTENSION.earlyData: return message === 4 ? this.put(indent + 2, `max_early_data=${reader.u32()}`) : undefined;
      case EXTENSION.renegotiation: {
        const verified = reader.vector(1).rest();
        if (verified.length === 0) return this.put(indent + 4, '<EMPTY>');
        const half = server ? verified.length / 2 : verified.length;
        this.hex(indent + 4, 'client_verify_data', verified.subarray(0, half));
        return server ? this.hex(indent + 4, 'server_verify_data', verified.subarray(half)) : undefined;
      }
      default: this.lines.push(...opensslHexDump(data, ' '.repeat(indent + 2))); return undefined;
    }
  }

  extensions(indent: number, server: boolean, message: number, reader: TlsReader): void {
    const block = reader.done ? null : reader.vector(2);
    if (block === null || block.done) return this.put(indent, 'No extensions');
    this.put(indent, `extensions, length = ${block.remaining}`);
    while (!block.done) this.extension(indent + 2, server, message, block.u16(), block.vector(2).rest());
    return undefined;
  }

  private hello(indent: number, name: string, reader: TlsReader): void {
    const version = reader.u16();
    this.put(indent, `${name}=0x${version.toString(16)} (${versionText(version, 'UNKNOWN')})`);
    this.put(indent, 'Random:');
    this.put(indent + 2, `gmt_unix_time=0x${reader.hex(4).toUpperCase()}`);
    this.hex(indent + 2, 'random_bytes', reader.bytes(28));
    this.vector(indent, 'session_id', reader, 1);
  }

  private clientHello(indent: number, reader: TlsReader): void {
    this.hello(indent, 'client_version', reader);
    const suites = reader.vector(2);
    this.put(indent, `cipher_suites (len=${suites.remaining})`);
    while (!suites.done) {
      const code = suites.u16();
      this.put(indent + 2, `{${octet(code >> 8)}, ${octet(code & 0xff)}} ${cipherText(code)}`);
    }
    const methods = reader.vector(1);
    this.put(indent, `compression_methods (len=${methods.remaining})`);
    while (!methods.done) this.put(indent + 2, `No Compression (${octet(methods.u8())})`);
    this.extensions(indent, false, 1, reader);
  }

  private serverHello(indent: number, reader: TlsReader): void {
    this.hello(indent, 'server_version', reader);
    const code = reader.u16();
    this.put(indent, `cipher_suite {${octet(code >> 8)}, ${octet(code & 0xff)}} ${cipherText(code)}`);
    this.put(indent, `compression_method: No Compression (${octet(reader.u8())})`);
    this.extensions(indent, true, 2, reader);
  }

  private certificates(indent: number, server: boolean, reader: TlsReader): void {
    if (this.version === TLS_1_3) this.vector(indent, 'context', reader, 1);
    const list = reader.vector(3);
    this.put(indent, `certificate_list, length=${list.remaining}`);
    while (!list.done) {
      const encoded = list.vector(3).rest();
      const certificate = decodeCertificate(encoded);
      this.put(indent + 2, `ASN.1Cert, length=${encoded.length}`);
      this.lines.push('------details-----', ...certificateText(certificate), certToPem(certificate).trimEnd(), '------------------');
      if (this.version === TLS_1_3) this.extensions(indent + 2, server, 11, list);
    }
  }

  private signature(indent: number, reader: TlsReader): void {
    if (this.version >= TLS_1_2) {
      const code = reader.u16();
      this.put(indent, `Signature Algorithm: ${signatureText(code)} (0x${hexCode(code)})`);
    }
    this.vector(indent, 'Signature', reader, 2);
  }

  private serverKeyExchange(indent: number, reader: TlsReader): void {
    this.put(indent, `KeyExchangeAlgorithm=${this.exchange}`);
    const secret = secretOf(this.exchange);
    if (this.exchange.endsWith('PSK')) this.vector(indent + 2, 'psk_identity_hint', reader, 2);
    if (secret === 'dhe') for (const name of ['dh_p', 'dh_g', 'dh_Ys']) this.vector(indent + 2, name, reader, 2);
    else if (secret === 'ecdhe') {
      reader.u8();
      const curve = reader.u16();
      this.put(indent + 2, `named_curve: ${GROUP_TEXTS[curve] ?? 'UNKNOWN'} (${curve})`);
      this.vector(indent + 2, 'point', reader, 1);
    }
    if (!reader.done) this.signature(indent, reader);
  }

  private clientKeyExchange(indent: number, reader: TlsReader): void {
    this.put(indent, `KeyExchangeAlgorithm=${this.exchange}`);
    const secret = secretOf(this.exchange);
    if (this.exchange.endsWith('PSK')) this.vector(indent + 2, 'psk_identity', reader, 2);
    if (secret === 'rsa') this.vector(indent + 2, 'EncryptedPreMasterSecret', reader, 2);
    else if (secret !== '') this.vector(indent + 2, secret === 'dhe' ? 'dh_Yc' : 'ecdh_Yc', reader, secret === 'dhe' ? 2 : 1);
  }

  private certificateRequest(indent: number, reader: TlsReader): void {
    if (this.version === TLS_1_3) {
      this.vector(indent, 'request_context', reader, 1);
      return this.extensions(indent, true, 13, reader);
    }
    const types = reader.vector(1);
    this.put(indent, `certificate_types (len=${types.remaining})`);
    this.named(indent + 2, types, 1, CERTIFICATE_TYPES);
    if (this.version >= TLS_1_2) {
      const schemes = reader.vector(2);
      this.put(indent, `signature_algorithms (len=${schemes.remaining})`);
      this.schemes(indent + 2, schemes);
    }
    const names = reader.vector(2);
    this.put(indent, `certificate_authorities (len=${names.remaining})`);
    while (!names.done) {
      const name = names.vector(2).rest();
      this.put(indent + 2, `DistinguishedName (len=${name.length}): ${printedName(parseDer(name), ONE_LINE_NAME)}`);
    }
    return undefined;
  }

  private ticket(indent: number, reader: TlsReader): void {
    if (reader.done) return this.put(indent, 'No Ticket');
    this.put(indent, `ticket_lifetime_hint=${reader.u32()}`);
    if (this.version === TLS_1_3) {
      this.put(indent, `ticket_age_add=${reader.u32()}`);
      this.vector(indent, 'ticket_nonce', reader, 1);
    }
    this.vector(indent, 'ticket', reader, 2);
    return this.version === TLS_1_3 ? this.extensions(indent, false, 4, reader) : undefined;
  }

  handshake(server: boolean, bytes: Uint8Array): void {
    const reader = new TlsReader(bytes);
    const type = reader.u8();
    const body = reader.vector(3);
    this.put(4, `${MESSAGE_TEXTS[type] ?? 'UNKNOWN'}, Length=${body.remaining}`);
    switch (type) {
      case 1: return this.clientHello(6, body);
      case 2: return this.serverHello(6, body);
      case 4: return this.ticket(8, body);
      case 8: return this.extensions(6, true, type, body);
      case 11: return this.certificates(6, server, body);
      case 12: return this.serverKeyExchange(6, body);
      case 13: return this.certificateRequest(6, body);
      case 14: return undefined;
      case 15: return this.signature(6, body);
      case 16: return this.clientKeyExchange(6, body);
      case 20: return this.hex(6, 'verify_data', body.rest());
      default:
        this.put(6, 'Unsupported, hex dump follows:');
        this.lines.push(...opensslHexDump(body.rest(), ' '.repeat(8)));
        return undefined;
    }
  }
}

export function sslTraceText(event: TraceEvent, version: number, exchange: KeyExchangeName): string {
  if (event.kind === 'wire' || event.kind === 'unread') return '';
  if (event.kind === 'header') {
    const [type, major, minor, high, low] = event.bytes;
    const shown = (major << 8) | minor;
    return `${event.sent ? 'Sent' : 'Received'} Record\nHeader:\n  Version = ${versionText(shown, 'UNKNOWN')} (0x${shown.toString(16)})\n`
      + `  Content Type = ${CONTENT_TEXTS[type] ?? 'UNKNOWN'} (${type})\n  Length = ${(high << 8) | low}\n`;
  }
  if (event.kind === 'inner') return `  Inner Content Type = ${CONTENT_TEXTS[event.type] ?? 'UNKNOWN'} (${event.type})\n`;
  if (event.content === 'change_cipher_spec') return '    change_cipher_spec (1)\n\n';
  if (event.content === 'alert') {
    const [level, description] = event.bytes;
    return `    Level=${level === 1 ? 'warning' : 'fatal'}(${level}), description=${alertText(description)}(${description})\n\n`;
  }
  const printer = new TracePrinter(version, exchange);
  printer.handshake(!event.sent, event.bytes);
  return `${printer.lines.join('\n')}\n\n`;
}

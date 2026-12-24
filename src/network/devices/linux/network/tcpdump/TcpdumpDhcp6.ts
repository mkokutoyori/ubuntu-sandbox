import { fqdnText } from './TcpdumpDomain';
import { printableByte } from './TcpdumpHex';
import { ipv6Text } from './TcpdumpTokens';
import { Truncated as BaseTruncated } from './TcpdumpTruncated';

const SERVER_PORT = 547;
const CLIENT_PORT = 546;
const TRANSACTION_MASK = 0x00ffffff;
const RELAY_FORWARD = 12;
const RELAY_REPLY = 13;
const RENEW = 5;
const INFORMATION_REQUEST = 11;
const TRUNCATED = ' [|dhcp6]';
const OPTION_HEADER = 4;

const MESSAGE_NAMES: Readonly<Record<number, string>> = {
  1: 'solicit', 2: 'advertise', 3: 'request', 4: 'confirm', 5: 'renew', 6: 'rebind', 7: 'reply', 8: 'release', 9: 'decline', 10: 'reconfigure',
  11: 'inf-req', 12: 'relay-fwd', 13: 'relay-reply', 14: 'leasequery', 15: 'leasequery-reply',
};
const OPTION_NAMES: Readonly<Record<number, string>> = {
  1: 'client-ID', 2: 'server-ID', 3: 'IA_NA', 4: 'IA_TA', 5: 'IA_ADDR', 6: 'option-request', 7: 'preference', 8: 'elapsed-time', 9: 'relay-message',
  11: 'authentication', 12: 'server-unicast', 13: 'status-code', 14: 'rapid-commit', 15: 'user-class', 16: 'vendor-class', 17: 'vendor-specific-info',
  18: 'interface-ID', 19: 'reconfigure-message', 20: 'reconfigure-accept', 21: 'SIP-servers-domain', 22: 'SIP-servers-address', 23: 'DNS-server',
  24: 'DNS-search-list', 25: 'IA_PD', 26: 'IA_PD-prefix', 31: 'SNTP-servers', 32: 'lifetime', 27: 'NIS-server', 28: 'NIS+-server', 29: 'NIS-domain-name',
  30: 'NIS+-domain-name', 33: 'BCMCS-domain-name', 34: 'BCMCS-server', 36: 'Geoconf-Civic', 37: 'Remote-ID', 38: 'Subscriber-ID', 39: 'Client-FQDN',
  40: 'PANA-agent', 41: 'POSIX-timezone', 42: 'POSIX-tz-database', 43: 'Echo-request-option', 44: 'Lease-query', 45: 'LQ-client-data', 46: 'Clt-time',
  47: 'LQ-relay-data', 48: 'LQ-client-link', 56: 'NTP-server', 64: 'AFTR-Name', 112: 'MUD-URL',
};
const STATUS_NAMES: Readonly<Record<number, string>> = {
  0: 'Success', 1: 'UnspecFail', 2: 'NoAddrsAvail', 3: 'NoBinding', 4: 'NotOnLink', 5: 'UseMulticast', 6: 'NoPrefixAvail', 7: 'UnknownQueryType',
  8: 'MalformedQuery', 9: 'NotConfigured', 10: 'NotAllowed',
};

class Truncated extends BaseTruncated {
  partial = '';
}

export function isDhcp6Port(port: number): boolean {
  return port === SERVER_PORT || port === CLIENT_PORT;
}

function u8(bytes: readonly number[], at: number): number {
  if (at < 0 || at >= bytes.length) throw new Truncated();
  return bytes[at];
}

function u16(bytes: readonly number[], at: number): number {
  return (u8(bytes, at) << 8) | u8(bytes, at + 1);
}

function u32(bytes: readonly number[], at: number): number {
  return ((u16(bytes, at) << 16) | u16(bytes, at + 2)) >>> 0;
}

function hex(value: number, width: number): string {
  return value.toString(16).padStart(width, '0');
}

function hexRun(bytes: readonly number[], from: number, to: number): string {
  let text = '';
  for (let i = from; i < to; i++) text += hex(u8(bytes, i), 2);
  return text;
}

function statusName(code: number): string {
  return code > 255 ? 'INVALID code' : (STATUS_NAMES[code] ?? `code${code}`);
}

function plainText(bytes: readonly number[], at: number, length: number): string {
  let text = '';
  for (let i = 0; i < length; i++) {
    const byte = u8(bytes, at + i);
    if (byte === 0) break;
    text += printableByte(byte);
  }
  return text;
}

function authentication(bytes: readonly number[], at: number, length: number): string {
  const protocol = u8(bytes, at);
  let text = protocol === 2 ? ' proto: delayed' : protocol === 3 ? ' proto: reconfigure' : ` proto: ${protocol}`;
  const algorithm = u8(bytes, at + 1);
  text += algorithm === 1 ? ', alg: HMAC-MD5' : `, alg: ${algorithm}`;
  const method = u8(bytes, at + 2);
  text += method === 0 ? ', RDM: mono' : `, RDM: ${method}`;
  text += ', RD:';
  let cursor = at + 3;
  for (let i = 0; i < 4; i++, cursor += 2) text += ` ${hex(u16(bytes, cursor), 4)}`;
  const informationLength = length - 11;
  if (protocol === 2) {
    if (informationLength === 0) return text;
    if (informationLength < 20) return `${text} ??`;
    const realmLength = informationLength - 20;
    if (realmLength > 0) text += ', realm: ';
    for (let i = 0; i < realmLength; i++, cursor++) text += hex(u8(bytes, cursor), 2);
    text += `, key ID: ${hex(u32(bytes, cursor), 8)}`;
    cursor += 4;
    text += ', HMAC-MD5:';
    for (let i = 0; i < 4; i++, cursor += 4) text += ` ${hex(u32(bytes, cursor), 8)}`;
    return text;
  }
  if (protocol === 3) {
    if (informationLength !== 17) return `${text} ??`;
    const type = u8(bytes, cursor);
    text += type === 1 ? ' reconfig-key' : type === 2 ? ' type: HMAC-MD5' : ' type: ??';
    cursor += 1;
    text += ' value:';
    for (let i = 0; i < 4; i++, cursor += 4) text += ` ${hex(u32(bytes, cursor), 8)}`;
    return text;
  }
  return `${text} ??`;
}

function options(bytes: readonly number[], start: number, end: number): string {
  let text = '';
  try {
    return optionsInto(bytes, start, end, (piece) => { text = piece; });
  } catch (error) {
    if (error instanceof Truncated) error.partial = text + error.partial;
    throw error;
  }
}

function optionsInto(bytes: readonly number[], start: number, end: number, publish: (text: string) => void): string {
  let text = '';
  let cursor = start;
  while (cursor < end) {
    publish(text);
    if (end < cursor + OPTION_HEADER) throw new Truncated();
    const length = u16(bytes, cursor + 2);
    if (end < cursor + OPTION_HEADER + length) throw new Truncated();
    const type = u16(bytes, cursor);
    const body = cursor + OPTION_HEADER;
    const optionEnd = body + length;
    text += ` (${OPTION_NAMES[type] ?? `opt_${type}`}`;
    publish(text);
    if (length > 0) u8(bytes, optionEnd - 1);
    const bad = (): string => ' ?)';
    const nested = (from: number, to: number): string => {
      publish(text);
      return options(bytes, from, to);
    };
    switch (type) {
      case 1:
      case 2: {
        if (length < 2) { text += bad(); break; }
        const duidType = u16(bytes, body);
        if (duidType === 1) {
          text += length >= 8 ? ` hwaddr/time type ${u16(bytes, body + 2)} time ${u32(bytes, body + 4)} ${hexRun(bytes, body + 8, optionEnd)})` : bad();
        } else if (duidType === 2) {
          text += length >= 10 ? ` vid ${hexRun(bytes, body + 2, body + 10)})` : bad();
        } else if (duidType === 3) {
          text += length >= 4 ? ` hwaddr type ${u16(bytes, body + 2)} ${hexRun(bytes, body + 4, optionEnd)})` : bad();
        } else text += ` type ${duidType})`;
        break;
      }
      case 5:
        if (length < 24) { text += bad(); break; }
        text += ` ${ipv6Text(bytes, body)} pltime:${u32(bytes, body + 16)} vltime:${u32(bytes, body + 20)}`;
        if (length > 24) text += nested(body + 24, optionEnd);
        text += ')';
        break;
      case 6:
      case 43:
        if (length % 2 !== 0) { text += bad(); break; }
        for (let i = 0; i < length; i += 2) text += ` ${OPTION_NAMES[u16(bytes, body + i)] ?? `opt_${u16(bytes, body + i)}`}`;
        text += ')';
        break;
      case 7:
        text += length !== 1 ? bad() : ` ${u8(bytes, body)})`;
        break;
      case 8:
        text += length !== 2 ? bad() : ` ${u16(bytes, body)})`;
        break;
      case 9:
        text += ' (';
        publish(text);
        text += `${dhcp6Message(bytes.slice(0, optionEnd), body, length)})`;
        break;
      case 11:
        text += length < 11 ? bad() : `${authentication(bytes, body, length)})`;
        break;
      case 14:
      case 20:
        text += ')';
        break;
      case 18:
      case 38: {
        text += ` ${hexRun(bytes, body, body + Math.min(length, 10))}...)`;
        break;
      }
      case 19: {
        if (length !== 1) { text += bad(); break; }
        const kind = u8(bytes, body);
        text += kind === RENEW ? ' for renew)' : kind === INFORMATION_REQUEST ? ' for inf-req)' : ` for ???(${hex(kind, 2)}))`;
        break;
      }
      case 22: case 23: case 31: case 27: case 28: case 34: case 40: case 48:
        if (length % 16 !== 0) { text += bad(); break; }
        for (let i = 0; i < length; i += 16) text += ` ${ipv6Text(bytes, body + i)}`;
        text += ')';
        break;
      case 21:
      case 24: {
        let at = body;
        while (at < optionEnd) {
          text += ' ';
          const name = fqdnText(bytes, at, optionEnd);
          text += name.text;
          if (name.next === null) throw new Truncated();
          at = name.next;
        }
        text += ')';
        break;
      }
      case 13:
        text += length < 2 ? bad() : ` ${statusName(u16(bytes, body))})`;
        break;
      case 3:
      case 25:
        if (length < 12) { text += bad(); break; }
        text += ` IAID:${u32(bytes, body)} T1:${u32(bytes, body + 4)} T2:${u32(bytes, body + 8)}`;
        if (length > 12) text += nested(body + 12, optionEnd);
        text += ')';
        break;
      case 4:
        if (length < 4) { text += bad(); break; }
        text += ` IAID:${u32(bytes, body)}`;
        if (length > 4) text += nested(body + 4, optionEnd);
        text += ')';
        break;
      case 26:
        if (length < 25) { text += bad(); break; }
        text += ` ${ipv6Text(bytes, body + 9)}/${u8(bytes, body + 8)} pltime:${u32(bytes, body)} vltime:${u32(bytes, body + 4)}`;
        if (length > 25) text += nested(body + 25, optionEnd);
        text += ')';
        break;
      case 32:
      case 46:
        text += length !== 4 ? bad() : ` ${u32(bytes, body)})`;
        break;
      case 37:
        if (length < 4) { text += bad(); break; }
        text += ` ${u32(bytes, body)} ${hexRun(bytes, body + 4, Math.min(optionEnd, body + 14))}...)`;
        break;
      case 44: {
        if (length < 17) { text += bad(); break; }
        const queryType = u8(bytes, body);
        text += queryType === 1 ? ' by-address' : queryType === 2 ? ' by-clientID' : ` type_${queryType}`;
        text += ` ${ipv6Text(bytes, body + 1)}`;
        if (length > 17) text += nested(body + 17, optionEnd);
        text += ')';
        break;
      }
      case 45:
        if (length > 0) text += nested(body, optionEnd);
        text += ')';
        break;
      case 47:
        if (length < 16) { text += bad(); break; }
        text += ` ${ipv6Text(bytes, body)} ${hexRun(bytes, body + 16, Math.min(optionEnd, body + 26))}...)`;
        break;
      case 56: {
        if (length < 4) { text += bad(); break; }
        let at = body;
        while (at < optionEnd - 4) {
          const code = u16(bytes, at);
          const size = u16(bytes, at + 2);
          at += 4;
          if (at + size > optionEnd) throw new Truncated();
          text += ` subopt:${code}`;
          if (code === 1 || code === 2) text += size !== 16 ? ' ?' : ` ${ipv6Text(bytes, at)}`;
          else if (code === 3) {
            const name = fqdnText(bytes, at, at + size);
            text += ` ${name.text}`;
            if (name.next === null) throw new Truncated();
          } else text += ' ?';
          at += size;
        }
        text += ')';
        break;
      }
      case 64: {
        if (length < 3) { text += bad(); break; }
        let remaining = length;
        let at = body;
        text += ' ';
        while (remaining !== 0 && u8(bytes, at) !== 0) {
          const label = u8(bytes, at);
          at += 1;
          if (label < remaining - 1) {
            text += plainText(bytes, at, label);
            at += label;
            remaining -= label + 1;
            if (u8(bytes, at) !== 0) text += '.';
          } else {
            text += ' ?';
            break;
          }
        }
        text += ')';
        break;
      }
      case 41:
      case 42:
      case 112:
        text += length < 5 ? bad() : ` ${plainText(bytes, body, length)})`;
        break;
      default:
        text += ')';
        break;
    }
    cursor = optionEnd;
  }
  return text;
}

function dhcp6Message(bytes: readonly number[], at: number, length: number): string {
  let text = 'dhcp6';
  try {
    return dhcp6MessageInto(bytes, at, length, (piece) => { text = piece; });
  } catch (error) {
    if (error instanceof Truncated) error.partial = text + error.partial;
    throw error;
  }
}

function dhcp6MessageInto(bytes: readonly number[], at: number, length: number, publish: (text: string) => void): string {
  let text = 'dhcp6';
  publish(text);
  const end = Math.min(bytes.length, at + length);
  u32(bytes, at);
  const type = u8(bytes, at);
  const name = MESSAGE_NAMES[type] ?? `msgtype-${type}`;
  text += ` ${name} (`;
  publish(text);
  if (type !== RELAY_FORWARD && type !== RELAY_REPLY) {
    text += `xid=${(u32(bytes, at) & TRANSACTION_MASK).toString(16)}`;
    publish(text);
    text += options(bytes, at + 4, end);
  } else {
    text += `linkaddr=${ipv6Text(bytes, at + 2)} peeraddr=${ipv6Text(bytes, at + 18)}`;
    publish(text);
    text += options(bytes, at + 34, end);
  }
  return `${text})`;
}

export function dhcp6Text(bytes: readonly number[], length: number, verbose: number): string {
  try {
    if (verbose < 1) {
      u32(bytes, 0);
      const type = u8(bytes, 0);
      return `dhcp6 ${MESSAGE_NAMES[type] ?? `msgtype-${type}`}`;
    }
    return dhcp6Message(bytes, 0, length);
  } catch (error) {
    if (!(error instanceof Truncated)) throw error;
    return `${error.partial === '' ? 'dhcp6' : error.partial}${TRUNCATED}`;
  }
}

import { nullPaddedText } from './TcpdumpHex';
import { bitTokens, type BitToken } from './TcpdumpTokens';
import { Truncated } from './TcpdumpTruncated';

const REQUEST = 1;
const RESPONSE = 2;
const TYPE_IDENTITY = 1;
const TYPE_NOTIFICATION = 2;
const TYPE_NAK = 3;
const TYPE_TLS = 13;
const TYPE_AKA = 23;
const TYPE_SIM = 18;
const TYPE_TTLS = 21;
const TYPE_FAST = 43;
const FRAME_PACKET = 0;
const TRUNCATED = ' [|eap]';

const CODE_NAMES: Readonly<Record<number, string>> = { 1: 'Request', 2: 'Response', 3: 'Success', 4: 'Failure' };
const TYPE_NAMES: Readonly<Record<number, string>> = {
  0: 'No proposed', 1: 'Identity', 2: 'Notification', 3: 'Nak', 4: 'MD5-challenge', 5: 'OTP', 6: 'GTC', 13: 'TLS', 18: 'SIM', 21: 'TTLS',
  23: 'AKA', 43: 'FAST', 254: 'Expanded types', 255: 'Experimental',
};
const FRAME_NAMES: Readonly<Record<number, string>> = {
  0: 'EAP packet', 1: 'EAPOL start', 2: 'EAPOL logoff', 3: 'EAPOL key', 4: 'Encapsulated ASF alert',
};
const SUBTYPE_NAMES: Readonly<Record<number, string>> = {
  1: 'Challenge', 2: 'Auth reject', 4: 'Sync failure', 5: 'Identity', 10: 'Start', 11: 'Challenge', 12: 'Notification', 13: 'Reauth', 14: 'Client error',
};
const TLS_FLAGS: readonly BitToken[] = [[0x80, 'L bit'], [0x40, 'More fragments bit'], [0x20, 'Start bit']];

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

function hex2(value: number): string {
  return value.toString(16).padStart(2, '0');
}

function flagsText(flags: number): string {
  return `flags [${bitTokens(TLS_FLAGS, flags)}] 0x${hex2(flags)}`;
}

export function eapText(bytes: readonly number[], at: number, length: number): string {
  try {
    const code = u8(bytes, at);
    const size = u16(bytes, at + 2);
    if (size !== length) return 'EAP fragment?';
    let text = `${CODE_NAMES[code] ?? 'unknown'} (${code}), id ${u8(bytes, at + 1)}, len ${size}`;
    if (size < 4) return `${text} (too short for EAP header)`;
    u8(bytes, at + size - 1);
    if (code !== REQUEST && code !== RESPONSE) return text;
    if (size < 5) return `${text} (too short for EAP request/response)`;
    const type = u8(bytes, at + 4);
    text += `\n\t\t Type ${TYPE_NAMES[type] ?? 'unknown'} (${type})`;
    switch (type) {
      case TYPE_IDENTITY:
        if (size > 5) text += `, Identity: ${nullPaddedText(bytes.slice(at + 5, at + size))}`;
        break;
      case TYPE_NOTIFICATION:
        if (size < 6) return `${text} (too short for EAP Notification request/response)`;
        text += `, Notification: ${nullPaddedText(bytes.slice(at + 5, at + size))}`;
        break;
      case TYPE_NAK: {
        if (size < 6) return `${text} (too short for EAP Legacy NAK request/response)`;
        let separator = '';
        for (let count = 5; count < size; count++) {
          const desired = u8(bytes, at + count);
          text += `${separator} ${TYPE_NAMES[desired] ?? 'unknown'} (${desired})`;
          separator = ',';
        }
        break;
      }
      case TYPE_TTLS:
      case TYPE_TLS:
      case TYPE_FAST: {
        const label = type === TYPE_TLS ? '' : type === TYPE_TTLS ? ' TTLSv' : ' FASTv';
        const name = type === TYPE_TLS ? 'TLS/TTLS' : type === TYPE_TTLS ? 'TLS/TTLS' : 'FAST';
        if (size < 6) return `${text} (too short for EAP ${name} request/response)`;
        const flags = u8(bytes, at + 5);
        if (type !== TYPE_TLS) text += `${label}${flags & 0x07}`;
        text += ` ${flagsText(flags)}`;
        if ((flags & 0x80) !== 0) {
          if (size < 10) return `${text} (too short for EAP ${name} request/response with length)`;
          text += `, len ${u32(bytes, at + 6)}`;
        }
        break;
      }
      case TYPE_AKA:
      case TYPE_SIM: {
        if (size < 6) return `${text} (too short for EAP SIM/AKA request/response)`;
        const subtype = u8(bytes, at + 5);
        text += ` subtype [${SUBTYPE_NAMES[subtype] ?? 'unknown'}] 0x${hex2(subtype)}`;
        break;
      }
      default:
        break;
    }
    return text;
  } catch (error) {
    if (!(error instanceof Truncated)) throw error;
    return TRUNCATED.trimStart();
  }
}

export function eapolText(bytes: readonly number[], verbose: number): string {
  try {
    const type = u8(bytes, 1);
    const size = u16(bytes, 2);
    const head = `${FRAME_NAMES[type] ?? 'unknown'} (${type}) v${u8(bytes, 0)}, len ${size}`;
    if (verbose < 1) return head;
    if (type === FRAME_PACKET) {
      if (size === 0) return `${head}${TRUNCATED}`;
      return `${head}, ${eapText(bytes, 4, size)}`;
    }
    return head;
  } catch (error) {
    if (!(error instanceof Truncated)) throw error;
    return TRUNCATED.trimStart();
  }
}

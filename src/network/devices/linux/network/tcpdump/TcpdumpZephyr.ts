import { printableByte } from './TcpdumpHex';
import { LongjmpTruncated, Truncated } from './TcpdumpTruncated';

export const ZEPHYR_SERVER_PORT = 2103;
export const ZEPHYR_CLIENT_PORT = 2104;

const BUFFER_BYTES = 256;
const TRUNCATED = ' [|zephyr]';
const INVALID = ' (invalid)';
const KIND_SERVER_ACK = 5;

const PACKET_KINDS: Readonly<Record<number, string>> = {
  0: 'unsafe', 1: 'unacked', 2: 'acked', 3: 'hm-ack', 4: 'hm-ctl', 5: 'serv-ack', 6: 'serv-nak', 7: 'client-ack', 8: 'stat',
};

function integerFromHexadecimal(text: string): number {
  const match = /^[ \t\n\v\f\r]*([+-]?)(?:0[xX](?=[0-9a-fA-F]))?([0-9a-fA-F]*)/.exec(text);
  if (match === null || match[2] === '') return 0;
  const largest = (1n << 63n) - 1n;
  let value = BigInt(`0x${match[2]}`);
  if (match[1] === '-') value = -value;
  if (value > largest) value = largest;
  if (value < -largest - 1n) value = -largest - 1n;
  return Number(BigInt.asIntN(32, value));
}

function bufferText(text: string): string {
  return text.slice(0, BUFFER_BYTES - 1);
}

function lower(text: string): string {
  return bufferText(text).replace(/[A-Z]/g, (letter) => letter.toLowerCase());
}

function triple(zephyrClass: string, instance: string, recipient: string): string {
  return bufferText(`<${zephyrClass},${instance},${recipient === '' ? '*' : recipient}>`);
}

function printable(text: string): string {
  let result = '';
  for (const character of text) result += printableByte(character.charCodeAt(0));
  return result;
}

export function zephyrText(bytes: readonly number[], length: number): string {
  let text = '';
  let cursor = 0;
  let remaining = length;
  let lose = false;
  const parseString = (): string => {
    let value = '';
    for (;;) {
      if (remaining === 0) {
        lose = true;
        return '';
      }
      if (cursor >= bytes.length) throw new LongjmpTruncated();
      const byte = bytes[cursor];
      cursor++;
      remaining--;
      if (byte === 0) return value;
      value += String.fromCharCode(byte);
    }
  };
  const parseInteger = (): number => integerFromHexadecimal(parseString());
  const emit = (prefix: string, value: string): void => {
    text += prefix + printable(value);
  };
  try {
    const version = parseString();
    if (lose) return INVALID;
    if (version.slice(0, 4) !== 'ZEPH') return '';
    parseInteger();
    const kind = parseInteger();
    parseString();
    parseInteger();
    parseInteger();
    parseInteger();
    parseString();
    const zephyrClass = parseString();
    const instance = parseString();
    const opcode = parseString();
    const sender = parseString();
    let recipient = parseString();
    parseString();
    parseInteger();
    parseInteger();
    parseString();
    if (lose) return INVALID;
    text += ' zephyr';
    if (version.slice(4, 7) !== '0.2') {
      emit(' v', version.slice(4));
      return text;
    }
    text += ` ${PACKET_KINDS[kind] ?? `type ${kind}`}`;
    if (kind === KIND_SERVER_ACK) {
      const acknowledgement = parseString();
      if (!lose && acknowledgement !== 'SENT') emit('/', lower(acknowledgement));
    }
    if (sender !== '') emit(' ', sender);
    if (zephyrClass === 'USER_LOCATE') {
      if (opcode === 'USER_HIDE') text += ' hide';
      else if (opcode === 'USER_UNHIDE') text += ' unhide';
      else emit(' locate ', instance);
      return text;
    }
    if (zephyrClass === 'ZEPHYR_ADMIN') {
      emit(' zephyr-admin ', lower(opcode));
      return text;
    }
    if (zephyrClass === 'ZEPHYR_CTL') {
      if (instance === 'CLIENT') {
        if (opcode === 'SUBSCRIBE' || opcode === 'SUBSCRIBE_NODEFS' || opcode === 'UNSUBSCRIBE') {
          text += ` ${opcode !== 'SUBSCRIBE' ? 'un' : ''}sub${opcode !== 'SUBSCRIBE_NODEFS' ? '' : '-nodefs'}`;
          if (kind !== KIND_SERVER_ACK) {
            const subscribedClass = parseString();
            const subscribedInstance = parseString();
            const subscribedRecipient = parseString();
            if (!lose) emit(' ', triple(subscribedClass, subscribedInstance, subscribedRecipient));
          }
          return text;
        }
        if (opcode === 'GIMME') {
          text += ' ret';
          return text;
        }
        if (opcode === 'GIMMEDEFS') {
          text += ' gimme-defs';
          return text;
        }
        if (opcode === 'CLEARSUB') {
          text += ' clear-subs';
          return text;
        }
        emit(' ', lower(opcode));
        return text;
      }
      if (instance === 'HM') {
        emit(' ', lower(opcode));
        return text;
      }
      if (instance === 'REALM') {
        if (opcode === 'ADD_SUBSCRIBE') text += ' realm add-subs';
        if (opcode === 'REQ_SUBSCRIBE') text += ' realm req-subs';
        if (opcode === 'RLM_SUBSCRIBE') text += ' realm rlm-sub';
        if (opcode === 'RLM_UNSUBSCRIBE') text += ' realm rlm-unsub';
        return text;
      }
    }
    if (zephyrClass === 'HM_CTL') {
      emit(' hm_ctl ', lower(instance));
      emit(' ', lower(opcode));
      return text;
    }
    if (zephyrClass === 'HM_STAT' && instance === 'HMST_CLIENT' && opcode === 'GIMMESTATS') {
      text += ' get-client-stats';
      return text;
    }
    if (zephyrClass === 'WG_CTL') {
      emit(' wg_ctl ', lower(instance));
      emit(' ', lower(opcode));
      return text;
    }
    if (zephyrClass === 'LOGIN') {
      if (opcode === 'USER_FLUSH') {
        text += ' flush_locs';
        return text;
      }
      if (['NONE', 'OPSTAFF', 'REALM-VISIBLE', 'REALM-ANNOUNCED', 'NET-VISIBLE', 'NET-ANNOUNCED'].includes(opcode)) {
        emit(' set-exposure ', lower(opcode));
        return text;
      }
    }
    if (recipient === '') recipient = '*';
    emit(' to ', triple(zephyrClass, instance, recipient));
    if (opcode !== '') emit(' op ', opcode);
    return text;
  } catch (error) {
    if (error instanceof Truncated) return text + TRUNCATED;
    throw error;
  }
}

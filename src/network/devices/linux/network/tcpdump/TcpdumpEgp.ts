export const EGP_PROTOCOL = 8;
import { Truncated } from './TcpdumpTruncated';

const HEADER_BYTES = 16;
const EGP_VERSION = 2;
const TRUNCATED = ' [|egp]';

const TYPE_UPDATE = 1;
const TYPE_POLL = 2;
const TYPE_ACQUIRE = 3;
const TYPE_REACH = 5;
const TYPE_ERROR = 8;

const CODE_REQUEST = 0;
const CODE_CONFIRM = 1;
const CODE_REFUSE = 2;
const CODE_CEASE = 3;
const CODE_CEASE_ACK = 4;

const STATUS_UNSPECIFIED = 0;
const STATUS_ACTIVE = 1;
const STATUS_PASSIVE = 2;
const STATUS_NO_RESOURCES = 3;
const STATUS_ADMINISTRATIVE = 4;
const STATUS_GOING_DOWN = 5;
const STATUS_PARAMETER = 6;
const STATUS_PROTOCOL = 7;
const STATUS_DOWN = 2;
const STATUS_UNSOLICITED = 0x80;
const REASON_UNSUPPORTED_VERSION = 6;

const ACQUIRE_CODES = ['request', 'confirm', 'refuse', 'cease', 'cease_ack'];
const ACQUIRE_STATUS = [
  'unspecified', 'active_mode', 'passive_mode', 'insufficient_resources', 'administratively_prohibited', 'going_down', 'parameter_violation',
  'protocol_violation',
];
const REACH_CODES = ['hello', 'i-h-u'];
const UP_DOWN = ['indeterminate', 'up', 'down'];
const REASONS = [
  'unspecified', 'bad_EGP_header_format', 'bad_EGP_data_field_format', 'reachability_info_unavailable', 'excessive_polling_rate', 'no_response',
  'unsupported_version',
];

function littleEndianAddress(value: number): string {
  return [value & 0xff, (value >>> 8) & 0xff, (value >>> 16) & 0xff, (value >>> 24) & 0xff].join('.');
}

function classA(value: number): boolean {
  return (value & 0x80000000) === 0;
}

function classB(value: number): boolean {
  return (value & 0xc0000000) >>> 0 === 0x80000000;
}

function classC(value: number): boolean {
  return (value & 0xe0000000) >>> 0 === 0xc0000000;
}

function networkRecords(bytes: readonly number[], length: number, host: (address: string) => string, emit: (piece: string) => void): void {
  const byteAt = (index: number): number => {
    if (index >= bytes.length) throw new Truncated();
    return bytes[index];
  };
  const sourceNet = (byteAt(12) | (byteAt(13) << 8) | (byteAt(14) << 16) | (byteAt(15) << 24)) >>> 0;
  let net = 0;
  let netLength = 0;
  if (classA(sourceNet)) {
    net = (sourceNet & 0xff000000) >>> 0;
    netLength = 1;
  } else if (classB(sourceNet)) {
    net = (sourceNet & 0xffff0000) >>> 0;
    netLength = 2;
  } else if (classC(sourceNet)) {
    net = (sourceNet & 0xffffff00) >>> 0;
    netLength = 3;
  }
  let cursor = HEADER_BYTES;
  let left = length - HEADER_BYTES;
  const internal = byteAt(10);
  const external = byteAt(11);
  const gatewayCount = internal + external;
  for (let gateway = 0; gateway < gatewayCount; gateway++) {
    let address = 0;
    if (left < 4 - netLength) throw new Truncated();
    byteAt(cursor + 3 - netLength);
    if (netLength === 1) address = byteAt(cursor++);
    if (netLength === 1 || netLength === 2) address = ((address << 8) | byteAt(cursor++)) >>> 0;
    if (netLength >= 1) address = ((address << 8) | byteAt(cursor++)) >>> 0;
    address = (address | net) >>> 0;
    left -= 4 - netLength;
    if (left < 1) throw new Truncated();
    let distances = byteAt(cursor++);
    left--;
    emit(` ${gateway < internal ? 'int' : 'ext'} ${host(littleEndianAddress(address))} `);
    let comma = '';
    emit('(');
    while (distances !== 0) {
      if (left < 2) throw new Truncated();
      emit(`${comma}d${byteAt(cursor++)}:`);
      comma = ', ';
      let networks = byteAt(cursor++);
      left -= 2;
      while (networks !== 0) {
        if (left < 1) throw new Truncated();
        let network = (byteAt(cursor++) << 24) >>> 0;
        left--;
        if (classB(network)) {
          if (left < 1) throw new Truncated();
          network = (network | (byteAt(cursor++) << 16)) >>> 0;
          left--;
        } else if (!classA(network)) {
          if (left < 2) throw new Truncated();
          network = (network | (byteAt(cursor++) << 16)) >>> 0;
          network = (network | (byteAt(cursor++) << 8)) >>> 0;
          left -= 2;
        }
        emit(` ${host(littleEndianAddress(network))}`);
        networks--;
      }
      distances--;
    }
    emit(')');
  }
}

export function egpText(bytes: readonly number[], length: number, verbose: number, host: (address: string) => string): string {
  if (length < HEADER_BYTES || bytes.length < HEADER_BYTES) return TRUNCATED;
  const u16 = (at: number): number => (bytes[at] << 8) | bytes[at + 1];
  const version = bytes[0];
  if (!verbose) return `EGPv${version}, AS ${u16(6)}, seq ${u16(8)}, length ${length}`;
  let text = `EGPv${version}, length ${length}`;
  if (version !== EGP_VERSION) return `${text}[version ${version}]`;
  const type = bytes[1];
  const code = bytes[2];
  let status = bytes[3];
  const sourceNet = host(`${bytes[12]}.${bytes[13]}.${bytes[14]}.${bytes[15]}`);
  const statusText = (): string => (status <= STATUS_DOWN ? ` state:${UP_DOWN[status]}` : ` [status ${status}]`);
  switch (type) {
    case TYPE_ACQUIRE:
      text += ' acquire';
      switch (code) {
        case CODE_REQUEST: case CODE_CONFIRM:
          text += ` ${ACQUIRE_CODES[code]}`;
          text += status === STATUS_UNSPECIFIED || status === STATUS_ACTIVE || status === STATUS_PASSIVE ? ` ${ACQUIRE_STATUS[status]}` : ` [status ${status}]`;
          text += ` hello:${u16(10)} poll:${u16(12)}`;
          break;
        case CODE_REFUSE: case CODE_CEASE: case CODE_CEASE_ACK:
          text += ` ${ACQUIRE_CODES[code]}`;
          if ([STATUS_UNSPECIFIED, STATUS_NO_RESOURCES, STATUS_ADMINISTRATIVE, STATUS_GOING_DOWN, STATUS_PARAMETER, STATUS_PROTOCOL].includes(status)) text += ` ${ACQUIRE_STATUS[status]}`;
          else text += `[status ${status}]`;
          break;
        default:
          text += `[code ${code}]`;
      }
      break;
    case TYPE_REACH:
      if (code === 0 || code === 1) text += ` ${REACH_CODES[code]}${statusText()}`;
      else text += `[reach code ${code}]`;
      break;
    case TYPE_POLL:
      text += ` poll${statusText()} net:${sourceNet}`;
      break;
    case TYPE_UPDATE:
      text += ' update';
      if (status & STATUS_UNSOLICITED) {
        status &= ~STATUS_UNSOLICITED;
        text += ' unsolicited';
      }
      text += `${statusText()} ${sourceNet} int ${bytes[10]} ext ${bytes[11]}`;
      try {
        networkRecords(bytes, length, host, (piece) => { text += piece; });
      } catch (error) {
        if (error instanceof Truncated) return text + TRUNCATED;
        throw error;
      }
      break;
    case TYPE_ERROR: {
      text += ` error${statusText()}`;
      const reason = u16(10);
      text += reason <= REASON_UNSUPPORTED_VERSION ? ` ${REASONS[reason]}` : ` [reason ${reason}]`;
      break;
    }
    default:
      text += `[type ${type}]`;
  }
  return text;
}

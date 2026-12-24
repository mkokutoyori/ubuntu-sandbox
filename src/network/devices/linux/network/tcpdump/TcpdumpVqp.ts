import { hexPrintLines, printableByte } from './TcpdumpHex';
import { LongjmpTruncated, Truncated } from './TcpdumpTruncated';

const VQP_PORT = 1589;
const VERSION = 1;
const HEADER_BYTES = 8;
const OBJECT_HEADER_BYTES = 6;
const INVALID = ' (invalid)';
const TRUNCATED = ' [|vqp]';

const MESSAGE_TYPES: Readonly<Record<number, string>> = {
  1: 'Request, Join Port', 2: 'Response, VLAN', 3: 'Request, Reconfirm', 4: 'Response, Reconfirm',
};
const ERROR_CODES: Readonly<Record<number, string>> = { 0: 'No error', 3: 'Access denied', 4: 'Shutdown port', 5: 'Wrong VTP domain' };
const OBJECTS: Readonly<Record<number, string>> = {
  0x0c01: 'Client IP Address', 0x0c02: 'Port Name', 0x0c03: 'VLAN Name', 0x0c04: 'VTP Domain', 0x0c05: 'Ethernet Packet', 0x0c06: 'MAC Null', 0x0c08: 'MAC Address',
};

export function isVqpPort(port: number): boolean {
  return port === VQP_PORT;
}

export function vqpText(bytes: readonly number[], length: number, verbose: number, names: { host(address: string): string; ether(mac: string): string }): string {
  let text = '';
  const byteAt = (at: number): number => {
    if (at >= bytes.length) throw new LongjmpTruncated();
    return bytes[at];
  };
  const u16 = (at: number): number => (byteAt(at) << 8) | byteAt(at + 1);
  const u32 = (at: number): number => ((byteAt(at) << 24) | (byteAt(at + 1) << 16) | (byteAt(at + 2) << 8) | byteAt(at + 3)) >>> 0;
  const check = (at: number, size: number): void => {
    if (size !== 0 && at + size > bytes.length) throw new LongjmpTruncated();
  };
  try {
    check(0, HEADER_BYTES);
    if (HEADER_BYTES > length) return INVALID;
    const version = byteAt(0);
    if (version !== VERSION) return `VQP version ${version} packet not supported`;
    const type = byteAt(1);
    const typeName = MESSAGE_TYPES[type] ?? `unknown (${type})`;
    const code = byteAt(2);
    const codeName = ERROR_CODES[code] ?? 'unknown';
    if (verbose < 1) return `VQPv${version} ${typeName} Message, error-code ${codeName} (${code}), length ${length}`;
    let items = byteAt(3);
    text += `\n\tVQPv${version}, ${typeName} Message, error-code ${codeName} (${code}), seq 0x${u32(4).toString(16).padStart(8, '0')}, items ${items}, length ${length}`;
    let at = HEADER_BYTES;
    let left = length - HEADER_BYTES;
    while (items !== 0 && left !== 0) {
      check(at, OBJECT_HEADER_BYTES);
      if (OBJECT_HEADER_BYTES > left) return text + INVALID;
      const objectType = u32(at);
      const objectLength = u16(at + 4);
      at += OBJECT_HEADER_BYTES;
      left -= OBJECT_HEADER_BYTES;
      text += `\n\t  ${OBJECTS[objectType] ?? 'Unknown'} Object (0x${objectType.toString(16).padStart(8, '0')}), length ${objectLength}, value: `;
      if (objectType === 0 || objectLength === 0) return text;
      check(at, objectLength);
      if (objectLength > left) return text + INVALID;
      switch (objectType) {
        case 0x0c01: {
          if (objectLength !== 4) return text + INVALID;
          text += `${names.host(`${bytes[at]}.${bytes[at + 1]}.${bytes[at + 2]}.${bytes[at + 3]}`)} (0x${u32(at).toString(16).padStart(8, '0')})`;
          break;
        }
        case 0x0c02:
        case 0x0c03:
        case 0x0c04:
        case 0x0c05:
          for (let i = 0; i < objectLength && bytes[at + i] !== 0; i++) text += printableByte(bytes[at + i]);
          break;
        case 0x0c08:
        case 0x0c06: {
          if (objectLength !== 6) return text + INVALID;
          text += names.ether(bytes.slice(at, at + 6).map((b) => b.toString(16).padStart(2, '0')).join(':'));
          break;
        }
        default:
          if (verbose <= 1) text += hexPrintLines(bytes.slice(at, at + objectLength), '\n\t    ');
          break;
      }
      at += objectLength;
      left -= objectLength;
      items--;
    }
  } catch (error) {
    if (error instanceof Truncated) return text + TRUNCATED;
    throw error;
  }
  return text;
}

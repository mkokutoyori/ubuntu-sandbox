const COMMON_HEADER_BYTES = 8;
import { LongjmpTruncated, Truncated } from './TcpdumpTruncated';
const PARAMETER_HEADER_BYTES = 4;
const RELEASE_1_0 = 1;
const TRUNCATED = ' [|m3ua]';
const INVALID = ' (invalid)';

const MESSAGE_CLASSES: Readonly<Record<number, string>> = {
  0: 'Management', 1: 'Transfer', 2: 'SS7', 3: 'ASP', 4: 'ASP', 9: 'Routing Key Management',
};

const MESSAGES: Readonly<Record<number, Readonly<Record<number, string>>>> = {
  0: { 0: 'Error', 1: 'Notify' },
  1: { 1: 'Data' },
  2: {
    1: 'Destination Unavailable', 2: 'Destination Available', 3: 'Destination State Audit', 4: 'Signalling Congestion',
    5: 'Destination User Part Unavailable', 6: 'Destination Restricted',
  },
  3: { 1: 'Up', 2: 'Down', 3: 'Heartbeat', 4: 'Up Acknowledgement', 5: 'Down Acknowledgement', 6: 'Heartbeat Acknowledgement' },
  4: { 1: 'Active', 2: 'Inactive', 3: 'Active Acknowledgement', 4: 'Inactive Acknowledgement' },
  9: { 1: 'Registration Request', 2: 'Registration Response', 3: 'Deregistration Request', 4: 'Deregistration Response' },
};

const PARAMETER_NAMES: Readonly<Record<number, string>> = {
  0x0004: 'INFO String', 0x0006: 'Routing Context', 0x0007: 'Diagnostic Info', 0x0009: 'Heartbeat Data', 0x000b: 'Traffic Mode Type',
  0x000c: 'Error Code', 0x000d: 'Status', 0x0011: 'ASP Identifier', 0x0012: 'Affected Point Code', 0x0013: 'Correlation ID',
  0x0200: 'Network Appearance', 0x0204: 'User/Cause', 0x0205: 'Congestion Indications', 0x0206: 'Concerned Destination',
  0x0207: 'Routing Key', 0x0208: 'Registration Result', 0x0209: 'Deregistration Result', 0x020a: 'Local Routing Key Identifier',
  0x020b: 'Destination Point Code', 0x020c: 'Service Indicators', 0x020e: 'Originating Point Code List', 0x0210: 'Protocol Data',
  0x0212: 'Registration Status', 0x0213: 'Deregistration Status',
};
const PARAMETERS_WITH_VALUE = new Set([0x0200, 0x0006, 0x0013]);

class Invalid extends Error {}

export function m3uaText(bytes: readonly number[], size: number): string {
  let text = '';
  const byteAt = (index: number): number => {
    if (index >= bytes.length) throw new LongjmpTruncated();
    return bytes[index];
  };
  const u16 = (index: number): number => (byteAt(index) << 8) | byteAt(index + 1);
  const u32 = (index: number): number => ((byteAt(index) << 24) | (byteAt(index + 1) << 16) | (byteAt(index + 2) << 8) | byteAt(index + 3)) >>> 0;
  const need = (index: number, count: number): void => {
    if (index + count > bytes.length) throw new LongjmpTruncated();
  };
  const hex = (value: number, width: number): string => value.toString(16).padStart(width, '0');
  try {
    try {
      if (size < COMMON_HEADER_BYTES) throw new Invalid();
      need(0, COMMON_HEADER_BYTES);
      if (byteAt(0) !== RELEASE_1_0) return text;
      const messageClass = byteAt(2);
      const dictionary = MESSAGES[messageClass];
      text += `\n\t\t${MESSAGE_CLASSES[messageClass] ?? `Unknown message class ${messageClass}`}`;
      if (dictionary !== undefined) text += ` ${dictionary[byteAt(3)] ?? `Unknown (0x${hex(byteAt(3), 2)})`} Message`;
      const declared = u32(4);
      if (size !== declared) {
        text += `\n\t\t\t@@@@@@ Corrupted length ${declared} of message @@@@@@`;
      } else {
        const start = COMMON_HEADER_BYTES;
        const parameterBytes = declared - COMMON_HEADER_BYTES;
        let cursor = start;
        const end = start + parameterBytes;
        const invalidParameters = (): string => {
          text += INVALID;
          need(start, parameterBytes);
          return text;
        };
        while (cursor < end) {
          if (cursor + PARAMETER_HEADER_BYTES > end) return invalidParameters();
          const tag = u16(cursor);
          text += `\n\t\t\t${PARAMETER_NAMES[tag] ?? `Unknown Parameter (0x${hex(tag, 4)})`}: `;
          const length = u16(cursor + 2);
          if (length < PARAMETER_HEADER_BYTES) return invalidParameters();
          const remainder = (cursor + length - start) % 4;
          const align = remainder ? 4 - remainder : 0;
          need(cursor, length + align);
          const valueSize = length - PARAMETER_HEADER_BYTES;
          if (PARAMETERS_WITH_VALUE.has(tag)) {
            if (valueSize < 4) {
              text += INVALID;
              need(cursor, valueSize);
            } else text += `0x${hex(u32(cursor), 8)}`;
          } else {
            text += `(length ${valueSize + PARAMETER_HEADER_BYTES})`;
          }
          cursor += length + align;
        }
      }
    } catch (error) {
      if (!(error instanceof Invalid)) throw error;
      text += INVALID;
      need(0, size);
    }
  } catch (error) {
    if (error instanceof Truncated) return text + TRUNCATED;
    throw error;
  }
  return text;
}

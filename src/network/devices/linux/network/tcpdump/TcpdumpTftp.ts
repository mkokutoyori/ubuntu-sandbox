import { signalLongjmp } from './TcpdumpTruncated';
import { printableByte } from './TcpdumpHex';

const TFTP_PORT = 69;
const TRUNCATED = ' [|tftp]';
const OPERATIONS: Readonly<Record<number, string>> = { 1: 'RRQ', 2: 'WRQ', 3: 'DATA', 4: 'ACK', 5: 'ERROR', 6: 'OACK' };
const ERRORS: Readonly<Record<number, string>> = {
  0: 'EUNDEF', 1: 'ENOTFOUND', 2: 'EACCESS', 3: 'ENOSPACE', 4: 'EBADOP', 5: 'EBADID', 6: 'EEXISTS', 7: 'ENOUSER',
};

export function isTftpPort(port: number): boolean {
  return port === TFTP_PORT;
}

function zeroTerminated(bytes: readonly number[], at: number, length: number): { text: string; consumed: number } {
  let text = '';
  for (let i = 0; ; i++) {
    if (i >= length || at + i >= bytes.length) return { text, consumed: 0 };
    const byte = bytes[at + i];
    if (byte === 0) return { text, consumed: i + 1 };
    text += printableByte(byte);
  }
}

export function tftpText(bytes: readonly number[], length: number): string {
  let text = `TFTP, length ${length}`;
  if (length < 2) return text + TRUNCATED;
  if (bytes.length < 2) {
    signalLongjmp();
    return text + TRUNCATED;
  }
  const opcode = (bytes[0] << 8) | bytes[1];
  const name = OPERATIONS[opcode] ?? `tftp-#${opcode}`;
  text += `, ${name}`;
  if (OPERATIONS[opcode] === undefined) return text;
  let at = 2;
  let left = length - 2;
  const strings = (): boolean => {
    while (left !== 0) {
      if (bytes[at] !== 0) text += ' ';
      const next = zeroTerminated(bytes, at, left);
      text += next.text;
      if (next.consumed === 0) return false;
      at += next.consumed;
      left -= next.consumed;
    }
    return true;
  };
  switch (opcode) {
    case 1:
    case 2: {
      if (left === 0) return text + TRUNCATED;
      const file = zeroTerminated(bytes, at, left);
      text += ` "${file.text}"`;
      if (file.consumed === 0) return text + TRUNCATED;
      at += file.consumed;
      left -= file.consumed;
      if (left === 0) return text + TRUNCATED;
      const mode = zeroTerminated(bytes, at, left);
      text += ` ${mode.text}`;
      if (mode.consumed === 0) return text + TRUNCATED;
      at += mode.consumed;
      left -= mode.consumed;
      return strings() ? text : text + TRUNCATED;
    }
    case 6:
      return strings() ? text : text + TRUNCATED;
    case 3:
    case 4:
      return left < 2 ? text + TRUNCATED : `${text} block ${(bytes[at] << 8) | bytes[at + 1]}`;
    default: {
      if (left < 2) return text + TRUNCATED;
      const code = (bytes[at] << 8) | bytes[at + 1];
      text += ` ${ERRORS[code] ?? `tftp-err-#${code} "`}`;
      at += 2;
      left -= 2;
      if (left === 0) return text + TRUNCATED;
      const message = zeroTerminated(bytes, at, left);
      text += ` "${message.text}"`;
      return message.consumed === 0 ? text + TRUNCATED : text;
    }
  }
}

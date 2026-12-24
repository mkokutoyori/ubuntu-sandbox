import { hexPrintLines } from './TcpdumpHex';
import { bitTokens, type BitToken } from './TcpdumpTokens';
import { LongjmpTruncated, Truncated } from './TcpdumpTruncated';

const HEADER_BYTES = 24;
const CONTROL_PORT = 3784;
const MULTIHOP_PORT = 4784;
const LAG_PORT = 6784;
const ECHO_PORT = 3785;
const FLAG_AUTHENTICATION = 0x04;
const AUTH_PASSWORD_MIN = 4;
const AUTH_PASSWORD_MAX = 19;
const AUTH_MD5_LENGTH = 24;
const AUTH_MD5_HASH = 16;
const AUTH_SHA1_LENGTH = 28;
const AUTH_SHA1_HASH = 20;
const TRUNCATED = ' [|bfd]';

const AUTHENTICATION_NAMES: Readonly<Record<number, string>> = {
  1: 'Simple Password', 2: 'Keyed MD5', 3: 'Meticulous Keyed MD5', 4: 'Keyed SHA1', 5: 'Meticulous Keyed SHA1',
};
const DIAGNOSTIC_NAMES: Readonly<Record<number, string>> = {
  0: 'No Diagnostic', 1: 'Control Detection Time Expired', 2: 'Echo Function Failed', 3: 'Neighbor Signaled Session Down',
  4: 'Forwarding Plane Reset', 5: 'Path Down', 6: 'Concatenated Path Down', 7: 'Administratively Down', 8: 'Reverse Concatenated Path Down',
};
const PORT_NAMES: Readonly<Record<number, string>> = { [CONTROL_PORT]: 'Control', [MULTIHOP_PORT]: 'Multihop', [LAG_PORT]: 'Lag' };
const STATE_NAMES: Readonly<Record<number, string>> = { 0: 'AdminDown', 1: 'Down', 2: 'Init', 3: 'Up' };
const VERSION_0_FLAGS: readonly BitToken[] = [
  [0x80, 'I Hear You'], [0x40, 'Demand'], [0x20, 'Poll'], [0x10, 'Final'], [0x08, 'Control Plane Independent'],
  [FLAG_AUTHENTICATION, 'Authentication Present'], [0x02, 'Reserved'], [0x01, 'Reserved'],
];
const VERSION_1_FLAGS: readonly BitToken[] = [
  [0x20, 'Poll'], [0x10, 'Final'], [0x08, 'Control Plane Independent'], [FLAG_AUTHENTICATION, 'Authentication Present'],
  [0x02, 'Demand'], [0x01, 'Multipoint'],
];

function u8(bytes: readonly number[], at: number): number {
  if (at < 0 || at >= bytes.length) throw new LongjmpTruncated();
  return bytes[at];
}

function u32(bytes: readonly number[], at: number): number {
  return ((u8(bytes, at) << 24) | (u8(bytes, at + 1) << 16) | (u8(bytes, at + 2) << 8) | u8(bytes, at + 3)) >>> 0;
}

function hex(value: number, width: number): string {
  return value.toString(16).padStart(width, '0');
}

function hexRun(bytes: readonly number[], at: number, length: number): string {
  let text = '';
  for (let i = 0; i < length; i++) text += hex(u8(bytes, at + i), 2);
  return text;
}

function milliseconds(bytes: readonly number[], at: number): string {
  return String(Math.floor(u32(bytes, at) / 1000)).padStart(4, ' ');
}

function authenticationText(bytes: readonly number[]): string {
  const printed = { text: '' };
  try {
    return authenticationBody(bytes, printed);
  } catch (error) {
    if (error instanceof Truncated) error.partial = printed.text;
    throw error;
  }
}

function authenticationBody(bytes: readonly number[], printed: { text: string }): string {
  let at = HEADER_BYTES;
  u8(bytes, at + 3);
  const type = u8(bytes, at);
  const length = u8(bytes, at + 1);
  let text = `\n\tAuthentication: ${AUTHENTICATION_NAMES[type] ?? 'Unknown'} (${type}), length: ${length}`;
  printed.text = text;
  at += 2;
  text += `\n\t  Auth Key ID: ${u8(bytes, at)}`;
  printed.text = text;
  switch (type) {
    case 1:
      if (length < AUTH_PASSWORD_MIN || length > AUTH_PASSWORD_MAX) return `${text}[invalid length ${length}]`;
      at += 1;
      text += ', Password: ';
      printed.text = text;
      for (let i = 0; i < length - 3; i++) {
        const byte = u8(bytes, at + i);
        text += byte >= 0x20 && byte <= 0x7e ? String.fromCharCode(byte) : `\\${byte.toString(8).padStart(3, '0')}`;
        printed.text = text;
      }
      return text;
    case 2: case 3:
      if (length !== AUTH_MD5_LENGTH) return `${text}[invalid length ${length}]`;
      at += 2;
      text += `, Sequence Number: 0x${hex(u32(bytes, at), 8)}`;
      printed.text = text;
      return `${text}\n\t  Digest: ${hexRun(bytes, at + 4, AUTH_MD5_HASH)}`;
    case 4: case 5:
      if (length !== AUTH_SHA1_LENGTH) return `${text}[invalid length ${length}]`;
      at += 2;
      text += `, Sequence Number: 0x${hex(u32(bytes, at), 8)}`;
      printed.text = text;
      return `${text}\n\t  Hash: ${hexRun(bytes, at + 4, AUTH_SHA1_HASH)}`;
    default:
      return text;
  }
}

function controlText(bytes: readonly number[], length: number, port: number, verbose: number): string {
  const versionAndDiagnostic = u8(bytes, 0);
  const version = (versionAndDiagnostic & 0xe0) >> 5;
  const flags = u8(bytes, 1);
  u32(bytes, HEADER_BYTES - 4);
  if (version !== 0 && version !== 1) {
    return `BFDv${version}, Control, length: ${length}${verbose >= 1 ? hexPrintLines(bytes.slice(0, length), '\n\t') : ''}`;
  }
  const flagTokens = version === 0 ? VERSION_0_FLAGS : VERSION_1_FLAGS;
  const flagNames = bitTokens(flagTokens, version === 0 ? flags : flags & 0x3f);
  const portName = PORT_NAMES[port] ?? `unknown (${port})`;
  const stateName = STATE_NAMES[(flags & 0xc0) >> 6] ?? `unknown (${(flags & 0xc0) >> 6})`;
  const diagnostic = versionAndDiagnostic & 0x1f;
  const diagnosticName = DIAGNOSTIC_NAMES[diagnostic] ?? 'unknown';
  if (verbose < 1) {
    return version === 0
      ? `BFDv0, Control, Flags: [${flagNames}], length: ${length}`
      : `BFDv1, ${portName}, State ${stateName}, Flags: [${flagNames}], length: ${length}`;
  }
  let text = '';
  try {
    const multiplier = u8(bytes, 2);
    text = version === 0
      ? `BFDv0, length: ${length}\n\tControl, Flags: [${flagNames}], Diagnostic: ${diagnosticName} (0x${hex(diagnostic, 2)})`
      : `BFDv1, length: ${length}\n\t${portName}, State ${stateName}, Flags: [${flagNames}], Diagnostic: ${diagnosticName} (0x${hex(diagnostic, 2)})`;
    text += `\n\tDetection Timer Multiplier: ${multiplier} (${Math.floor((multiplier * u32(bytes, 12)) / 1000)} ms Detection time), BFD Length: ${u8(bytes, 3)}`;
    text += `\n\tMy Discriminator: 0x${hex(u32(bytes, 4), 8)}, Your Discriminator: 0x${hex(u32(bytes, 8), 8)}`;
    text += `\n\t  Desired min Tx Interval:    ${milliseconds(bytes, 12)} ms`;
    text += `\n\t  Required min Rx Interval:   ${milliseconds(bytes, 16)} ms`;
    text += `\n\t  Required min Echo Interval: ${milliseconds(bytes, 20)} ms`;
    if ((flags & FLAG_AUTHENTICATION) !== 0) text += authenticationText(bytes);
    return text;
  } catch (error) {
    if (error instanceof Truncated) error.partial = text + error.partial;
    throw error;
  }
}

export function isBfdPort(port: number): boolean {
  return port === CONTROL_PORT || port === MULTIHOP_PORT || port === LAG_PORT || port === ECHO_PORT;
}

export function bfdText(bytes: readonly number[], length: number, port: number, verbose: number): string {
  if (port === ECHO_PORT) return `BFD, Echo, length: ${length}${verbose >= 1 ? hexPrintLines(bytes.slice(0, length), '\n\t') : ''}`;
  try {
    return controlText(bytes, length, port, verbose);
  } catch (error) {
    if (!(error instanceof Truncated)) throw error;
    return error.partial + TRUNCATED;
  }
}

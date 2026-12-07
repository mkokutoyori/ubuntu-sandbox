import { bgpText } from './TcpdumpBgp';
import { tcpdumpBuild } from './TcpdumpBuild';
import { ldpText } from './TcpdumpLdp';
import { BEEP_PORT, beepText } from './TcpdumpBeep';
import { RPKI_RTR_PORT, rpkiRtrText } from './TcpdumpRpkiRtr';
import { REDIS_PORT, respText } from './TcpdumpResp';
import { MSDP_PORT, msdpText } from './TcpdumpMsdp';
import { OPENFLOW_PORT_IANA, OPENFLOW_PORT_OLD } from './TcpdumpOpenflow';
import { PPTP_PORT, pptpText } from './TcpdumpPptp';
import { telnetText } from './TcpdumpTelnet';
import { signalLongjmp } from './TcpdumpTruncated';
const HTTP_COMMANDS = new Set([
  'GET', 'PUT', 'COPY', 'HEAD', 'LOCK', 'MOVE', 'POLL', 'POST', 'BCOPY', 'BMOVE', 'MKCOL', 'TRACE', 'LABEL', 'MERGE', 'DELETE',
  'SEARCH', 'UNLOCK', 'REPORT', 'UPDATE', 'NOTIFY', 'BDELETE', 'CONNECT', 'OPTIONS', 'CHECKIN', 'PROPFIND', 'CHECKOUT', 'CCM_POST',
  'SUBSCRIBE', 'PROPPATCH', 'BPROPFIND', 'BPROPPATCH', 'UNCHECKOUT', 'MKACTIVITY', 'MKWORKSPACE', 'UNSUBSCRIBE', 'RPC_CONNECT',
  'VERSION-CONTROL', 'BASELINE-CONTROL',
]);

const RTSP_COMMANDS = new Set([
  'DESCRIBE', 'ANNOUNCE', 'GET_PARAMETER', 'OPTIONS', 'PAUSE', 'PLAY', 'RECORD', 'REDIRECT', 'SETUP', 'SET_PARAMETER', 'TEARDOWN',
]);

const SIP_COMMANDS = new Set([
  'ACK', 'BYE', 'CANCEL', 'DO', 'INFO', 'INVITE', 'MESSAGE', 'NOTIFY', 'OPTIONS', 'PRACK', 'QAUTH', 'REFER', 'REGISTER', 'SPRACK', 'SUBSCRIBE', 'UPDATE',
  'PUBLISH',
]);

const MAXIMUM_TOKEN = 128;
const MAXIMUM_RESET_DATA = 100;

function printable(code: number): boolean {
  return code >= 0x20 && code <= 0x7e;
}

function fetchToken(bytes: readonly number[], start: number, length: number): { token: string; next: number } | null {
  let at = start;
  let token = '';
  for (; at < length; at++) {
    if (at >= bytes.length) return null;
    const c = bytes[at];
    if (c >= 0x80) return null;
    if (c === 0x20 || c === 0x09 || c === 0x0d || c === 0x0a) break;
    if (!printable(c)) return null;
    if (token.length + 2 > MAXIMUM_TOKEN) return null;
    token += String.fromCharCode(c);
  }
  if (token.length === 0) return null;
  for (; at < length; at++) {
    if (at >= bytes.length) break;
    const c = bytes[at];
    if (c === 0x0d || c === 0x0a || !printable(c)) break;
    if (c !== 0x20 && c !== 0x09) break;
  }
  return { token, next: at };
}

function textLine(name: string, bytes: readonly number[], prefix: string, start: number, length: number): { text: string; next: number } {
  let at = start;
  while (at < length) {
    if (at >= bytes.length) return { text: ` [|${name.toLowerCase()}]`, next: 0 };
    const c = bytes[at];
    if (c === 0x0a) return { text: prefix + latin(bytes, start, at), next: at + 1 };
    if (c === 0x0d) {
      if (at + 1 >= length) return { text: '', next: 0 };
      if (at + 1 >= bytes.length) return { text: ` [|${name.toLowerCase()}]`, next: 0 };
      if (bytes[at + 1] === 0x0a) return { text: prefix + latin(bytes, start, at), next: at + 2 };
      return { text: '', next: 0 };
    }
    if (!printable(c) && c !== 0x09) return { text: '', next: 0 };
    at++;
  }
  return { text: `${prefix}${latin(bytes, start, at)} [|${name.toLowerCase()}]`, next: 0 };
}

function latin(bytes: readonly number[], from: number, to: number): string {
  return bytes.slice(from, to).map(b => String.fromCharCode(b)).join('');
}

function textProtocol(
  name: string, bytes: readonly number[], length: number, commands: ReadonlySet<string> | null, verbose: number,
): string {
  let printThis = false;
  if (commands !== null) {
    const first = fetchToken(bytes, 0, length);
    if (first !== null) {
      if (commands.has(first.token.toUpperCase())) printThis = true;
      const second = fetchToken(bytes, first.next, length);
      if (second !== null && /^\d{3}$/.test(second.token)) printThis = true;
    }
  } else {
    printThis = true;
  }
  let text = name;
  if (!printThis) return text;
  if (verbose > 0) {
    text += `, length: ${length}`;
    for (let at = 0; at < length;) {
      const line = textLine(name, bytes, '\n\t', at, length);
      text += line.text;
      if (line.next === 0) break;
      at = line.next;
    }
  } else {
    text += textLine(name, bytes, ': ', 0, length).text;
  }
  return text;
}

function sshVersion(bytes: readonly number[], length: number): string {
  const byteAt = (index: number): number | null => {
    if (index < bytes.length) return bytes[index];
    signalLongjmp();
    return null;
  };
  for (let index = 0; index < 4; index++) {
    const c = byteAt(index);
    if (c === null) return ' [|ssh]';
    if (c !== 'SSH-'.charCodeAt(index)) return '';
  }
  for (let at = 4; at < length; at++) {
    const c = byteAt(at);
    if (c === null) return ' [|ssh]';
    if (c === 0x0a) return `: SSH: ${latin(bytes, 0, at)}`;
    if (c === 0x0d) {
      if (at + 1 >= length) return '';
      const next = byteAt(at + 1);
      if (next === null) return ' [|ssh]';
      return next === 0x0a ? `: SSH: ${latin(bytes, 0, at)}` : '';
    }
    if (!printable(c)) return '';
  }
  return '';
}

export function sipText(bytes: readonly number[], length: number, verbose: number): string {
  return textProtocol('SIP', bytes, length, SIP_COMMANDS, verbose);
}

export function resetDataText(bytes: readonly number[], length: number): string {
  let text = length <= bytes.length ? ' [RST' : ' [!RST';
  let count = length;
  if (count > MAXIMUM_RESET_DATA) {
    count = MAXIMUM_RESET_DATA;
    text += '+';
  }
  text += ' ';
  for (let at = 0; at < count && at < bytes.length; at++) {
    let c = bytes[at];
    if (c >= 0x80) {
      c &= 0x7f;
      text += 'M-';
    }
    if (!printable(c)) {
      c ^= 0x40;
      text += '^';
    }
    text += String.fromCharCode(c);
  }
  return `${text}]`;
}

export function tcpApplicationText(
  sourcePort: number, destinationPort: number, bytes: readonly number[], length: number, verbose: number, name: (address: string) => string,
  printPacket: (packet: readonly number[], packetLength: number) => string,
  printOpenflow: (packet: readonly number[], packetLength: number) => string,
  printNetbios: (kind: 'nbt' | 'smb', packet: readonly number[], packetLength: number) => string,
): string | null {
  const on = (port: number): boolean => sourcePort === port || destinationPort === port;
  if (on(23)) return telnetText(bytes, length);
  if (on(25)) return `: ${textProtocol('SMTP', bytes, length, null, verbose)}`;
  if (on(43)) return `: ${textProtocol('WHOIS', bytes, length, null, verbose)}`;
  if (on(179)) return bgpText(bytes, verbose, name);
  if (on(PPTP_PORT)) return pptpText(bytes, verbose);
  if (on(REDIS_PORT)) return respText(bytes, length);
  if (on(22)) return sshVersion(bytes, length);
  if (tcpdumpBuild.smb && on(139)) return printNetbios('nbt', bytes, length);
  if (tcpdumpBuild.smb && on(445)) return printNetbios('smb', bytes, length);
  if (on(BEEP_PORT)) return beepText(bytes, length);
  if (on(OPENFLOW_PORT_OLD) || on(OPENFLOW_PORT_IANA)) return printOpenflow(bytes, length);
  if (on(21)) return `: ${textProtocol('FTP', bytes, length, null, verbose)}`;
  if (on(80) || on(8080)) return `: ${textProtocol('HTTP', bytes, length, HTTP_COMMANDS, verbose)}`;
  if (on(554) || on(8554)) return `: ${textProtocol('RTSP', bytes, length, RTSP_COMMANDS, verbose)}`;
  if (on(MSDP_PORT)) return msdpText(bytes, length, verbose, name, printPacket);
  if (on(RPKI_RTR_PORT)) return rpkiRtrText(bytes, length, verbose, name);
  if (on(646)) return `: ${ldpText(bytes, length, verbose, name)}`;
  return null;
}

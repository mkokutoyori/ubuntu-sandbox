const IAC = 255;
const SE = 240;
const SB = 250;
const FIRST_COMMAND = 236;
const TELNET_PORT = 23;

const COMMANDS: readonly string[] = [
  'EOF', 'SUSP', 'ABORT', 'EOR', 'SE', 'NOP', 'DMARK', 'BRK', 'IP', 'AO', 'AYT', 'EC', 'EL', 'GA', 'SB', 'WILL', 'WONT', 'DO', 'DONT', 'IAC',
];
const OPTIONS: readonly string[] = [
  'BINARY', 'ECHO', 'RCP', 'SUPPRESS GO AHEAD', 'NAME', 'STATUS', 'TIMING MARK', 'RCTE', 'NAOL', 'NAOP', 'NAOCRD', 'NAOHTS', 'NAOHTD', 'NAOFFD',
  'NAOVTS', 'NAOVTD', 'NAOLFD', 'EXTEND ASCII', 'LOGOUT', 'BYTE MACRO', 'DATA ENTRY TERMINAL', 'SUPDUP', 'SUPDUP OUTPUT', 'SEND LOCATION',
  'TERMINAL TYPE', 'END OF RECORD', 'TACACS UID', 'OUTPUT MARKING', 'TTYLOC', '3270 REGIME', 'X.3 PAD', 'NAWS', 'TSPEED', 'LFLOW', 'LINEMODE',
  'XDISPLOC', 'OLD-ENVIRON', 'AUTHENTICATION', 'ENCRYPT', 'NEW-ENVIRON',
];
const QUALIFIERS: readonly string[] = ['IS', 'SEND', 'INFO'];
const AUTHENTICATION_COMMANDS: readonly string[] = ['IS', 'SEND', 'REPLY', 'NAME'];
const AUTHENTICATION_TYPES: ReadonlyArray<string | null> = [
  'NULL', 'KERBEROS_V4', 'KERBEROS_V5', 'SPX', 'MINK', 'SRP', 'RSA', 'SSL', null, null, 'LOKI', 'SSA', 'KEA_SJ', 'KEA_SJ_INTEG', 'DSS', 'NTLM',
];
const ENCRYPTION_COMMANDS: readonly string[] = ['IS', 'SUPPORT', 'REPLY', 'START', 'END', 'REQUEST-START', 'REQUEST-END', 'END_KEYID', 'DEC_KEYID'];
const ENCRYPTION_TYPES: ReadonlyArray<string | null> = [
  'NULL', 'DES_CFB64', 'DES_OFB64', 'DES3_CFB64', 'DES3_OFB64', null, 'CAST5_40_CFB64', 'CAST5_40_OFB64', 'CAST128_CFB64', 'CAST128_OFB64',
];
const OPTION_AUTHENTICATION = 37;
const OPTION_ENCRYPTION = 38;

export function isTelnetPort(port: number): boolean {
  return port === TELNET_PORT;
}

function alternateHex(value: number): string {
  return value === 0 ? '0' : `0x${value.toString(16)}`;
}

function nameOrNumber(value: number, names: ReadonlyArray<string | null>): string {
  return names[value] ?? alternateHex(value);
}

function parse(bytes: readonly number[], start: number, length: number, print: boolean): { used: number; text: string } | null {
  let at = start;
  let left = length;
  let text = '';
  const fetch = (): number | null => {
    if (left < 1 || at >= bytes.length) return null;
    left -= 1;
    return bytes[at++];
  };
  if (fetch() !== IAC) return null;
  const command = fetch();
  if (command === null) return null;
  if (command === IAC) return { used: at - start, text: print ? 'IAC IAC' : '' };
  const index = command - FIRST_COMMAND;
  if (index < 0 || index > IAC - FIRST_COMMAND) return null;
  if (command < 250 || command > 254) return { used: at - start, text: COMMANDS[index] };
  const option = fetch();
  if (option === null) return null;
  text += option < OPTIONS.length ? `${COMMANDS[index]} ${OPTIONS[option]}` : `${COMMANDS[index]} ${alternateHex(option)}`;
  if (command !== SB) return { used: at - start, text };
  let end = at;
  while (left > end + 1 - at) {
    if (bytes[end] === IAC && bytes[end + 1] === SE) break;
    end += 1;
  }
  if (bytes[end] !== IAC) return null;
  let tables: [ReadonlyArray<string | null>, ReadonlyArray<string | null>] = [QUALIFIERS, []];
  if (option === OPTION_AUTHENTICATION) tables = [AUTHENTICATION_COMMANDS, AUTHENTICATION_TYPES];
  else if (option === OPTION_ENCRYPTION) tables = [ENCRYPTION_COMMANDS, ENCRYPTION_TYPES];
  if (end > at) {
    const first = fetch();
    if (first === null) return null;
    text += ` ${nameOrNumber(first, tables[0])}`;
    if (option === OPTION_AUTHENTICATION || option === OPTION_ENCRYPTION) {
      if (end > at) {
        const second = fetch();
        if (second === null) return null;
        text += ` ${nameOrNumber(second, tables[1])}`;
      }
    }
  }
  while (end > at) {
    const value = fetch();
    if (value === null) return null;
    text += ` ${alternateHex(value)}`;
  }
  text += ' SE';
  at += 2;
  return { used: at - start, text: print ? text : '' };
}

export function telnetText(bytes: readonly number[], length: number): string {
  let text = '';
  let first = true;
  let at = 0;
  let left = length;
  while (left > 0 && bytes[at] === IAC) {
    const measured = parse(bytes, at, left, false);
    if (measured === null) break;
    const printed = parse(bytes, at, left, true);
    text += `${first ? ' [telnet ' : ', '}${printed?.text ?? ''}`;
    first = false;
    at += measured.used;
    left -= measured.used;
  }
  return first ? '' : `${text}]`;
}

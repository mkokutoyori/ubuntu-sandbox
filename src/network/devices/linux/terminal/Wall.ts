import { getoptDiagnostic, shortOptions, type LongOption } from '../commands/Getopt';
import { Streams, usageFailure, type CoreutilsRun } from '../coreutils/CoreutilsKit';

const LONG_OPTIONS: readonly LongOption[] = [
  { name: 'nobanner', letter: 'n', takesArgument: false },
  { name: 'timeout', letter: 't', takesArgument: true },
  { name: 'group', letter: 'g', takesArgument: true },
  { name: 'version', letter: 'V', takesArgument: false },
  { name: 'help', letter: 'h', takesArgument: false },
];

const TERM_WIDTH = 79;
const BLANK_LINE = `${' '.repeat(TERM_WIDTH)}\r\n`;

const HELP = [
  '',
  'Usage:',
  ' wall [options] [<file> | <message>]',
  '',
  'Write a message to all users.',
  '',
  'Options:',
  ' -g, --group <group>     only send message to group',
  ' -n, --nobanner          do not print banner, works only for root',
  ' -t, --timeout <timeout> write timeout in seconds',
  '',
  ' -h, --help               display this help',
  ' -V, --version            display version',
  '',
  'For more details see wall(1).',
  '',
].join('\n');

export interface WallRecipient {
  readonly user: string;
  readonly tty: string;
}

export interface WallHost {
  readonly uid: number;
  readonly gid: number;
  readonly egid: number;
  loginName(): string | null;
  hostname(): string;
  standardOutputTty(): string | null;
  now(): string;
  stdin(): string;
  fileExists(path: string): boolean;
  readFile(path: string): string | null;
  groupId(name: string): number | null;
  groupExists(gid: number): boolean;
  primaryGroup(user: string): number | null;
  groupsOf(user: string): readonly number[];
  recipients(): readonly WallRecipient[];
  mayWrite(tty: string): boolean;
  write(tty: string, text: string): void;
}

function careful(byte: number): string {
  if ((byte >= 0x20 && byte < 0x7f) || byte === 0x07 || byte === 0x09 || byte === 0x0d || byte === 0x0a) return String.fromCharCode(byte);
  if (byte > 0x7f) return `\\${byte.toString(8).padStart(3, ' ')}`;
  return `^${String.fromCharCode(byte ^ 0x40)}`;
}

function fromInput(text: string): string {
  let out = '';
  for (const line of text.split(/(?<=\n)/)) {
    let column = 0;
    for (const byte of new TextEncoder().encode(line)) {
      if (column === TERM_WIDTH || byte === 0x0a) {
        out += `${' '.repeat(Math.max(0, TERM_WIDTH - column))}\r\n`;
        column = 0;
      }
      if (byte === 0x09) column += 7 - (column % 8);
      if (byte !== 0x0a) out += careful(byte);
      column++;
    }
  }
  return out;
}

function banner(host: WallHost, streams: Streams): string {
  let whom = host.loginName();
  if (whom === null) {
    whom = '<someone>';
    streams.diagnostic('wall: cannot get passwd uid');
  }
  const terminal = host.standardOutputTty();
  const where = terminal === null ? 'somewhere' : terminal.replace(/^\/dev\//, '');
  const title = `Broadcast message from ${whom}@${host.hostname()} (${where}) (${host.now()}):`.slice(0, TERM_WIDTH).padEnd(TERM_WIDTH);
  return `\r${' '.repeat(TERM_WIDTH)}\r\n${title}\x07\x07\r\n`;
}

export function runWall(args: readonly string[], host: WallHost): CoreutilsRun {
  const streams = new Streams();
  let printBanner = true;
  let group: number | null = null;
  const operands: string[] = [];
  for (const item of shortOptions(args, 'nt:g:Vh', LONG_OPTIONS)) {
    if (item.kind === 'operand') { operands.push(item.value); continue; }
    if (item.kind !== 'option') return usageFailure('wall', getoptDiagnostic('wall', item));
    switch (item.letter) {
      case 'n':
        if (host.uid === 0) printBanner = false;
        else streams.diagnostic('wall: --nobanner is available only for root');
        break;
      case 't': {
        const value = item.argument ?? '';
        if (!/^\d+$/.test(value) || Number(value) > 0xffffffff) {
          streams.diagnostic(`wall: invalid timeout argument: '${value}'`);
          streams.exitCode = 1;
          return streams.result();
        }
        if (Number(value) < 1) {
          streams.diagnostic(`wall: invalid timeout argument: ${value}`);
          streams.exitCode = 1;
          return streams.result();
        }
        break;
      }
      case 'g': {
        const value = item.argument ?? '';
        const named = host.groupId(value);
        if (named !== null) { group = named; break; }
        if (!/^\d+$/.test(value) || Number(value) > 0xffffffff) {
          streams.diagnostic(`wall: invalid group argument: '${value}'`);
          streams.exitCode = 1;
          return streams.result();
        }
        if (!host.groupExists(Number(value))) {
          streams.diagnostic(`wall: ${value}: unknown gid`);
          streams.exitCode = 1;
          return streams.result();
        }
        group = Number(value);
        break;
      }
      case 'V':
        streams.stdout('wall from util-linux 2.37.2\n');
        return streams.result();
      case 'h':
        streams.stdout(HELP);
        return streams.result();
      default:
        break;
    }
  }
  let message = printBanner ? banner(host, streams) : '';
  message += BLANK_LINE;
  if (operands.length === 1 && host.fileExists(operands[0]) || operands.length === 0) {
    const name = operands[0];
    let input: string;
    if (name === undefined) {
      input = host.stdin();
    } else {
      if (host.uid !== 0 && host.gid !== host.egid) {
        streams.diagnostic(`wall: will not read ${name} - use stdin.`);
        streams.exitCode = 1;
        return streams.result();
      }
      const read = host.readFile(name);
      if (read === null) {
        streams.diagnostic(`wall: cannot open ${name}: Permission denied`);
        streams.exitCode = 1;
        return streams.result();
      }
      input = read;
    }
    message += fromInput(input);
  } else {
    message += `${operands.join(' ')}\r\n`;
  }
  message += BLANK_LINE;
  for (const recipient of host.recipients()) {
    if (recipient.user === '' || recipient.tty === '' || recipient.tty.startsWith(':')) continue;
    if (group !== null) {
      const primary = host.primaryGroup(recipient.user);
      if (primary === null) continue;
      if (primary !== group && !host.groupsOf(recipient.user).includes(group)) continue;
    }
    if (!host.mayWrite(recipient.tty)) continue;
    host.write(recipient.tty, message);
  }
  return streams.result();
}

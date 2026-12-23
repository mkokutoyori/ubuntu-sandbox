const VERSION = '4.4.1';
const BANNER = [
  `Internet Systems Consortium DHCP Client ${VERSION}`,
  'Copyright 2004-2018 Internet Systems Consortium.',
  'All rights reserved.',
  'For info, please visit https://www.isc.org/software/dhcp/',
];
const USAGE_BODY = [
  '[-4|-6] [-SNTPRI1dvrxi] [-nw] [-p <port>] [-D LL|LLT]',
  '                [--dad-wait-time <seconds>] [--prefix-len-hint <length>]',
  '                [--decline-wait-time <seconds>]',
  '                [--address-prefix-len <length>]',
  '                [-s server-addr] [-cf config-file]',
  '                [-df duid-file] [-lf lease-file]',
  '                [-pf pid-file] [--no-pid] [-e VAR=val]',
  '                [-sf script-file] [interface]*',
].join('\n');
const USAGE_TAIL = '{--version|--help|-h}';

export const DHCLIENT_HELP_TEXT = `Usage: dhclient ${USAGE_BODY}\n       dhclient ${USAGE_TAIL}`;
const BUG_NOTICE = [
  '',
  'If you think you have received this message due to a bug rather',
  'than a configuration issue please read the section on submitting',
  'bugs on either our web page at www.isc.org or in the README file',
  'before submitting a bug.  These pages explain the proper',
  'process and the information we find helpful for debugging.',
  '',
  'exiting.',
];

const ARGUMENT_OPTIONS: ReadonlySet<string> = new Set(['-p', '-pf', '-cf', '-df', '-lf', '-sf', '-s', '-g', '-e', '-D']);
const NON_NEGATIVE_OPTIONS: ReadonlySet<string> = new Set(['--dad-wait-time', '--prefix-len-hint', '--address-prefix-len', '--decline-wait-time']);
const IPV6_ONLY_OPTIONS: ReadonlySet<string> = new Set(['-S', '-N', '-T', '-P', '-R']);

export interface DhclientRun {
  readonly kind: 'run';
  readonly verbose: boolean;
  readonly release: boolean;
  readonly exitWithoutRelease: boolean;
  readonly v6: boolean;
  readonly stateless: boolean;
  readonly server?: string;
  readonly configFile?: string;
  readonly interfaces: readonly string[];
}

export interface DhclientText {
  readonly kind: 'text';
  readonly text: string;
}

export type DhclientInvocation = DhclientRun | DhclientText;

class DhclientFatal extends Error {
  constructor(readonly lines: readonly string[]) { super(lines.join('\n')); }
}

function fatal(message: string): DhclientFatal {
  return new DhclientFatal([message, ...BUG_NOTICE]);
}

function usage(message: string): DhclientFatal {
  return new DhclientFatal([...BANNER, message, `Usage: dhclient ${USAGE_BODY}`, `       dhclient ${USAGE_TAIL}`, ...BUG_NOTICE]);
}

function validPort(value: string): void {
  if (!/^[+-]?\d+$/.test(value)) throw fatal(`Invalid port number specification: ${value}`);
  const port = Number(value);
  if (port < 1 || port > 65535) throw fatal('Port number specified is out of range (1-65535).');
}

export function parseDhclientArguments(args: readonly string[]): DhclientInvocation {
  for (const arg of args) {
    if (arg === '--version') return { kind: 'text', text: `isc-dhclient-${VERSION}` };
    if (arg === '--help' || arg === '-h') return { kind: 'text', text: DHCLIENT_HELP_TEXT };
  }
  try {
    return parse(args);
  } catch (error) {
    if (error instanceof DhclientFatal) return { kind: 'text', text: error.lines.join('\n') };
    throw error;
  }
}

function parse(args: readonly string[]): DhclientRun {
  let family: 4 | 6 | undefined;
  let release = false;
  let exitWithoutRelease = false;
  let verbose = false;
  let stateless = false;
  let noInterfaces = false;
  let prefixDelegation = false;
  let server: string | undefined;
  let configFile: string | undefined;
  const interfaces: string[] = [];
  const noArgument = (option: string): DhclientFatal => usage(`No argument for command: ${option}`);
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    const value = (): string => {
      if (index + 1 >= args.length) throw noArgument(arg);
      index += 1;
      return args[index];
    };
    if (arg === '-r') release = true;
    else if (arg === '-x') { release = false; exitWithoutRelease = true; }
    else if (arg === '-4') {
      if (family === 6) throw fatal('Client can only do v4 or v6, not both.');
      family = 4;
    } else if (arg === '-6') {
      if (family === 4) throw fatal('Client can only do v4 or v6, not both.');
      family = 6;
    } else if (IPV6_ONLY_OPTIONS.has(arg)) {
      if (family === 4) throw usage(`Command not used for DHCPv4: ${arg}`);
      family = 6;
      if (arg === '-S') stateless = true;
      if (arg === '-P') prefixDelegation = true;
    } else if (arg === '-p') validPort(value());
    else if (arg === '-cf') configFile = value();
    else if (arg === '-s') server = value();
    else if (ARGUMENT_OPTIONS.has(arg)) {
      const given = value();
      if (arg === '-D' && !/^(?:LL|LLT)$/i.test(given)) throw usage(`Unknown argument to -D: ${given}`);
    } else if (NON_NEGATIVE_OPTIONS.has(arg)) {
      const given = value();
      if (!/^[+]?\d+$/.test(given)) throw usage(`Invalid value for ${arg}: ${given}`);
    } else if (arg === '-n') noInterfaces = true;
    else if (arg === '-v') verbose = true;
    else if (arg === '-1' || arg === '-q' || arg === '-nw' || arg === '-w' || arg === '-d' || arg === '-i' || arg === '-I' || arg === '--no-pid') continue;
    else if (arg.startsWith('-')) throw usage(`Unknown command: ${arg}`);
    else if (noInterfaces) throw usage(`No interfaces command -n and  requested interface ${arg}`);
    else interfaces.push(arg);
  }
  if (prefixDelegation && interfaces.length !== 1) throw usage('PD -P only supports one requested interface');
  return { kind: 'run', verbose, release, exitWithoutRelease, v6: family === 6, stateless, server, configFile, interfaces };
}

export function dhclientFatalText(message: string): string {
  return fatal(message).lines.join('\n');
}

export function isDhclientFailure(text: string): boolean {
  return text.endsWith(dhclientFatalText('').trimStart()) || /^(Usage|Unknown command|Invalid value|Command not used)/.test(text);
}

import { applyOutputToggles } from '../netsnmp/NetSnmpOutput';
import { NET_SNMP_VERSION, logOptionsUsage, outputOptionsUsage } from '../netsnmp/NetSnmpArguments';
import { emptyTrapdConfig, parseLogOption, type TrapdConfig } from './TrapdConfig';

const OPTION_LETTERS = 'aAc:CdD::efF:g:hHI:L:m:M:no:O:Ptu:vx:X-:';
const USAGE_TAB = '\t\t\t';

export interface SnmptrapdCommandLine {
  readonly base: TrapdConfig;
  readonly foreground: boolean;
  readonly configFiles: readonly string[];
  readonly readDefaultConfigs: boolean;
  readonly dropAuthFailure: boolean;
  readonly syslogDisabled: boolean;
  readonly numericAddresses: boolean;
  readonly formatOverride: string | null;
  readonly cliLogging: boolean;
  readonly listen: readonly string[];
}

export type SnmptrapdArgumentsOutcome =
  | { readonly kind: 'exit'; readonly stdout: string; readonly stderr: string; readonly exitCode: number }
  | { readonly kind: 'run'; readonly commandLine: SnmptrapdCommandLine; readonly stderr: readonly string[] };

export function snmptrapdVersionText(): string {
  return [
    '',
    `NET-SNMP Version:  ${NET_SNMP_VERSION}`,
    'Web:               http://www.net-snmp.org/',
    'Email:             net-snmp-coders@lists.sourceforge.net',
    '',
    '',
  ].join('\n');
}

export function snmptrapdUsageText(): string {
  return [
    'Usage: snmptrapd [OPTIONS] [LISTENING ADDRESSES]',
    '',
    `\tNET-SNMP Version:  ${NET_SNMP_VERSION}`,
    '\tWeb:      http://www.net-snmp.org/',
    '\tEmail:    net-snmp-coders@lists.sourceforge.net',
    '',
    '  -a\t\t\tignore authentication failure traps',
    '  -A\t\t\tappend to log file rather than truncating it',
    '  -c FILE\t\tread FILE as a configuration file',
    '  -C\t\t\tdo not read the default configuration files',
    '  -d\t\t\tdump sent and received SNMP packets',
    '  -D[TOKEN[,...]]\t\tturn on debugging output for the specified TOKENs',
    '\t\t\t   (ALL gives extremely verbose debugging output)',
    '  -f\t\t\tdo not fork from the shell',
    '  -F FORMAT\t\tuse specified format for logging to standard error',
    '  -g GID\t\tchange to this numeric gid after opening',
    '\t\t\t  transport endpoints',
    '  -h, --help\t\tdisplay this usage message',
    '  -H\t\t\tdisplay configuration file directives understood',
    '  -m MIBLIST\t\tuse MIBLIST instead of the default MIB list',
    '  -M DIRLIST\t\tuse DIRLIST as the list of locations',
    '\t\t\t  to look for MIBs',
    '  -n\t\t\tuse numeric addresses instead of attempting',
    '\t\t\t  hostname lookups (no DNS)',
    '  -p FILE\t\tstore process id in FILE',
    '  -t\t\t\tPrevent traps from being logged to syslog',
    '  -u UID\t\tchange to this uid (numeric or textual) after',
    '\t\t\t  opening transport endpoints',
    '  -v, --version\t\tdisplay version information',
    '  -x ADDRESS\t\tuse ADDRESS as AgentX address',
    "  -X\t\t\tdon't become a subagent",
    '  -O <OUTOPTS>\t\ttoggle options controlling output display',
    ...outputOptionsUsage(USAGE_TAB),
    '  -L <LOGOPTS>\t\ttoggle options controlling where to log to',
    ...logOptionsUsage(USAGE_TAB),
    '',
  ].join('\n');
}

const WITHDRAWN: Readonly<Record<string, string>> = {
  o: 'Warning: -o option has been withdrawn; use -Lf <file> instead',
  P: 'Warning: -P option has been withdrawn; use -f -Le instead',
};

function stop(stdout: string, stderr: string, exitCode: number): SnmptrapdArgumentsOutcome {
  return { kind: 'exit', stdout, stderr, exitCode };
}

function stopWithUsage(prefix: string): SnmptrapdArgumentsOutcome {
  return stop('', `${prefix}${snmptrapdUsageText()}`, 1);
}

export function parseSnmptrapdArguments(argv: readonly string[]): SnmptrapdArgumentsOutcome {
  const base = emptyTrapdConfig();
  const configFiles: string[] = [];
  const operands: string[] = [];
  let foreground = false;
  let readDefaultConfigs = true;
  let dropAuthFailure = false;
  let syslogDisabled = false;
  let numericAddresses = false;
  let formatOverride: string | null = null;
  let cliLogging = false;
  let index = 0;
  while (index < argv.length) {
    const word = argv[index];
    index++;
    if (word === '--') {
      operands.push(...argv.slice(index));
      break;
    }
    if (!word.startsWith('-') || word === '-') {
      operands.push(word);
      continue;
    }
    for (let at = 1; at < word.length; at++) {
      const letter = word[at];
      const spec = OPTION_LETTERS.indexOf(letter);
      if (spec < 0 || letter === ':') return stopWithUsage(`snmptrapd: invalid option -- '${letter}'\ninvalid option: -?\n`);
      const optional = OPTION_LETTERS.startsWith('::', spec + 1);
      const required = !optional && OPTION_LETTERS[spec + 1] === ':';
      let value: string | undefined;
      if (required || optional) {
        const attached = word.slice(at + 1);
        if (attached !== '') value = attached;
        else if (required) {
          if (index >= argv.length) return stopWithUsage(`snmptrapd: option requires an argument -- '${letter}'\ninvalid option: -?\n`);
          value = argv[index];
          index++;
        }
      }
      const outcome = applyOption(letter, value);
      if (outcome !== null) return outcome;
      if (required || optional) break;
    }
  }
  return {
    kind: 'run',
    stderr: [],
    commandLine: {
      base, foreground, configFiles, readDefaultConfigs, dropAuthFailure, syslogDisabled, numericAddresses,
      formatOverride, cliLogging, listen: operands,
    },
  };

  function applyOption(letter: string, value: string | undefined): SnmptrapdArgumentsOutcome | null {
    switch (letter) {
      case '-':
        if (value !== undefined && (value.toLowerCase() === 'help' || value.toLowerCase() === 'version')) {
          return stop(snmptrapdVersionText(), '', 0);
        }
        return null;
      case 'a': dropAuthFailure = true; return null;
      case 'A': base.appendLogFiles = true; return null;
      case 'c': configFiles.push(value ?? ''); return null;
      case 'C': readDefaultConfigs = false; return null;
      case 'f': foreground = true; return null;
      case 'F':
        formatOverride = /^(print|syslog|execute)/.test(value ?? '')
          ? (value ?? '').replace('=', ' ')
          : `print ${value ?? ''}`;
        return null;
      case 'h': return stop('', snmptrapdUsageText(), 0);
      case 'H': return stop('', 'Configuration directives understood:\n', 0);
      case 'n': numericAddresses = true; return null;
      case 'O': {
        const toggled = applyOutputToggles(value ?? '', base.output);
        return toggled.kind === 'unknown' ? stopWithUsage(`Unknown output option passed to -O: ${toggled.letter}\n`) : null;
      }
      case 'L': {
        const failure = parseLogOption(value ?? '', () => {
          const next = argv[index];
          index++;
          return next;
        }, base, base.appendLogFiles);
        if (failure !== null) return stopWithUsage(`${failure}\n`);
        cliLogging = true;
        return null;
      }
      case 'p': base.pidFile = value ?? null; return null;
      case 't': syslogDisabled = true; return null;
      case 'v': return stop(snmptrapdVersionText(), '', 0);
      case 'o': case 'P': return stop('', `${WITHDRAWN[letter]}\n`, 1);
      case 'd': case 'D': case 'g': case 'I': case 'm': case 'M': case 'u': case 'x': case 'X': return null;
      default: return stopWithUsage(`invalid option: -${letter}\n`);
    }
  }
}

export function unitCommandLine(): SnmptrapdCommandLine {
  const parsed = parseSnmptrapdArguments(['-f']);
  if (parsed.kind !== 'run') throw new Error('snmptrapd -f must parse');
  return parsed.commandLine;
}

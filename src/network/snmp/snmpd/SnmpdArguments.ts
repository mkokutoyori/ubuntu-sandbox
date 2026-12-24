import { NET_SNMP_VERSION, logOptionsUsage } from '../netsnmp/NetSnmpArguments';
import { runGetopt } from '../netsnmp/Getopt';
import { netSnmpMibSearchPath } from '../netsnmp/NetSnmpOid';
import { emptyTrapdConfig, parseLogOption, type LogDestination } from '../trapd/TrapdConfig';

const OPTION_LETTERS = 'aAc:CdD::fhHI:l:L:m:M:n:p:P:qrsS:UvV-:Y:';
const CONFIGURATION_DIRECTORIES = '/etc/snmp:/usr/share/snmp:/usr/lib/x86_64-linux-gnu/snmp:/var/lib/snmp';

export interface SnmpdCommandLine {
  readonly foreground: boolean;
  readonly configFiles: readonly string[];
  readonly readDefaultConfigs: boolean;
  readonly listen: readonly string[];
  readonly pidFile: string | null;
  readonly logDestinations: readonly LogDestination[];
  readonly appendLogFiles: boolean;
}

export type SnmpdArgumentsOutcome =
  | { readonly kind: 'exit'; readonly stdout: string; readonly stderr: string; readonly exitCode: number }
  | { readonly kind: 'run'; readonly commandLine: SnmpdCommandLine };

export function snmpdVersionText(): string {
  return `\nNET-SNMP version:  ${NET_SNMP_VERSION}\nWeb:               http://www.net-snmp.org/\nEmail:             net-snmp-coders@lists.sourceforge.net\n\n`;
}

export function snmpdUsageText(home: string): string {
  return [
    '',
    'Usage:  snmpd [OPTIONS] [LISTENING ADDRESSES]',
    '',
    `\tVersion:  ${NET_SNMP_VERSION}`,
    '\tWeb:      http://www.net-snmp.org/',
    '\tEmail:    net-snmp-coders@lists.sourceforge.net',
    '',
    '  -a\t\t\tlog addresses',
    '  -A\t\t\tappend to the logfile rather than truncating it',
    '  -c FILE[,...]\t\tread FILE(s) as configuration file(s)',
    '  -C\t\t\tdo not read the default configuration files',
    `\t\t\t  (config search path: ${CONFIGURATION_DIRECTORIES})`,
    '  -d\t\t\tdump sent and received SNMP packets',
    '  -D[TOKEN[,...]]\tturn on debugging output for the given TOKEN(s)',
    '\t\t\t  (try ALL for extremely verbose output)',
    "\t\t\t  Don't put space(s) between -D and TOKEN(s).",
    '  -f\t\t\tdo not fork from the shell',
    '  -g GID\t\tchange to this numeric gid after opening',
    '\t\t\t  transport endpoints',
    '  -h, --help\t\tdisplay this usage message',
    '  -H\t\t\tdisplay configuration file directives understood',
    '  -I [-]INITLIST\tlist of mib modules to initialize (or not)',
    '\t\t\t  (run snmpd with -Dmib_init for a list)',
    '  -L <LOGOPTS>\t\ttoggle options controlling where to log to',
    ...logOptionsUsage('\t'),
    '  -m MIBLIST\t\tuse MIBLIST instead of the default MIB list',
    '  -M DIRLIST\t\tuse DIRLIST as the list of locations to look for MIBs',
    `\t\t\t  (default ${netSnmpMibSearchPath(home)})`,
    '  -p FILE\t\tstore process id in FILE',
    '  -q\t\t\tprint information in a more parsable format',
    '  -r\t\t\tdo not exit if files only accessible to root',
    '\t\t\t  cannot be opened',
    '  -u UID\t\tchange to this uid (numeric or textual) after',
    '\t\t\t  opening transport endpoints',
    '  -v, --version\t\tdisplay version information',
    '  -V\t\t\tverbose display',
    '  -x ADDRESS\t\tuse ADDRESS as AgentX address',
    '  -X\t\t\trun as an AgentX subagent rather than as an',
    '\t\t\t  SNMP master agent',
    '',
    'Deprecated options:',
    '  -l FILE\t\tuse -Lf <FILE> instead',
    '  -P\t\t\tuse -p instead',
    '  -s\t\t\tuse -Lsd instead',
    '  -S d|i|0-7\t\tuse -Ls <facility> instead',
    '',
    '',
  ].join('\n');
}

export function parseSnmpdArguments(argv: readonly string[], home: string): SnmpdArgumentsOutcome {
  const holder = emptyTrapdConfig();
  const configFiles: string[] = [];
  let foreground = false;
  let readDefaultConfigs = true;
  let pidFile: string | null = null;
  const stop = (stdout: string, stderr: string, exitCode: number): SnmpdArgumentsOutcome => ({ kind: 'exit', stdout, stderr, exitCode });
  const applied = runGetopt<SnmpdArgumentsOutcome>('snmpd', argv, OPTION_LETTERS, (letter, value, take) => {
    switch (letter) {
      case '-':
        return value !== undefined && ['help', 'version'].includes(value.toLowerCase())
          ? stop(value.toLowerCase() === 'help' ? snmpdUsageText(home) : snmpdVersionText(), '', 0) : null;
      case 'A': holder.appendLogFiles = true; return null;
      case 'c': configFiles.push(...(value ?? '').split(',')); return null;
      case 'C': readDefaultConfigs = false; return null;
      case 'f': foreground = true; return null;
      case 'h': return stop(snmpdUsageText(home), '', 0);
      case 'L': {
        const failure = parseLogOption(value ?? '', take, holder, holder.appendLogFiles);
        return failure === null ? null : stop(snmpdUsageText(home), `${failure}\n`, 1);
      }
      case 'p': pidFile = value ?? null; return null;
      case 'v': return stop(snmpdVersionText(), '', 0);
      case 'l': holder.logDestinations.push({ kind: 'file', target: value ?? '', lowest: 7, highest: 0, keepExisting: holder.appendLogFiles }); return null;
      case 'a': case 'd': case 'D': case 'g': case 'H': case 'I': case 'm': case 'M': case 'n': case 'P': case 'q': case 'r':
      case 's': case 'S': case 'U': case 'V': case 'Y': return null;
      default: return stop('', `invalid option: -${letter}\n`, 1);
    }
  }, (diagnostic) => stop('', `${diagnostic}\n`, 1));
  if ('stopped' in applied) return applied.stopped;
  return {
    kind: 'run',
    commandLine: {
      foreground, configFiles, readDefaultConfigs, listen: applied.operands, pidFile,
      logDestinations: holder.logDestinations, appendLogFiles: holder.appendLogFiles,
    },
  };
}

export function unitSnmpdCommandLine(): SnmpdCommandLine {
  const parsed = parseSnmpdArguments(['-f'], '/root');
  if (parsed.kind !== 'run') throw new Error('snmpd -f must parse');
  return parsed.commandLine;
}

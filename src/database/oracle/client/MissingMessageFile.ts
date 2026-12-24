import { NL_ERRORS, TNS_ERRORS } from '../OracleConfig';

interface NetMessage {
  readonly facility: 'TNS' | 'NL';
  readonly number: number;
  readonly text: RegExp;
}

const message = (facility: NetMessage['facility'], number: number, text: RegExp): NetMessage => ({ facility, number, text: new RegExp(text.source, 'y') });

const NET_MESSAGES: readonly NetMessage[] = [
  message('TNS', 1020, /STATUS of the LISTENER\n/), message('TNS', 1021, /-{24}\n/), message('TNS', 1022, /Alias {21}.*\n/),
  message('TNS', 1023, /Version {19}.*\n/), message('TNS', 1024, /Trace Level {15}.*\n/), message('TNS', 1025, /Security {18}.*\n/),
  message('TNS', 1026, /Start Date {16}.*\n/), message('TNS', 1028, /Listener Log File {9}.*\n/), message('TNS', 1029, /Services Summary\.\.\.\n/),
  message('TNS', 1030, /The listener supports no services\n/), message('TNS', 1031, /Service ACLs Summary\.\.\.\n/), message('TNS', 1033, /Listener Parameter File {3}.*\n/),
  message('TNS', 1034, /Uptime {20}.*\n/), message('TNS', 1040, /SNMP {22}.*\n/), message('TNS', 1041, /.* parameter ".*" set to .*\n/),
  message('TNS', 1042, /Current Listener is .*\n/), message('TNS', 1046, /Saved .* configuration parameters\.\n/), message('TNS', 1047, /Old Parameter File {3}.*\n/),
  message('TNS', 1048, /No changes to save for .*\.\n/), message('TNS', 1052, /The command completed successfully\n/), message('TNS', 1053, /Connecting to .*\n/),
  message('TNS', 1065, /Raw mode is .*\n/), message('TNS', 1067, /Service display mode is .*\n/), message('TNS', 1070, /Starting .*: please wait\.\.\.\n\n/),
  message('TNS', 1073, /Listening on: .*\n/), message('TNS', 1076, /Opened trace file: .*\n/),
  message('TNS', 1080, /Listener failed to start\. See the error message\(s\) above\.\.\.\n\n/), message('TNS', 1408, /Instance ".*", status .*, has .* handler\(s\) for this service\.\.\./),
  message('TNS', 1411, /Service ".*" has \d+ instance\(s\)\./), message('TNS', 1412, /Handler\(s\):/), message('TNS', 1413, /".*" established:\d+ refused:\d+ current:.*/),
  message('TNS', 1415, /Listening Endpoints Summary\.\.\.\n/), message('TNS', 1417, /".*" established:\d+ refused:\d+ state:.*/), message('TNS', 1037, /".*" established:\d+ refused:\d+/),
  message('TNS', 1419, /Instance ".*": \d+ failure\(s\), status .*\.\.\./), message('TNS', 1050, /\(DESCRIPTION=.*|\(ADDRESS=.*|LOCAL SERVER|TNSLSNR for Linux: .*(?:\n\t.*)+/),
  message('TNS', 3509, /OK \(\d+ msec\)/), message('TNS', 3511, /Used parameter files:\n(?:\/.*\n)*\n*/), message('TNS', 3512, /Used \w+ adapter to resolve the alias\n/),
  message('TNS', 3513, /Attempting to contact .*\n/), message('NL', 279, /Log messages written to .*/), message('NL', 459, /System parameter file is .*/),
  message('NL', 850, /Welcome to .*, type "help" for information\.\n/), message('NL', 854, /Ambiguous text ".*", valid completions are:/),
  message('NL', 860, /The following operations are available after .*/), message('NL', 861, /An asterisk \(\*\) denotes a modifier or extended command:/),
  message('NL', 866, /The following operations are available/),
];
const LISTENING = 1073;
const INDENT = / */y;
const ERROR_LINE = /(TNS|NL)-(\d{5}): (.*)/y;

const missing = (facility: string, number: number): string => `Message ${number} not found; No message file for product=network, facility=${facility}`;

function argumentsOf(code: string, text: string): string {
  const key = code.replace('-', '_');
  const template = (code.startsWith('NL') ? NL_ERRORS : TNS_ERRORS)[key as never] as string | undefined;
  if (template === undefined || !template.includes('%s')) return '';
  const pattern = template.slice(`${code}: `.length).split('%s').map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('(.*)');
  const values = new RegExp(`^${pattern}$`).exec(text)?.slice(1) ?? [];
  return `\t   ${values.map((value) => `[${value}]`).join(' ')}`;
}

export function withoutNetMessageFile(text: string): string {
  let shown = '';
  let position = 0;
  const read = (pattern: RegExp): RegExpExecArray | null => {
    pattern.lastIndex = position;
    const found = pattern.exec(text);
    if (found !== null) position += found[0].length;
    return found;
  };
  while (position < text.length) {
    shown += read(INDENT)![0];
    const error = read(ERROR_LINE);
    if (error !== null) {
      shown += `${error[1]}-${error[2]}: ${missing(error[1], Number(error[2]))}${argumentsOf(`${error[1]}-${error[2]}`, error[3])}`;
      continue;
    }
    const known = NET_MESSAGES.find(({ text: pattern }) => read(pattern) !== null);
    if (known !== undefined) {
      shown += missing(known.facility, known.number);
      if (known.number === LISTENING && text[position] !== '\n') shown += '\n';
      continue;
    }
    const end = text.indexOf('\n', position);
    const next = end < 0 ? text.length : end + 1;
    shown += text.slice(position, next);
    position = next;
  }
  return shown;
}

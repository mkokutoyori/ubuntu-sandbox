import type { DialAddress } from '../../tcp/dial';
import { udpPeerText } from '../Endpoint';
import {
  formatObjectIdentifier, formatVariable, type NetSnmpOutputOptions,
} from '../netsnmp/NetSnmpOutput';
import {
  TRAP_ENTERPRISE_SPECIFIC, type ReceivedNotification,
} from './ReceivedNotification';

export interface CalendarFields {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
  readonly second: number;
}

export interface TrapFormatContext {
  readonly nowMs: number;
  readonly localFields: (epochMs: number) => CalendarFields;
  readonly numericAddresses: boolean;
  readonly reverseName: (address: DialAddress) => string | null;
  readonly output: NetSnmpOutputOptions;
}

interface FieldOptions {
  command: string;
  width: number;
  precision: number;
  leftJustify: boolean;
  alternate: boolean;
  leadingZeroes: boolean;
}

const CURRENT_TIME = 'tymlhjk';
const UPTIME = 'TYMLHJK';
const FORMAT_COMMANDS = `${CURRENT_TIME}${UPTIME}sSuaAbBNEPwWqv`;
const NUMERIC_COMMANDS = `${CURRENT_TIME}${UPTIME}w`;
const DEFAULT_SEPARATOR = '\t';
const DEFAULT_ALTERNATE_SEPARATOR = ', ';
const SEPARATOR_CAPACITY = 32;
const UNKNOWN_ADDRESS = '<UNKNOWN>';

const BACKSLASH_ESCAPES: Readonly<Record<string, string>> = {
  a: '\x07', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t', v: '\v', '\\': '\\', '?': '?', '%': '%', '\'': '\'', '"': '"',
};

const TRAP_DESCRIPTIONS: ReadonlyMap<number, string> = new Map([
  [0, 'Cold Start'], [1, 'Warm Start'], [2, 'Link Down'], [3, 'Link Up'],
  [4, 'Authentication Failure'], [5, 'EGP Neighbor Loss'], [6, 'Enterprise Specific'],
]);

export function trapDescription(trapType: number): string {
  return TRAP_DESCRIPTIONS.get(trapType) ?? 'Unknown Type';
}

function two(value: number): string {
  return String(value).padStart(2, '0');
}

export function uptimeText(ticks: number, output: NetSnmpOutputOptions): string {
  if (output.numericTimeticks) return String(ticks);
  const centiseconds = ticks % 100;
  let seconds = Math.floor(ticks / 100);
  const days = Math.floor(seconds / 86400);
  seconds %= 86400;
  const hours = Math.floor(seconds / 3600);
  seconds %= 3600;
  const minutes = Math.floor(seconds / 60);
  seconds %= 60;
  const clock = `${hours}:${two(minutes)}:${two(seconds)}.${two(centiseconds)}`;
  if (output.quickPrint) return `${days}:${hours}:${two(minutes)}:${two(seconds)}.${two(centiseconds)}`;
  if (days === 0) return clock;
  return `${days} ${days === 1 ? 'day' : 'days'}, ${clock}`;
}

function sourceAddressText(notification: ReceivedNotification, hostName: boolean, context: TrapFormatContext): string {
  const { source, sourcePort, local, localPort } = notification;
  if (hostName) {
    const name = context.reverseName(source);
    return name ?? UNKNOWN_ADDRESS;
  }
  return udpPeerText(source, sourcePort, local, localPort);
}

function agentName(notification: ReceivedNotification, context: TrapFormatContext): string {
  if (!context.numericAddresses) return notification.agentAddress.toString();
  return context.reverseName(notification.agentAddress) ?? notification.agentAddress.toString();
}

function timeField(options: FieldOptions, notification: ReceivedNotification, context: TrapFormatContext): string {
  const command = options.command;
  const upTime = UPTIME.includes(command);
  const ticks = upTime ? notification.time : Math.floor(context.nowMs / 1000);
  if (command === 't') return String(ticks);
  if (command === 'T') return options.alternate ? uptimeText(ticks, { ...context.output, numericTimeticks: false, quickPrint: false }) : String(ticks);
  const fields = options.alternate
    ? utcFields(context.nowMs)
    : context.localFields(context.nowMs);
  switch (command.toLowerCase()) {
    case 'y': return String(fields.year);
    case 'm': return String(fields.month);
    case 'l': return String(fields.day);
    case 'h': return String(fields.hour);
    case 'j': return String(fields.minute);
    default: return String(fields.second);
  }
}

export function utcFields(epochMs: number): CalendarFields {
  const date = new Date(epochMs);
  return {
    year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate(),
    hour: date.getUTCHours(), minute: date.getUTCMinutes(), second: date.getUTCSeconds(),
  };
}

function printableCommunity(community: string): string {
  return [...community].map((char) => (char >= ' ' && char <= '~' ? char : '.')).join('');
}

export function wrapperText(notification: ReceivedNotification): string {
  const command = notification.command === 'trap' ? 'TRAP' : notification.command === 'trap2' ? 'TRAP2' : 'INFORM';
  if (notification.principal !== undefined) {
    return `${command}, SNMP v3, user ${notification.principal.user}, context ${printableCommunity(notification.principal.contextName)}`;
  }
  const version = notification.version === 'v1' ? ', SNMP v1' : ', SNMP v2c';
  return `${command}${version}, community ${printableCommunity(notification.community)}`;
}

function enterpriseSubtype(notification: ReceivedNotification, context: TrapFormatContext, withDot: boolean): string {
  if (notification.trapType !== TRAP_ENTERPRISE_SPECIFIC) return String(notification.specificType);
  const arcs = notification.enterprise.split('.');
  const last = arcs[arcs.length - 1] === '0' ? notification.enterprise : `${notification.enterprise}.0`;
  const text = formatObjectIdentifier(`${last}.${notification.specificType}`, context.output);
  const dot = text.lastIndexOf('.');
  if (dot < 0) return text;
  return withDot ? text.slice(dot) : text.slice(dot + 1);
}

function variablesText(notification: ReceivedNotification, options: FieldOptions, separator: string, context: TrapFormatContext): string {
  const joiner = separator !== '' ? separator : options.alternate ? DEFAULT_ALTERNATE_SEPARATOR : DEFAULT_SEPARATOR;
  let text = '';
  notification.variables.forEach((binding, index) => {
    if (options.alternate || index > 0) text += joiner;
    text += formatVariable(binding, context.output);
  });
  return text;
}

function fieldText(options: FieldOptions, notification: ReceivedNotification, separator: string, context: TrapFormatContext): string {
  const command = options.command;
  if (CURRENT_TIME.includes(command) || UPTIME.includes(command)) return timeField(options, notification, context);
  switch (command) {
    case 'a': return notification.agentAddress.toString();
    case 'A': return agentName(notification, context);
    case 'b': return sourceAddressText(notification, false, context);
    case 'B': return sourceAddressText(notification, !context.numericAddresses, context);
    case 'N': return notification.enterprise === '' ? '' : formatObjectIdentifier(notification.enterprise, context.output);
    case 'E': return '';
    case 'P': return wrapperText(notification);
    case 'w': return String(notification.trapType);
    case 'W': return trapDescription(notification.trapType);
    case 'q': return enterpriseSubtype(notification, context, true);
    case 'v': return variablesText(notification, options, separator, context);
    case 's': return notification.version === 'v1' ? '0' : '1';
    case 'S': return notification.version === 'v1' ? '1' : '2';
    default: return printableCommunity(notification.community);
  }
}

function padded(text: string, options: FieldOptions): string {
  const written = options.precision >= 0 ? Math.min(text.length, options.precision) : text.length;
  if (written >= options.width) return text;
  const missing = options.width - written;
  if (options.leftJustify) return text + ' '.repeat(missing);
  const zeroFill = options.leadingZeroes
    ? missing
    : NUMERIC_COMMANDS.includes(options.command) ? (options.precision >= 0 ? Math.min(missing, options.precision - written) : missing) : 0;
  return '0'.repeat(Math.max(zeroFill, 0)) + ' '.repeat(missing - Math.max(zeroFill, 0)) + text;
}

function freshOptions(): FieldOptions {
  return { command: '*', width: 0, precision: -1, leftJustify: false, alternate: false, leadingZeroes: false };
}

type State = 'normal' | 'backslash' | 'format' | 'width' | 'precision' | 'separator';

export function formatTrap(format: string, notification: ReceivedNotification, context: TrapFormatContext): string {
  let output = '';
  let state: State = 'normal';
  let options = freshOptions();
  let resetOptions = true;
  let separator = '';
  const emit = (command: string): void => {
    options.command = command;
    if (options.precision >= 0 && options.width < options.precision) options.width = options.precision;
    output += padded(fieldText(options, notification, separator, context), options);
    state = 'normal';
  };
  const stray = (): void => {
    output += '\u0000';
    state = 'normal';
  };
  for (let index = 0; index < format.length; index++) {
    let char = format[index];
    switch (state) {
      case 'normal':
        if (resetOptions) {
          options = freshOptions();
          resetOptions = false;
        }
        if (char === '\\') state = 'backslash';
        else if (char === '%') state = 'format';
        else output += char;
        break;
      case 'separator': {
        separator = '';
        while (char !== undefined && char !== '%') {
          if (char === '\\') {
            index++;
            const escaped = format[index] ?? '';
            separator += BACKSLASH_ESCAPES[escaped] ?? `\\${escaped}`;
          } else separator += char;
          index++;
          char = format[index];
        }
        separator = separator.slice(0, SEPARATOR_CAPACITY - 1);
        state = 'format';
        break;
      }
      case 'backslash':
        output += BACKSLASH_ESCAPES[char] ?? `\\${char}`;
        state = 'normal';
        break;
      case 'format':
        resetOptions = true;
        if (char === '-') options.leftJustify = true;
        else if (char === '0') options.leadingZeroes = true;
        else if (char === '#') options.alternate = true;
        else if (char === '.') state = 'precision';
        else if (char === 'V') state = 'separator';
        else if (char >= '1' && char <= '9') {
          options.width = Number(char);
          state = 'width';
        } else if (FORMAT_COMMANDS.includes(char)) emit(char);
        else stray();
        break;
      case 'width':
        resetOptions = true;
        if (char >= '0' && char <= '9') options.width = options.width * 10 + Number(char);
        else if (char === '.') state = 'precision';
        else if (FORMAT_COMMANDS.includes(char)) emit(char);
        else stray();
        break;
      case 'precision':
        resetOptions = true;
        if (char >= '0' && char <= '9') options.precision = (options.precision < 0 ? 0 : options.precision * 10) + Number(char);
        else if (FORMAT_COMMANDS.includes(char)) emit(char);
        else stray();
        break;
    }
  }
  const terminator = output.indexOf('\u0000');
  return terminator < 0 ? output : output.slice(0, terminator);
}

export function formatPlainTrap(notification: ReceivedNotification, context: TrapFormatContext): string {
  const now = context.localFields(context.nowMs);
  const stamp = `${String(now.year).padStart(4, '0')}-${two(now.month)}-${two(now.day)} ${two(now.hour)}:${two(now.minute)}:${two(now.second)} `;
  const host = agentName(notification, context);
  let text = `${stamp}${host} [${notification.agentAddress}] `;
  text += `(via ${sourceAddressText(notification, false, context)}) ${wrapperText(notification)}\n\t`;
  text += `${formatObjectIdentifier(notification.enterprise, context.output)} ${trapDescription(notification.trapType)} Trap (${enterpriseSubtype(notification, context, false)}) Uptime: ${uptimeText(notification.time, context.output)}\n`;
  for (const binding of notification.variables) text += `\t${formatVariable(binding, context.output)}`;
  return `${text}\n`;
}

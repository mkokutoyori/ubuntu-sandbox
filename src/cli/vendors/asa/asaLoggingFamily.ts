import type { EnumValue } from '../../ArgumentTypes';
import type { CommandSpec } from '../../CommandTable';
import { asaSpec, rest, word } from './asaCommandSpec';
import { ASA_ENABLED_MODES } from './asaModes';

export interface AsaLoggingHostCommands {
  logging(text: string, present: boolean): string;
  showLogging(text: string | undefined): string;
  clearLogging(text: string): string;
  smtpServer(text: string | undefined, present: boolean): string;
  saveLog(file: string | undefined): string;
}

export interface AsaTerminalHost {
  showMessagesHere(on: boolean): string;
}

const SETTINGS: readonly EnumValue[] = [
  { keyword: 'asdm', description: 'Set logging level or list for ASDM' },
  { keyword: 'asdm-buffer-size', description: 'Specify ASDM logging buffer size' },
  { keyword: 'buffer-size', description: 'Specify logging memory buffer size' },
  { keyword: 'buffered', description: 'Set buffer logging level or list' },
  { keyword: 'class', description: 'Specify logging event class' },
  { keyword: 'console', description: 'Set console logging level or list' },
  { keyword: 'debug-trace', description: 'Enable logging of debug messages' },
  { keyword: 'device-id', description: 'Device ID to be included in the syslog message' },
  { keyword: 'emblem', description: 'Enable logging EMBLEM format logging' },
  { keyword: 'enable', description: 'Enable logging to all configured output locations' },
  { keyword: 'facility', description: 'Specify the syslog facility, the default is 20' },
  { keyword: 'flash-bufferwrap', description: 'Save the log buffer to flash every time it wraps' },
  { keyword: 'flash-maximum-allocation', description: 'Maximum flash space for log data, in kilobytes' },
  { keyword: 'flash-minimum-free', description: 'Minimum free flash space, in kilobytes' },
  { keyword: 'flow-export-syslogs', description: 'Enable or disable all syslogs that are redundant with NetFlow' },
  { keyword: 'from-address', description: 'Specify the sender of the syslog messages sent by e-mail' },
  { keyword: 'ftp-bufferwrap', description: 'Send the log buffer to an FTP server every time it wraps' },
  { keyword: 'ftp-server', description: 'Specify FTP server parameters for the log buffer' },
  { keyword: 'hide', description: 'Hide usernames in syslog messages' },
  { keyword: 'history', description: 'Set the SNMP message level or list for sending syslog traps' },
  { keyword: 'host', description: 'Send syslog messages to a host' },
  { keyword: 'list', description: 'Specify logging event list' },
  { keyword: 'mail', description: 'Set mail logging level or list' },
  { keyword: 'message', description: 'Specify that a message is to be allowed' },
  { keyword: 'monitor', description: 'Set monitor logging level or list' },
  { keyword: 'permit-hostdown', description: 'Allow new connections even if the TCP syslog server is down' },
  { keyword: 'queue', description: 'Specify logging queue size' },
  { keyword: 'rate-limit', description: 'Specify logging rate-limit parameters' },
  { keyword: 'recipient-address', description: 'Specify a recipient of the syslog messages sent by e-mail' },
  { keyword: 'standby', description: 'Enable logging on the standby unit with failover enabled' },
  { keyword: 'timestamp', description: 'Enable logging of timestamps with messages' },
  { keyword: 'trap', description: 'Set logging level or list for the syslog servers' },
];

const VIEWS: readonly EnumValue[] = [
  { keyword: 'asdm', description: 'Show ASDM logging buffer content' },
  { keyword: 'flow-export-syslogs', description: 'Show syslog messages that are redundant with NetFlow' },
  { keyword: 'message', description: 'Show enabled and disabled syslog messages' },
  { keyword: 'queue', description: 'Show syslog message queue' },
  { keyword: 'setting', description: 'Show syslog setting' },
];

const CLEARABLE: readonly EnumValue[] = [
  { keyword: 'asdm', description: 'Clear ASDM logging buffer' },
  { keyword: 'buffer', description: 'Clear internal logging buffer' },
  { keyword: 'counter', description: 'Clear logging counters' },
];

export function asaLoggingFamily(host: () => AsaLoggingHostCommands, terminal: () => AsaTerminalHost): CommandSpec[] {
  return [
    asaSpec('logging-savelog', ['logging', 'savelog', word('file', 'Name of the file', true)], 'Save the log buffer to flash memory', ASA_ENABLED_MODES, ({ file }) => host().saveLog(file)),
    { ...asaSpec('logging', ['logging', rest('text', 'Logging setting', SETTINGS)], 'Configure logging', ['config'],
      ({ text }) => host().logging(text ?? '', true), ({ text }) => host().logging(text ?? '', false)), undoOmitsArguments: false } as CommandSpec,
    { ...asaSpec('smtp-server', ['smtp-server', rest('text', 'SMTP servers, each behind the interface that reaches it')], 'Configure the SMTP servers', ['config'],
      ({ text }) => host().smtpServer(text, true), () => host().smtpServer(undefined, false)) } as CommandSpec,
    asaSpec('show-logging', ['show', 'logging', rest('text', 'Which logging information to show', VIEWS, true)], 'Show syslog messages and settings',
      ASA_ENABLED_MODES, ({ text }) => host().showLogging(text)),
    asaSpec('clear-logging', ['clear', 'logging', rest('text', 'What to clear', CLEARABLE)], 'Clear the syslog buffers and counters',
      ASA_ENABLED_MODES, ({ text }) => host().clearLogging(text ?? '')),
    asaSpec('terminal-monitor', ['terminal', 'monitor'], 'Display syslog messages in this session', ASA_ENABLED_MODES, () => terminal().showMessagesHere(true)),
    asaSpec('terminal-no-monitor', ['terminal', 'no', 'monitor'], 'Do not display syslog messages in this session', ASA_ENABLED_MODES, () => terminal().showMessagesHere(false)),
  ];
}

import type { HostCapableDevice } from '@/network';
import type { LinuxShellSession } from '@/network/devices/linux/shell/LinuxShellSession';
import { LISTENER_BANNERS, listenerDiagnosticHome, NL_ERRORS, ORACLE_BANNER, ORACLE_CONFIG, oracleError, TNS_ERRORS } from '@/database/oracle/OracleConfig';
import {
  listenerLaunchLines, type ListenerControl, type ListenerDisplayMode,
} from '@/database/oracle/listener/ListenerControl';
import {
  DEFAULT_LISTENER, LISTENER_PARAMETER_FILE, listenerAddresses, type ListenerParameterFile,
} from '@/database/oracle/listener/ListenerConfiguration';
import { isListenerSetting, parseSetting, traceLevelNamed, type SettingRefusal } from '@/database/oracle/listener/ListenerSettings';
import { withoutNetMessageFile } from '@/database/oracle/client/MissingMessageFile';
import { netParameter, withoutBlanks } from '@/network/oracle-net/NetParameterFile';
import { readConnectAddresses } from '@/network/oracle-net/wire/ConnectDescriptor';
import { renderDateFormat } from '@/database/oracle/functions/dateFormatModel';
import { DEFAULT_HOST_CLOCK, hostWallDate } from '@/database/oracle/time/OracleHostClock';
import { getOracleDatabase, hostClockOf, initOracleFilesystem } from './database';
import { administerRemoteListener, clientAddressOf, directHostTarget, isLocalAddress, listenerAcceptsConnection, namingMethods, netAdministrationFile, readsNetMessageFile } from './oracleNet';

export const LSNRCTL_PROMPT = 'LSNRCTL> ';

export interface ListenerReply {
  readonly lines: readonly string[];
  readonly failed?: boolean;
  readonly exit?: boolean;
}

interface ListenerCommand {
  readonly name: string;
  readonly minimum: number;
  readonly maximum: number;
  readonly help: string;
  readonly extended?: boolean;
  readonly run: (utility: ListenerControlUtility, args: readonly string[]) => ListenerReply;
}

const SCREEN_WIDTH = 79;
const COLUMN_GAP = 4;

const SETTABLE = [
  'rawmode', 'displaymode', 'trc_file', 'trc_directory', 'trc_level', 'log_file', 'log_directory', 'log_status', 'current_listener',
  'inbound_connect_timeout', 'startup_waittime', 'save_config_on_stop', 'dynamic_registration', 'enable_global_dynamic_endpoint',
  'connection_rate_limit', 'valid_node_checking_registration', 'registration_invited_nodes', 'registration_excluded_nodes',
] as const;

const SHOWABLE = [
  'rawmode', 'displaymode', 'rules', 'trc_file', 'trc_directory', 'trc_level', 'log_file', 'log_directory', 'log_status', 'current_listener',
  'inbound_connect_timeout', 'startup_waittime', 'snmp_visible', 'save_config_on_stop', 'dynamic_registration', 'enable_global_dynamic_endpoint',
  'oracle_home', 'pid', 'connection_rate_limit', 'valid_node_checking_registration', 'registration_invited_nodes', 'registration_excluded_nodes',
  'remote_registration_address',
] as const;

const DISPLAY_MODES: readonly ListenerDisplayMode[] = ['RAW', 'COMPAT', 'NORMAL', 'VERBOSE'];

const DIAGNOSTIC_PATHS: ReadonlySet<string> = new Set(['trc_file', 'trc_directory', 'log_file', 'log_directory']);

const REFUSALS: Readonly<Record<SettingRefusal, readonly string[]>> = {
  log: [TNS_ERRORS.TNS_01014, ''],
  value: [TNS_ERRORS.TNS_01015, ''],
  trace: [TNS_ERRORS.TNS_01107],
  load: [TNS_ERRORS.TNS_01176, ''],
};

const PENDING_SUBSCRIPTION = 'WARNING: Subscription for node down event still pending';

const EVERY_ADDRESS = '0.0.0.0';

const COMPLETED = 'The command completed successfully';

const LISTENER_COMMANDS: readonly ListenerCommand[] = [
  { name: 'start', minimum: 0, maximum: 1, help: 'start [<listener_name>] : start listener', run: (utility, [name]) => utility.start(name) },
  { name: 'stop', minimum: 0, maximum: 1, help: 'stop [<listener_name>] : stop listener', run: (utility, [name]) => utility.stop(name) },
  { name: 'status', minimum: 0, maximum: 1, help: 'status [<listener_name>] : get the status of listener', run: (utility, [name]) => utility.report('status', name, (listener) => listener.statusBody()) },
  { name: 'services', minimum: 0, maximum: 1, help: 'service [<listener_name>] : get the service information of the listener', run: (utility, [name]) => utility.report('services', name, (listener) => listener.servicesBody(utility.displayMode)) },
  { name: 'servacls', minimum: 0, maximum: 1, help: 'servacls [<listener_name>] : get the service ACLs information of the listener', run: (utility, [name]) => utility.report('servacls', name, (listener) => listener.accessControlBody()) },
  { name: 'version', minimum: 0, maximum: 1, help: 'version [<listener_name>] : get the version information of the listener', run: (utility, [name]) => utility.report('version', name, () => [LISTENER_BANNERS.LISTENER, ...LISTENER_BANNERS.ADAPTERS.map((adapter) => `\t${adapter}`), COMPLETED]) },
  { name: 'reload', minimum: 0, maximum: 1, help: 'reload [<listener_name>] : reload the parameter files and SIDs', run: (utility, [name]) => utility.reload(name) },
  { name: 'save_config', minimum: 0, maximum: 1, help: 'save_config [<listener_name>]: saves configuration changes to parameter file', run: (utility, [name]) => utility.report('save_config', name, savedConfigurationLines) },
  { name: 'trace', minimum: 1, maximum: 2, help: 'trace OFF | USER | ADMIN | SUPPORT [<listener_name>] : set tracing to the specified level', run: (utility, [level, name]) => utility.trace(level, name) },
  { name: 'spawn', minimum: 1, maximum: 3, help: "spawn [<listener_name>] <spawn_alias> [<(ARGUMENTS='arg0, arg1,...')>]", run: (utility, args) => utility.spawn(args) },
  { name: 'quit', minimum: 0, maximum: 0, help: 'quit | exit : exit LSNRCTL', run: () => ({ lines: [], exit: true }) },
  { name: 'exit', minimum: 0, maximum: 0, help: 'quit | exit : exit LSNRCTL', run: () => ({ lines: [], exit: true }) },
  { name: 'set', minimum: 0, maximum: Number.POSITIVE_INFINITY, help: '', extended: true, run: (utility, args) => utility.parameter('set', SETTABLE, args) },
  { name: 'show', minimum: 0, maximum: Number.POSITIVE_INFINITY, help: '', extended: true, run: (utility, args) => utility.parameter('show', SHOWABLE, args) },
];

function savedConfigurationLines(listener: ListenerControl): string[] {
  const saved = listener.saveConfiguration();
  if (saved === null) return [`No changes to save for ${listener.alias}.`, COMPLETED];
  return [
    'Saved listener configuration parameters.',
    `Listener Parameter File   ${listener.parameterFile.path}`,
    `Old Parameter File   ${saved.backup}`,
    COMPLETED,
  ];
}

function inColumns(words: readonly string[], width: number): string[] {
  const perRow = Math.max(1, Math.floor(SCREEN_WIDTH / width));
  const rows: string[] = [];
  for (let index = 0; index < words.length; index += perRow) rows.push(words.slice(index, index + perRow).map((word) => word.padEnd(width)).join(''));
  return rows;
}

function operations(after: string, names: readonly string[]): string[] {
  const widest = Math.max(...names.map((name) => name.replace(/\*$/, '').length));
  return [
    `The following operations are available${after}`, 'An asterisk (*) denotes a modifier or extended command:', '',
    ...inColumns(names, widest + 1 + COLUMN_GAP), '',
  ];
}

function mainHelp(): string[] {
  return operations('', LISTENER_COMMANDS.map(({ name, extended }) => (extended === true ? `${name}*` : name)));
}

function parameterHelp(name: string): string[] {
  if (name === 'current_listener') return ['set|show current_listener [<listener_name>]: sets|shows current listener', ''];
  if (name === 'rawmode') return ['set rawmode ON | OFF: set output mode for services and status commands'];
  if (name === 'displaymode') return ['set displaymode RAW | COMPAT | NORMAL | VERBOSE: output mode for lsnrctl display'];
  if (name.startsWith('log_')) return ['set|show log_{ } [<value>]: set|show log parameters of current listener', ''];
  return ['set|show parm_name [<value>]: sets|shows current listener parm values', ''];
}

type Completion = { readonly name: string } | { readonly reply: ListenerReply };

function complete(word: string, names: readonly string[], unknown: () => string): Completion {
  const typed = word.toLowerCase();
  const matches = names.includes(typed) ? [typed] : names.filter((name) => name.startsWith(typed));
  if (matches.length === 1) return { name: matches[0] };
  if (matches.length === 0) return { reply: { lines: [unknown()], failed: true } };
  const width = Math.max(...matches.map((name) => name.length)) + COLUMN_GAP;
  return { reply: { lines: [`Ambiguous text "${word}", valid completions are:`, '', ...inColumns(matches, width), ''] } };
}

export class ListenerControlUtility {
  displayMode: ListenerDisplayMode = 'NORMAL';
  private rawMode = 'OFF';
  private currentListener = DEFAULT_LISTENER;

  constructor(private readonly device: HostCapableDevice, private readonly session?: LinuxShellSession) {
    initOracleFilesystem(device);
  }

  private get instance() {
    return getOracleDatabase(this.device.getId()).instance;
  }

  banner(): string[] {
    return ['', `${ORACLE_BANNER.LSNRCTL_HEADER} on ${netUtilityDate(this.device)}`, '', ORACLE_BANNER.LSNRCTL_COPYRIGHT, ''];
  }

  welcome(): string {
    return `${text(this.banner())}${this.shown(['Welcome to LSNRCTL, type "help" for information.', ''])}`;
  }

  shown(lines: readonly string[]): string {
    return readsNetMessageFile(this.device, this.session) ? text(lines) : withoutNetMessageFile(text(lines));
  }

  run(words: readonly string[]): ListenerReply {
    if (words.length === 0) return { lines: [] };
    const [verb, ...args] = words;
    if (verb.toLowerCase() === 'help') return this.help(args);
    const completion = complete(verb, LISTENER_COMMANDS.map(({ name }) => name), () => oracleError(NL_ERRORS.NL_00853, '', verb, ''));
    if ('reply' in completion) return completion.reply;
    const command = LISTENER_COMMANDS.find(({ name }) => name === completion.name)!;
    if (args.length < command.minimum || args.length > command.maximum) return wrongArguments(command.name, command.minimum, command.maximum);
    return command.run(this, args);
  }

  private help(args: readonly string[]): ListenerReply {
    if (args.length === 0) return { lines: mainHelp() };
    const completion = complete(args[0], LISTENER_COMMANDS.map(({ name }) => name), () => oracleError(NL_ERRORS.NL_00853, '', args[0], ''));
    if ('reply' in completion) return completion.reply;
    if (completion.name !== 'set' && completion.name !== 'show') {
      return { lines: [LISTENER_COMMANDS.find(({ name }) => name === completion.name)!.help, ''] };
    }
    const names = completion.name === 'set' ? SETTABLE : SHOWABLE;
    if (args.length === 1) return { lines: operations(` after ${completion.name}`, names) };
    const parameter = completeParameter(completion.name, names, args[1]);
    return 'reply' in parameter ? parameter.reply : { lines: parameterHelp(parameter.name) };
  }

  private parameterFile(): ListenerParameterFile {
    const file = netAdministrationFile(this.device, 'listener.ora', this.session);
    return file ?? { path: LISTENER_PARAMETER_FILE, content: null };
  }

  private addressesOf(name: string): readonly string[] | null {
    const configured = listenerAddresses(this.parameterFile(), name);
    if (configured !== null) return configured;
    const alias = netParameter(netAdministrationFile(this.device, 'tnsnames.ora', this.session)?.content ?? '', name);
    if (alias !== undefined) return [withoutBlanks(alias.value)];
    const direct = directHostTarget(this.device, name, namingMethods(netAdministrationFile(this.device, 'sqlnet.ora', this.session)?.content ?? null));
    return direct === null ? null : [direct.text];
  }

  private contact(command: string, name: string, work: (listener: ListenerControl) => ListenerReply): ListenerReply {
    const addresses = this.addressesOf(name);
    if (addresses === null) return { lines: [oracleError(TNS_ERRORS.TNS_01101, name)], failed: true };
    const failures: string[] = [];
    for (const address of addresses) {
      failures.push(`Connecting to ${address}`);
      const [target] = readConnectAddresses(address);
      const failure = target !== undefined && !isLocalAddress(this.device, target.host)
        ? this.remoteRefusal(administerRemoteListener(this.device, target.host, target.port, command, name))
        : null;
      const listener = failure === null ? this.answering(address) : null;
      if (listener !== null) {
        const reply = work(listener);
        return { ...reply, lines: [...failures, ...reply.lines] };
      }
      failures.push(...(failure ?? this.localFailure(target?.host ?? '')));
    }
    return { lines: failures, failed: true };
  }

  private remoteRefusal(answer: string): readonly string[] {
    if (answer === TNS_ERRORS.TNS_01189) return [TNS_ERRORS.TNS_01189];
    return answer === TNS_ERRORS.TNS_12547 ? this.instance.listener.lostContactBody() : this.instance.listener.notRunningBody();
  }

  private localFailure(host: string): readonly string[] {
    const listener = this.instance.listener;
    return this.rejectsThisHost(listener, host) ? listener.lostContactBody() : listener.notRunningBody();
  }

  private rejectsThisHost(listener: ListenerControl, host: string): boolean {
    const address = host === '' ? null : clientAddressOf(this.device, host);
    return listener.running && address !== null && address !== EVERY_ADDRESS && !listener.admits(address);
  }

  private answering(address: string): ListenerControl | null {
    const [target] = readConnectAddresses(address);
    const port = target?.port ?? ORACLE_CONFIG.PORT;
    const listener = this.instance.listenerServing(port) ?? this.instance.listenerServing(port, 'tcps');
    if (listener === null || !listener.running) return null;
    const host = target?.host ?? '';
    if (host === '') return listener;
    return listenerAcceptsConnection(this.device, host, port) && !this.rejectsThisHost(listener, host) ? listener : null;
  }

  private named(name: string | undefined): string {
    return name ?? this.currentListener;
  }

  report(command: string, name: string | undefined, body: (listener: ListenerControl) => readonly string[]): ListenerReply {
    const wanted = this.named(name);
    return this.contact(command, wanted, (listener) => {
      this.log(listener, command, wanted, command === 'status' ? [PENDING_SUBSCRIPTION] : []);
      return { lines: body(listener) };
    });
  }

  private log(listener: ListenerControl, command: string, name: string, preceding: readonly string[] = []): void {
    listener.recordCommand(command, 0, this.device.getHostname(), null, preceding, name);
  }

  start(name: string | undefined): ListenerReply {
    const wanted = this.named(name);
    const running = this.instance.listenerNamed(wanted);
    if (running?.running === true) {
      running.recordPing();
      return { lines: [oracleError(TNS_ERRORS.TNS_01106, running.alias)], failed: true };
    }
    const file = this.parameterFile();
    if (listenerAddresses(file, wanted) === null) {
      return {
        lines: [
          ...listenerLaunchLines(file.path, listenerDiagnosticHome(this.device.getHostname(), wanted)),
          oracleError(TNS_ERRORS.TNS_01151, wanted), '',
          'Listener failed to start. See the error message(s) above...', '',
        ],
        failed: true,
      };
    }
    const lines = this.instance.startListener(wanted, file).split('\n');
    const started = this.instance.listenerNamed(wanted);
    if (started?.running !== true) return { lines, failed: true };
    this.log(started, 'status', wanted, [PENDING_SUBSCRIPTION]);
    return { lines };
  }

  stop(name: string | undefined): ListenerReply {
    const wanted = this.named(name);
    return this.contact('stop', wanted, (listener) => {
      if (listener.setting('save_config_on_stop') === 'ON') listener.saveConfiguration();
      this.log(listener, 'stop', wanted, listener.stopNotice());
      this.instance.stopListener(listener.name);
      return { lines: [COMPLETED] };
    });
  }

  reload(name: string | undefined): ListenerReply {
    const wanted = this.named(name);
    return this.contact('reload', wanted, (listener) => {
      const nodes = listener.reload({ path: listener.parameterFile.path, content: this.instance.readDeviceFile(listener.parameterFile.path) });
      if ('unresolved' in nodes) {
        listener.recordCommand('reload', 12560, this.device.getHostname(), `${TNS_ERRORS.TNS_12560}\n ${TNS_ERRORS.TNS_00584}\n`, listener.reloadNotice(nodes.unresolved), wanted);
        return { lines: [TNS_ERRORS.TNS_00584, ` ${TNS_ERRORS.TNS_12560}`], failed: true };
      }
      this.log(listener, 'reload', wanted, listener.reloadNotice());
      listener.requestRegistration();
      return { lines: [COMPLETED] };
    });
  }

  trace(level: string, name: string | undefined): ListenerReply {
    const wanted = traceLevelNamed(level);
    if (wanted === null) return { lines: REFUSALS.trace, failed: true };
    return this.contact('trace', this.named(name), (listener) => {
      if (listener.restrictsAdministration) return this.restricted(listener, 'trace');
      const opened = listener.trace(wanted, this.device.getHostname());
      return { lines: [...(opened === null ? [] : [`Opened trace file: ${opened}`]), COMPLETED] };
    });
  }

  spawn(args: readonly string[]): ListenerReply {
    const described = args[args.length - 1].startsWith('(') ? args.slice(0, -1) : args;
    const alias = described[described.length - 1] ?? '';
    return this.contact('spawn', this.named(described.length > 1 ? described[0] : undefined), () => ({
      lines: [NL_ERRORS.NL_00408, ` ${oracleError(TNS_ERRORS.TNS_01161, alias)}`], failed: true,
    }));
  }

  parameter(verb: 'set' | 'show', names: readonly string[], args: readonly string[]): ListenerReply {
    if (args.length === 0) return { lines: operations(` after ${verb}`, names) };
    const completion = completeParameter(verb, names, args[0]);
    if ('reply' in completion) return completion.reply;
    const values = args.slice(1);
    if (values.length > 1) return wrongArguments(completion.name, 0, 1);
    return verb === 'set' ? this.set(completion.name, values[0]) : this.show(completion.name, values[0]);
  }

  private restricted(listener: ListenerControl, command: string): ListenerReply {
    listener.recordCommand(command, 12508, this.device.getHostname(), TNS_ERRORS.TNS_12508);
    return { lines: [TNS_ERRORS.TNS_12508], failed: true };
  }

  private set(name: string, value: string | undefined): ListenerReply {
    if (name === 'current_listener' && value !== undefined) this.currentListener = value;
    if (name === 'rawmode' && value !== undefined) {
      if (!/^(on|off)$/i.test(value)) return { lines: parameterHelp(name) };
      this.rawMode = value.toUpperCase();
    }
    if (name === 'displaymode' && value !== undefined) {
      const mode = DISPLAY_MODES.find((candidate) => candidate === value.toUpperCase());
      if (mode === undefined) return { lines: parameterHelp(name) };
      this.displayMode = mode;
    }
    if (DIAGNOSTIC_PATHS.has(name)) {
      return this.contact(name, this.currentListener, (listener) => {
        if (listener.restrictsAdministration) return this.restricted(listener, name);
        listener.recordCommand(name, 1251, this.device.getHostname(), TNS_ERRORS.TNS_01251);
        return { lines: [TNS_ERRORS.TNS_01251], failed: true };
      });
    }
    if (!isListenerSetting(name)) return this.show(name, undefined);
    const parsed = parseSetting(name, value ?? '');
    if ('refusal' in parsed) return { lines: REFUSALS[parsed.refusal], failed: true };
    return this.contact(name, this.currentListener, (listener) => {
      if (listener.restrictsAdministration) return this.restricted(listener, name);
      listener.changeSetting(name, parsed.value, this.device.getHostname());
      return shownParameter(this.currentListener, name, parsed.value);
    });
  }

  private show(name: string, value: string | undefined): ListenerReply {
    if (value !== undefined) return { lines: name.startsWith('log_') ? REFUSALS.log : REFUSALS.value, failed: true };
    if (name === 'current_listener') return { lines: [`Current Listener is ${this.currentListener}`] };
    if (name === 'rawmode') return { lines: [`Raw mode is ${this.rawMode}`] };
    if (name === 'displaymode') return { lines: [`Service display mode is ${this.displayMode}`] };
    return this.contact(name, this.currentListener, (listener) => {
      this.log(listener, name, this.currentListener);
      if (name === 'rules') return { lines: ['No filtering rules currently in effect.', COMPLETED] };
      if (name === 'oracle_home') return { lines: [`ORACLE_HOME="${ORACLE_CONFIG.HOME}"`, COMPLETED] };
      if (name === 'pid') return { lines: [`PID=(${listener.processId})`, COMPLETED] };
      return shownParameter(this.currentListener, name, isListenerSetting(name) ? listener.setting(name) : diagnosticPath(listener, name));
    });
  }
}

function completeParameter(verb: string, names: readonly string[], word: string): Completion {
  return complete(word, names, () => oracleError(NL_ERRORS.NL_00853, `${verb} `, word, ` ${verb}`));
}

function shownParameter(listener: string, name: string, value: string): ListenerReply {
  return { lines: [`${listener} parameter "${name}" set to ${value}`, COMPLETED] };
}

function diagnosticPath(listener: ListenerControl, name: string): string {
  const home = listener.diagnosticHome();
  if (name === 'trc_file') return listener.traceFile().slice(`${home}/trace/`.length);
  if (name === 'trc_directory') return `${home}/trace`;
  return name === 'log_directory' ? `${home}/alert` : `${home}/alert/log.xml`;
}

function wrongArguments(name: string, minimum: number, maximum: number): ListenerReply {
  return { lines: [oracleError(NL_ERRORS.NL_00857, minimum, maximum, name)], failed: true };
}

export function netUtilityDate(device: HostCapableDevice): string {
  return renderDateFormat(hostWallDate(hostClockOf(device) ?? DEFAULT_HOST_CLOCK), 'DD-MON-YYYY HH24:MI:SS');
}

export interface NetUtilityRun {
  readonly output: string;
  readonly exitCode: number;
}

const text = (lines: readonly string[]): string => lines.map((line) => `${line}\n`).join('');

const wordsOf = (line: string): string[] => line.trim().split(/\s+/).filter((word) => word !== '');

export function runListenerControl(device: HostCapableDevice, args: readonly string[], stdin?: string, session?: LinuxShellSession): NetUtilityRun {
  const utility = new ListenerControlUtility(device, session);
  if (args.length > 0) {
    const reply = utility.run(args);
    return { output: `${text(utility.banner())}${utility.shown(reply.lines)}`, exitCode: reply.failed === true ? 1 : 0 };
  }
  let output = utility.welcome();
  let failed = false;
  for (const line of stdin === undefined || stdin === '' ? [] : stdin.replace(/\n$/, '').split('\n')) {
    const reply = utility.run(wordsOf(line));
    output += `${LSNRCTL_PROMPT}${utility.shown(reply.lines)}`;
    if (reply.exit === true) return { output, exitCode: 0 };
    failed = reply.failed === true;
  }
  return { output: `${output}${LSNRCTL_PROMPT}`, exitCode: failed ? 1 : 0 };
}

export function listenerCommandWords(line: string): string[] {
  return wordsOf(line);
}

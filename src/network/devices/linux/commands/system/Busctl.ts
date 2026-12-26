import { whenReady, type Eventual } from '@/events/Eventual';
import { dumpJson, type JsonValue } from '../../journal/JournalOutput';
import { ellipsized } from '../../journal/JournalText';
import { CAPABILITY_NAMES } from '../../pam/PamLinuxHost';
import { callMethod, isBusError, type BusCaller, type BusService, type MethodCall } from '../../systemd/bus/BusObject';
import { elementsOf } from '../../systemd/bus/BusSignature';
import { busServiceNamed } from '../../systemd/bus/ServiceDirectory';
import {
  BusArgumentError, commandLineWords, dumpLines, EMPTY_MESSAGE, isObjectPath, jsonOf, message, messageJson, valuesFromWords, type BusMessage, type BusValue, type BusVariant,
} from '../../systemd/bus/BusValue';
import type { BusError } from '../../systemd/BusError';
import { parseBoolean } from '../../systemd/ConfigFiles';
import { parseJsonArgument, type JsonFormat } from '../../systemd/JsonArgument';
import { parseSize } from '../../systemd/ParseSize';
import type { SystemdPalette } from '../../systemd/SystemdColors';
import { renderTable, renderTableJson, UNSET_CELL, type TableCell, type TableColumn } from '../../systemd/SystemdTable';
import { parseSec } from '../../systemd/SystemdTime';
import { ACTIVATABLE_NAMES, BUS_DAEMON, type BusConnection } from '../../systemd/SystemBus';
import { userBusFailure } from '../../systemd/UserBus';
import type { LongOption } from '../Getopt';
import type { LinuxCommand } from '../LinuxCommand';
import { answersItself, readOptions, systemdToolCommand, ToolFailure, type SystemdToolDescription, type SystemdToolRun } from './SystemdTool';
import { resolveExactVerb, type SystemdVerb } from './SystemdVerbs';

const PROGRAM = 'busctl';
const INVALID = 'Invalid argument';
const INTROSPECTABLE = 'org.freedesktop.DBus.Introspectable';
const PROPERTIES = 'org.freedesktop.DBus.Properties';
const SYSTEM_BUS_ADDRESS = 'unix:path=/run/dbus/system_bus_socket';
const WIDEST_VALUE = 40;
const CAPABILITIES_PER_LINE = 4;

const flag = (name: string, letter = ''): LongOption => ({ name, letter, takesArgument: false });
const valued = (name: string, letter = ''): LongOption => ({ name, letter, takesArgument: true });

const LONG_OPTIONS: readonly LongOption[] = [
  flag('help', 'h'), flag('version'), flag('no-pager'), flag('no-legend'), flag('full', 'l'), flag('system'), flag('user'), valued('address'), flag('show-machine'),
  flag('unique'), flag('acquired'), flag('activatable'), valued('match'), valued('host', 'H'), valued('machine', 'M'), valued('size'), flag('list'), flag('quiet', 'q'),
  flag('verbose'), flag('xml-interface'), valued('expect-reply'), valued('auto-start'), valued('allow-interactive-authorization'), valued('timeout'),
  valued('augment-creds'), valued('watch-bind'), valued('json'), valued('destination'),
];

const helpText = ({ highlight, normal }: SystemdPalette): string => `${PROGRAM} [OPTIONS...] COMMAND ...

${highlight}Introspect the D-Bus IPC bus.${normal}

Commands:
  list                     List bus names
  status [SERVICE]         Show bus service, process or bus owner credentials
  monitor [SERVICE...]     Show bus traffic
  capture [SERVICE...]     Capture bus traffic as pcap
  tree [SERVICE...]        Show object tree of service
  introspect SERVICE OBJECT [INTERFACE]
  call SERVICE OBJECT INTERFACE METHOD [SIGNATURE [ARGUMENT...]]
                           Call a method
  emit OBJECT INTERFACE SIGNAL [SIGNATURE [ARGUMENT...]]
                           Emit a signal
  get-property SERVICE OBJECT INTERFACE PROPERTY...
                           Get property value
  set-property SERVICE OBJECT INTERFACE PROPERTY SIGNATURE ARGUMENT...
                           Set property value
  help                     Show this help

Options:
  -h --help                Show this help
     --version             Show package version
     --no-pager            Do not pipe output into a pager
     --no-legend           Do not show the headers and footers
  -l --full                Do not ellipsize output
     --system              Connect to system bus
     --user                Connect to user bus
  -H --host=[USER@]HOST    Operate on remote host
  -M --machine=CONTAINER   Operate on local container
     --address=ADDRESS     Connect to bus specified by address
     --show-machine        Show machine ID column in list
     --unique              Only show unique names
     --acquired            Only show acquired names
     --activatable         Only show activatable names
     --match=MATCH         Only show matching messages
     --size=SIZE           Maximum length of captured packet
     --list                Don't show tree, but simple object path list
  -q --quiet               Don't show method call reply
     --verbose             Show result values in long format
     --json=MODE           Output as JSON
  -j                       Same as --json=pretty on tty, --json=short otherwise
     --expect-reply=BOOL   Expect a method call reply
     --auto-start=BOOL     Auto-start destination service
     --allow-interactive-authorization=BOOL
                           Allow interactive authorization for operation
     --timeout=SECS        Maximum time to wait for method call completion
     --augment-creds=BOOL  Extend credential data with data read from /proc/$PID
     --watch-bind=BOOL     Wait for bus AF_UNIX socket to be bound in the file
                           system
     --destination=SERVICE Destination service of a signal

See the busctl(1) man page for details.
`;

interface BusctlSettings {
  readonly flags: ReadonlySet<string>;
  readonly values: ReadonlyMap<string, string>;
  json: JsonFormat;
  expectReply: boolean;
  autoStart: boolean;
  interactive: boolean;
}

const BOOLEAN_OPTIONS = { 'expect-reply': 'expectReply', 'auto-start': 'autoStart', 'allow-interactive-authorization': 'interactive', 'augment-creds': null, 'watch-bind': null } as const;

class BusClient {
  private readonly self: BusConnection;

  constructor(readonly run: SystemdToolRun, readonly settings: BusctlSettings, pid: number) {
    this.self = { unique: `:1.${run.ctx.executor.systemBus.connectClient()}`, pid, names: [] };
  }

  get executor() {
    return this.run.ctx.executor;
  }

  private get caller(): BusCaller {
    return { uid: this.executor.userMgr.currentUid, interactive: this.settings.interactive, machineId: this.executor.identity.machineId };
  }

  connections(): readonly BusConnection[] {
    return [...this.executor.systemBus.connections(), this.self];
  }

  connectionNamed(name: string): BusConnection | null {
    return this.connections().find((each) => each.unique === name || each.names.includes(name)) ?? null;
  }

  private service(name: string): BusService | BusError {
    return busServiceNamed(this.run.ctx, name, { autoStart: this.settings.autoStart, patient: this.run.patient, self: this.self });
  }

  call(serviceName: string, call: MethodCall): Eventual<BusMessage | BusError> {
    const service = this.service(serviceName);
    return 'paths' in service ? callMethod(service, call, this.caller) : service;
  }

  private read(serviceName: string, call: MethodCall): BusValue | BusError {
    const answer = this.call(serviceName, call) as BusMessage | BusError;
    return isBusError(answer) ? answer : answer.values[0];
  }

  introspect(serviceName: string, path: string): string | BusError {
    return this.read(serviceName, { path, interface: INTROSPECTABLE, member: 'Introspect', message: EMPTY_MESSAGE }) as string | BusError;
  }

  property(serviceName: string, path: string, interfaceName: string, name: string): BusVariant | BusError {
    return this.read(serviceName, { path, interface: PROPERTIES, member: 'Get', message: message('ss', interfaceName, name) }) as BusVariant | BusError;
  }

  propertiesOf(serviceName: string, path: string, interfaceName: string): ReadonlyArray<readonly [string, BusVariant]> | BusError {
    return this.read(serviceName, { path, interface: PROPERTIES, member: 'GetAll', message: message('s', interfaceName) }) as unknown as [string, BusVariant][] | BusError;
  }

  printJson(value: JsonValue): void {
    this.run.print(dumpJson(value, this.settings.json === 'pretty' ? 'json-pretty' : 'json'));
  }
}

const SERVICE_NAME = /^(?::[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)+|[A-Za-z_-][A-Za-z0-9_-]*(?:\.[A-Za-z_-][A-Za-z0-9_-]*)+)$/;
const INTERFACE_NAME = /^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)+$/;
const MEMBER_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const NAME_MAX = 255;

const isServiceName = (name: string): boolean => name.length <= NAME_MAX && SERVICE_NAME.test(name);

function checkMessage(service: string | null, path: string, interfaceName: string, member: string): void {
  if ((service === null || isServiceName(service)) && isObjectPath(path) && INTERFACE_NAME.test(interfaceName) && MEMBER_NAME.test(member)) return;
  throw new ToolFailure(`Failed to create bus message: ${INVALID}`);
}

function readArguments(signature: string | undefined, words: readonly string[]): BusMessage {
  if (signature === undefined || signature === '') return EMPTY_MESSAGE;
  try {
    const { values, rest } = valuesFromWords(signature, words);
    if (rest.length > 0) throw new ToolFailure('Too many parameters for signature.');
    return { signature, values };
  } catch (error) {
    throw error instanceof BusArgumentError ? new ToolFailure(error.message) : error;
  }
}

const COLUMNS: readonly TableColumn[] = [
  { header: 'name', align: 'left' }, { header: 'pid', align: 'right' }, { header: 'process', align: 'left' }, { header: 'user', align: 'left' },
  { header: 'connection', align: 'left' }, { header: 'unit', align: 'left' }, { header: 'session', align: 'left' }, { header: 'description', align: 'left' },
  { header: 'machine', align: 'left' },
];
const EMPTY: TableCell = { kind: 'string', value: null };
const textCell = (value: string | null, color = ''): TableCell => ({ kind: 'string', value, color });
const nameIn = (row: readonly TableCell[]): string => ('value' in row[0] ? String(row[0].value) : '');

const unitOf = (group: string): string | null => /([^/]+\.(?:service|scope))(?:\/|$)/.exec(group)?.[1] ?? null;
const sliceOf = (group: string): string | null => group.match(/[^/]+\.slice/g)?.at(-1) ?? (group.startsWith('/user.slice') ? null : '-.slice');
const sessionOf = (group: string): string | null => /\/session-([^/]+)\.scope/.exec(group)?.[1] ?? null;

function listNames(client: BusClient): number {
  const { flags, json } = client.settings;
  const everything = !flags.has('unique') && !flags.has('acquired') && !flags.has('activatable');
  const shows = (kind: string): boolean => everything || flags.has(kind);
  const { executor, palette } = { executor: client.executor, palette: client.run.palette };
  const owned = new Map<string, BusConnection>([[BUS_DAEMON, { unique: '', pid: 1, names: [] }]]);
  for (const connection of client.connections()) for (const name of [connection.unique, ...connection.names]) owned.set(name, connection);
  const rows: TableCell[][] = [];
  for (const [name, { pid, unique }] of owned) {
    if (!shows(name.startsWith(':') ? 'unique' : 'acquired')) continue;
    const process = executor.processMgr.get(pid);
    const group = executor.cgroupPathFor(pid);
    rows.push([
      textCell(name), { kind: 'uid', value: pid }, textCell(process?.comm ?? null), textCell(process?.user ?? null), textCell(unique === '' ? null : unique),
      textCell(unitOf(group)), textCell(sessionOf(group)), EMPTY, textCell(executor.identity.machineId),
    ]);
  }
  const alreadyShown = new Set(shows('acquired') || shows('unique') ? owned.keys() : []);
  if (shows('activatable')) {
    for (const name of ACTIVATABLE_NAMES) {
      if (!alreadyShown.has(name)) rows.push([textCell(name), EMPTY, EMPTY, EMPTY, textCell('(activatable)', palette.grey), EMPTY, EMPTY, EMPTY, EMPTY]);
    }
  }
  const shown = flags.has('show-machine') ? COLUMNS.length : COLUMNS.length - 1;
  const columns = COLUMNS.slice(0, shown);
  const sorted = rows.sort((a, b) => compared(nameIn(a), nameIn(b))).map((row) => row.slice(0, shown));
  if (json !== 'off') {
    client.run.print(renderTableJson(columns, sorted, json === 'pretty' ? 'json-pretty' : 'json'));
    return 0;
  }
  const paged = client.run.ctx.outputPiped === true || executor.terminalName() === null || !flags.has('no-pager') || flags.has('full');
  client.run.print(renderTable(columns, sorted, !flags.has('no-legend'), palette, paged ? Number.POSITIVE_INFINITY : executor.terminalColumns(), UNSET_CELL));
  return 0;
}

const CREDENTIAL_LINES = { Uid: ['UID', 'EUID', 'SUID', 'FSUID'], Gid: ['GID', 'EGID', 'SGID', 'FSGID'] } as const;
const CAPABILITY_SETS = [['CapEff', 'Effective'], ['CapPrm', 'Permitted'], ['CapInh', 'Inheritable'], ['CapBnd', 'Bounding']] as const;

function capabilityText(mask: string): string {
  const held = BigInt(`0x${mask === '' ? '0' : mask}`);
  let text = '';
  CAPABILITY_NAMES.filter((_, bit) => (held >> BigInt(bit)) % 2n === 1n).forEach((name, index) => {
    text += `${index > 0 ? ' ' : ''}${index % CAPABILITIES_PER_LINE === CAPABILITIES_PER_LINE - 1 ? '\n        ' : ''}${name}`;
  });
  return text;
}

function printCredentials({ executor, run }: BusClient, pid: number, unique: string | null): void {
  const { highlight, normal } = run.palette;
  const process = executor.processMgr.get(pid);
  if (process === undefined) throw new ToolFailure('Failed to get credentials: No such process');
  const say = (name: string, value: string | number): void => run.print(`${name}=${highlight}${value}${normal}\n`);
  const status = new Map((executor.vfs.readFile(`/proc/${pid}/status`) ?? '').split('\n').map((line) => [line.split(':')[0], line.slice(line.indexOf(':') + 1).trim()] as const));
  const group = executor.cgroupPathFor(pid);
  const owner = /^\/user\.slice\/user-(\d+)\.slice/.exec(group)?.[1];
  say('PID', pid);
  say('PPID', process.ppid === 0 ? 'n/a' : process.ppid);
  say('TTY', process.tty === undefined || process.tty === '?' ? 'n/a' : process.tty);
  const identities = (key: keyof typeof CREDENTIAL_LINES): void => (status.get(key) ?? '').split(/\s+/).forEach((value, index) => say(CREDENTIAL_LINES[key][index], value));
  identities('Uid');
  if (owner !== undefined) say('OwnerUID', owner);
  identities('Gid');
  say('SupplementaryGIDs', status.get('Groups') ?? '');
  say('Comm', process.comm);
  say('Exe', process.exe === '' ? 'n/a' : process.exe);
  say('CommandLine', process.argv.join(' '));
  say('Label', 'unconfined');
  say('CGroup', group);
  say('Unit', unitOf(group) ?? 'n/a');
  say('Slice', sliceOf(group) ?? 'n/a');
  say('UserUnit', 'n/a');
  say('UserSlice', 'n/a');
  say('Session', sessionOf(group) ?? 'n/a');
  const audited = (file: string): string => (executor.vfs.readFile(`/proc/${pid}/${file}`) ?? '').trim();
  for (const [name, file] of [['AuditLoginUID', 'loginuid'], ['AuditSessionID', 'sessionid']] as const) say(name, /^(|4294967295)$/.test(audited(file)) ? 'n/a' : audited(file));
  if (unique !== null) say('UniqueName', unique);
  for (const [key, name] of CAPABILITY_SETS) run.print(`${name}Capabilities=${highlight}${capabilityText(status.get(key) ?? '')}\n${normal}`);
}

function showStatus(client: BusClient, [, asked]: readonly string[]): number {
  if (asked === undefined || asked === '') {
    const { highlight, normal } = client.run.palette;
    client.run.print(`BusAddress=${highlight}${SYSTEM_BUS_ADDRESS}${normal}\nBusScope=${highlight}system${normal}\nBusID=${highlight}${client.executor.identity.bootId.replace(/-/g, '')}${normal}\n`);
    printCredentials(client, 1, null);
    return 0;
  }
  if (/^\d+$/.test(asked)) printCredentials(client, Number(asked), null);
  else {
    const connection = asked === BUS_DAEMON ? { pid: 1, unique: null } : client.connectionNamed(asked);
    if (connection === null) throw new ToolFailure(`Failed to get credentials: ${isServiceName(asked) ? 'No such device or address' : INVALID}`);
    printCredentials(client, connection.pid, connection.unique);
  }
  return 0;
}

function subtreeLines(prefix: string, path: string, sorted: readonly string[]): string[] {
  const base = path === '/' ? '/' : `${path}/`;
  const inside = sorted.filter((each) => each !== path && each.startsWith(base));
  const children = inside.filter((each) => !inside.some((other) => each.startsWith(`${other}/`)));
  return children.flatMap((child, index) => {
    const last = index === children.length - 1;
    return [`${prefix}${last ? '└─' : '├─'}${child}`, ...subtreeLines(`${prefix}${last ? '  ' : '│ '}`, child, inside)];
  });
}

function showTree(client: BusClient, [, ...names]: readonly string[]): number {
  const invalid = names.find((name) => !isServiceName(name));
  if (invalid !== undefined) throw new ToolFailure(`Invalid bus service name: ${invalid}`);
  const { flags } = client.settings;
  const { highlight, normal, highlightRed } = client.run.palette;
  const listed = names.length > 0 ? names : [BUS_DAEMON, ...client.connections().flatMap((each) => [each.unique, ...each.names])]
    .filter((name) => (name.startsWith(':') ? flags.has('unique') : flags.has('acquired') || !flags.has('unique')));
  let status = 0;
  for (const [index, service] of listed.entries()) {
    if (index > 0) client.run.print('\n');
    if (names.length !== 1) client.run.print(`Service ${highlight}${service}${normal}:\n`);
    const found: string[] = [];
    const waiting = ['/'];
    for (let path = waiting.shift(); path !== undefined; path = waiting.shift()) {
      const xml = client.introspect(service, path);
      if (typeof xml !== 'string') {
        client.run.print(`${highlightRed}Failed to introspect object ${path} of service ${service}: ${xml.message}${normal}\n`);
        status = 1;
        continue;
      }
      found.push(path);
      for (const [, child] of xml.matchAll(/^ <node name="([^"]+)"\/>$/gm)) waiting.push(path === '/' ? `/${child}` : `${path}/${child}`);
    }
    found.sort((a, b) => (a < b ? -1 : 1));
    if (flags.has('list')) client.run.print(found.map((path) => `${path}\n`).join(''));
    else if (found.length === 0) client.run.print('No objects discovered.\n');
    else if (found.length === 1) client.run.print('Only root object discovered.\n');
    else client.run.print(`${subtreeLines('', '/', found).join('\n')}\n`);
  }
  return status;
}

interface IntrospectedMember {
  readonly interface: string;
  readonly type: 'interface' | 'method' | 'property' | 'signal';
  readonly name: string;
  readonly signature: string;
  readonly result: string;
  readonly flags: string;
}

function membersOfXml(xml: string): IntrospectedMember[] {
  const members: IntrospectedMember[] = [];
  for (const [, name, body] of xml.matchAll(/^ <interface name="([^"]+)">\n(.*?)^ <\/interface>$/gms)) {
    members.push({ interface: name, type: 'interface', name: '', signature: '', result: '', flags: '-' });
    for (const [, kind, member, attributes, content = ''] of body.matchAll(/^ {2}<(method|signal|property) name="([^"]+)"([^>]*?)(?:\/>|>\n(.*?)^ {2}<\/\1>)$/gms)) {
      const inputs = [...content.matchAll(/<arg ([^>]*)\/>/g)].map(([, text]) => ({ type: /type="([^"]*)"/.exec(text)?.[1] ?? '', out: text.includes('direction="out"') }));
      const annotated = (annotation: string): string | undefined => new RegExp(`name="${annotation.replace(/\./g, '\\.')}" value="([^"]*)"`).exec(content)?.[1];
      const emits = kind === 'property' ? annotated('org.freedesktop.DBus.Property.EmitsChangedSignal') : 'false';
      const flags = [
        annotated('org.freedesktop.DBus.Deprecated') === 'true' ? 'deprecated' : '', annotated('org.freedesktop.DBus.Method.NoReply') === 'true' ? 'no-reply' : '',
        emits === 'const' ? 'const' : emits === undefined ? 'emits-change' : emits === 'invalidates' ? 'emits-invalidation' : '',
        attributes.includes('access="readwrite"') ? 'writable' : '',
      ].filter(Boolean).join(' ');
      members.push({
        interface: name, type: kind as IntrospectedMember['type'], name: member, flags: flags === '' ? '-' : flags,
        signature: kind === 'property' ? /type="([^"]*)"/.exec(attributes)?.[1] ?? '' : inputs.filter(({ out }) => !out).map(({ type }) => type).join(''),
        result: inputs.filter(({ out }) => out).map(({ type }) => type).join(''),
      });
    }
  }
  return members;
}

const compared = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function introspect(client: BusClient, [, service, path, only]: readonly string[]): number {
  const xml = client.introspect(service, path);
  if (typeof xml !== 'string') throw new ToolFailure(`Failed to introspect object ${path} of service ${service}: ${xml.message}`);
  if (client.settings.flags.has('xml-interface')) {
    client.run.print(`${xml}\n`);
    return 0;
  }
  const members = membersOfXml(xml).filter((member) => only === undefined || member.interface === only);
  const values = new Map<string, string>();
  for (const name of new Set(members.filter(({ type }) => type === 'property').map((member) => member.interface))) {
    const properties = client.propertiesOf(service, path, name);
    if ('message' in properties) throw new ToolFailure(`Failed to get all properties on interface ${name}: ${properties.message}`);
    for (const [property, { signature, value }] of properties) values.set(`${name}.${property}`, commandLineWords(signature, [value]).join(' '));
  }
  const rows = members.filter(({ type }) => only === undefined || type !== 'interface')
    .sort((a, b) => compared(a.interface, b.interface) || compared(a.type, b.type) || compared(a.name, b.name))
    .map((member) => ({ ...member, shown: values.get(`${member.interface}.${member.name}`) ?? (member.result === '' ? '-' : member.result) }));
  const widest = (heading: string, lengths: readonly number[]): number => Math.max(heading.length, ...lengths);
  const nameWidth = widest('NAME', members.flatMap((member) => [member.interface.length, member.name.length + 1]));
  const typeWidth = widest('TYPE', rows.map(({ type }) => type.length));
  const signatureWidth = widest('SIGNATURE', rows.map(({ signature }) => signature.length));
  const valueWidth = Math.min(WIDEST_VALUE, widest('RESULT/VALUE', rows.map(({ shown }) => shown.length)));
  const { highlight, normal } = client.run.palette;
  const line = (name: string, type: string, signature: string, value: string, flags: string): string => (
    `${name} ${type.padEnd(typeWidth)} ${signature.padEnd(signatureWidth)} ${value.padEnd(valueWidth)} ${flags}\n`);
  if (!client.settings.flags.has('no-legend')) client.run.print(line('NAME'.padEnd(nameWidth), 'TYPE', 'SIGNATURE', 'RESULT/VALUE', 'FLAGS'));
  for (const { type, interface: owner, name, signature, shown, flags } of rows) {
    const label = type === 'interface' ? `${highlight}${owner.padEnd(nameWidth)}${normal}` : `.${name.padEnd(nameWidth - 1)}`;
    client.run.print(line(label, type, signature === '' ? '-' : signature, shown.length > valueWidth ? ellipsized(shown, valueWidth) : shown, flags));
  }
  return 0;
}

function printMessage(client: BusClient, { signature, values }: BusMessage): void {
  if (signature === '' || client.settings.flags.has('quiet')) return;
  if (client.settings.json !== 'off') client.printJson(messageJson({ signature, values }));
  else if (client.settings.flags.has('verbose')) client.run.print(`MESSAGE "${signature}" {\n${dumpLines(signature, values, client.run.palette, 1).join('\n')}\n};\n\n`);
  else client.run.print(`${[signature, ...commandLineWords(signature, values)].join(' ')}\n`);
}

function call(client: BusClient, [, service, path, interfaceName, member, signature, ...words]: readonly string[]): Eventual<number> {
  checkMessage(service, path, interfaceName, member);
  return whenReady(client.call(service, { path, interface: interfaceName, member, message: readArguments(signature, words) }), (answer) => {
    if (!client.settings.expectReply) return 0;
    if (isBusError(answer)) throw new ToolFailure(`Call failed: ${answer.message}`);
    printMessage(client, answer);
    return 0;
  });
}

function emitSignal(_: BusClient, [, path, interfaceName, member, signature, ...words]: readonly string[]): number {
  checkMessage(null, path, interfaceName, member);
  readArguments(signature, words);
  return 0;
}

function getProperty(client: BusClient, [, service, path, interfaceName, ...names]: readonly string[]): number {
  checkMessage(service, path, PROPERTIES, 'Get');
  for (const name of names) {
    const answer = client.property(service, path, interfaceName, name);
    if ('message' in answer) throw new ToolFailure(`Failed to get property ${name} on interface ${interfaceName}: ${answer.message}`);
    const { signature, value } = answer;
    if (client.settings.json !== 'off') client.printJson(jsonOf('v', answer));
    else if (client.settings.flags.has('verbose')) client.run.print(`${dumpLines(signature, [value], client.run.palette, 0).join('\n')}\n`);
    else client.run.print(`${[signature, ...commandLineWords(signature, [value])].join(' ')}\n`);
  }
  return 0;
}

function setProperty(client: BusClient, [, service, path, interfaceName, name, signature, ...words]: readonly string[]): Eventual<number> {
  checkMessage(service, path, PROPERTIES, 'Set');
  if (elementsOf(signature).length !== 1) throw new ToolFailure(`Failed to create bus message: ${INVALID}`);
  const [value] = readArguments(signature, words).values as BusValue[];
  return whenReady(client.call(service, { path, interface: PROPERTIES, member: 'Set', message: message('ssv', interfaceName, name, { signature, value }) }), (answer) => {
    if (isBusError(answer)) throw new ToolFailure(`Failed to set property ${name} on interface ${interfaceName}: ${answer.message}`);
    return 0;
  });
}

function refuseMonitoring(client: BusClient, [, ...names]: readonly string[]): number {
  const invalid = names.find((name) => !isServiceName(name));
  if (invalid !== undefined) throw new ToolFailure(`Invalid service name '${invalid}'`);
  throw new ToolFailure('Call to org.freedesktop.DBus.Monitoring.BecomeMonitor failed: Operation not supported');
}

function capture(client: BusClient, operands: readonly string[]): number {
  if (client.run.ctx.outputPiped !== true && client.executor.terminalName() !== null) throw new ToolFailure('Refusing to write message data to console, please redirect output to a file.');
  return refuseMonitoring(client, operands);
}

interface BusctlVerb extends SystemdVerb {
  readonly act: (client: BusClient, operands: readonly string[]) => Eventual<number>;
}

const VERBS: readonly BusctlVerb[] = [
  { name: 'list', maxArguments: 1, isDefault: true, act: listNames },
  { name: 'status', maxArguments: 2, act: showStatus },
  { name: 'monitor', maxArguments: null, act: refuseMonitoring },
  { name: 'capture', maxArguments: null, act: capture },
  { name: 'tree', maxArguments: null, act: showTree },
  { name: 'introspect', minArguments: 3, maxArguments: 4, act: introspect },
  { name: 'call', minArguments: 5, maxArguments: null, act: call },
  { name: 'emit', minArguments: 4, maxArguments: null, act: emitSignal },
  { name: 'get-property', minArguments: 5, maxArguments: null, act: getProperty },
  { name: 'set-property', minArguments: 6, maxArguments: null, act: setProperty },
  { name: 'help', maxArguments: null, act: ({ run }) => { run.print(helpText(run.palette)); return 0; } },
];

function readSettings(run: SystemdToolRun, args: readonly string[]): { readonly settings: BusctlSettings; readonly operands: readonly string[] } | null {
  const flags = new Set<string>();
  const values = new Map<string, string>();
  const operands: string[] = [];
  const settings: BusctlSettings = { flags, values, json: 'off', expectReply: true, autoStart: true, interactive: true };
  const onTerminal = run.ctx.outputPiped !== true && run.ctx.executor.terminalName() !== null;
  let answered = false;
  const invocation = readOptions(PROGRAM, args, 'hH:M:qjl', LONG_OPTIONS, ({ letter, long, argument = '' }) => {
    if (answered) return;
    const name = long ?? LONG_OPTIONS.find((option) => option.letter === letter)?.name ?? letter;
    if (name === 'j') settings.json = onTerminal ? 'pretty' : 'short';
    else if (name === 'json') {
      const asked = parseJsonArgument(argument);
      if (asked.kind === 'invalid') throw new ToolFailure(asked.message);
      if (asked.kind === 'format') settings.json = asked.format;
      else {
        run.print(asked.text);
        answered = true;
      }
    } else if (name in BOOLEAN_OPTIONS) {
      const wanted = parseBoolean(argument);
      if (wanted === null) throw new ToolFailure(`Failed to parse boolean argument to --${name}=: ${argument}.`);
      const setting = BOOLEAN_OPTIONS[name as keyof typeof BOOLEAN_OPTIONS];
      if (setting !== null) settings[setting] = wanted;
    } else if (name === 'timeout') {
      if (!parseSec(argument).ok) throw new ToolFailure(`Failed to parse --timeout= parameter '${argument}': ${INVALID}`);
    } else if (name === 'size') {
      if (parseSize(argument, 1024) === null) throw new ToolFailure(`Failed to parse size '${argument}': ${INVALID}`);
    } else if (name === 'system') flags.delete('user');
    else if (LONG_OPTIONS.some((option) => option.name === name && option.takesArgument)) values.set(name, argument);
    else flags.add(name);
  }, (word) => { operands.push(word); });
  return answered || answersItself(run, busctl, invocation) ? null : { settings, operands };
}

function execute(run: SystemdToolRun, args: readonly string[]): Eventual<number> {
  const read = readSettings(run, args);
  if (read === null) return 0;
  const { settings, operands } = read;
  const resolution = resolveExactVerb(operands, VERBS);
  if ('error' in resolution) throw new ToolFailure(resolution.error);
  const { executor } = run.ctx;
  if (settings.values.has('host') || settings.values.has('machine')) throw new ToolFailure('Failed to connect to bus: Host is down');
  if (settings.flags.has('user')) throw new ToolFailure(userBusFailure(executor.commandEnvironment()).replace('Failed to connect to bus: $', 'Failed to set bus address: $'));
  if (settings.values.has('address') && settings.values.get('address') !== SYSTEM_BUS_ADDRESS) throw new ToolFailure('Failed to connect to bus: No such file or directory');
  const { userMgr, processMgr } = executor;
  const { pid } = processMgr.spawn({ command: [PROGRAM, ...args].join(' '), user: userMgr.currentUser, uid: userMgr.currentUid, gid: userMgr.currentGid, ppid: executor.currentBashPid(), tty: executor.controllingTerminal() });
  const leave = (): void => {
    processMgr.exit(pid, 0);
    processMgr.reap(pid);
  };
  try {
    const status = executor.withProcessIdentity(pid, () => resolution.verb.act(new BusClient(run, settings, pid), operands));
    if (status instanceof Promise) return status.finally(leave);
    leave();
    return status;
  } catch (error) {
    leave();
    throw error;
  }
}

const busctl: SystemdToolDescription = {
  name: PROGRAM, usage: `${PROGRAM} [OPTIONS...] COMMAND ...`, summary: 'Introspect the bus', helpText, execute,
  rehearsesForPolkit: (args) => args.includes('call') || args.includes('set-property'),
};

export const busctlCommand: LinuxCommand = systemdToolCommand(busctl);

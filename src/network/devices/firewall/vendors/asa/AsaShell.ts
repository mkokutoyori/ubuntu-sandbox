import { parsePipeFilter, applyPipeFilter } from '../../../shells/cli-utils';
import { IMPLEMENTED_CIPHERS, IMPLEMENTED_MACS } from '../../../../protocols/ssh/transport/SshAlgorithms';
import {
  ASA_KEY_EXCHANGE_GROUPS, ASA_SSH_DEFAULT_TIMEOUT_MINUTES,
  type AsaManagementService, type AsaManagementSource, type AsaRunningState,
} from './AsaRunningState';
import type { AsaFirewall } from './AsaFirewall';
import type { SimulatedFlow, SimulatedProtocol } from '../../pipeline/SimulatedPacket';
import type { FirewallSession } from '../../session/SessionTable';
import { IP_PROTO_ICMP, IP_PROTO_TCP, IP_PROTO_UDP, IPAddress } from '../../../../core/types';
import { isValidIPv4 } from '@/network/core/ip';
import { AsaAccessCommands } from './commands/AsaAccessCommands';
import { AsaInterfaceCommands } from './commands/AsaInterfaceCommands';
import { AsaServicePolicyCommands } from './commands/AsaServicePolicyCommands';
import { AsaNatCommands } from './commands/AsaNatCommands';
import { AsaVpnCommands } from './commands/AsaVpnCommands';
import { asaClock } from './AsaClock';
import { AsaAdministration } from './commands/AsaAdministration';
import { AsaSession } from './commands/AsaSession';
import { AsaConfiguration } from './commands/AsaConfiguration';
import { ASA_PROFILE } from './AsaProfile';

const UNKNOWN_HOST_MESSAGE = '% Unrecognized host or address, or protocol not running.';
const ASA_MANAGEMENT_SERVICES = ['ping', 'ssh', 'telnet', 'http', 'https', 'snmp'] as const;
import { renderPacketTracer } from './AsaPacketTracer';
import { ASA_COMMAND_HELP, ASA_VOCABULARY } from './AsaVocabulary';
import {
  ASA_INCOMPLETE,
  ASA_INVALID_INPUT,
  ASA_LOGIN_NEEDS_DIALOGUE,
  ASA_UNAUTHORIZED,
  ASA_UNIMPLEMENTED_REASONS,
  asaNotImplemented,
  asaAmbiguous,
} from './AsaMessages';
import type { CommandInteractionPlan } from '@/shell/interaction/CommandInteraction';
import { CLIStateMachine } from '../../../shells/CLIStateMachine';
import { buildPrompt } from '../../../shells/PromptBuilder';
import {
  AsaSocle, mergeHelpLines, stemOf,
  wordwiseCandidates, uniqueWordCompletion, knownCommandLines,
  renderContinuationHelp, helpOrRefusal, type HelpLine,
} from '@/cli/vendors/asa/asaSocle';
import { resolveAbbreviation, expandsTo } from '@/cli/vendors/asa/asaAbbreviation';
import {
  ASA_MODES, ASA_PROMPTS, ASA_TOP_LEVEL, ASA_EXEC_LEVEL,
} from '@/cli/vendors/asa/asaModes';
import type { AsaShowHost, AsaShowView } from '@/cli/vendors/asa/asaShowFamily';
import type { AsaNetworkHost } from '@/cli/vendors/asa/asaNetworkFamily';
import { formatCiscoPingSummary, type CiscoPingRow } from '@/network/devices/shells/cisco/ciscoPing';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';

export type AsaMode = 'exec' | 'privileged' | 'config' | 'config-if' | 'config-subif' | 'config-object' | 'config-group' | 'config-dns-server-group'
  | 'config-service-object' | 'config-service-group' | 'config-protocol-group' | 'config-icmp-group' | 'config-time-range'
  | 'config-cmap' | 'config-pmap' | 'config-pmap-c' | 'config-pmap-p'
  | 'config-ikev1-policy' | 'config-ikev2-policy' | 'config-ipsec-proposal' | 'config-ipsec-profile' | 'config-tunnel-general' | 'config-tunnel-ipsec' | 'config-group-policy';

function parseTracerFlow(args: string[]): SimulatedFlow | undefined {
  const protocol = args[0];
  if (protocol === 'icmp') {
    if (args.length < 5) return undefined;
    return numericFlow('icmp', args[1], args[4], 0, args[2], args[3]);
  }
  if (protocol !== 'tcp' && protocol !== 'udp') return undefined;
  if (args.length < 5) return undefined;

  return numericFlow(protocol, args[1], args[3], undefined, args[2], undefined, args[4]);
}

function numericFlow(
  protocol: SimulatedProtocol, sourceIP: string, destinationIP: string,
  sourcePort: number | undefined, sourceField: string,
  icmpCode?: string, destinationField?: string,
): SimulatedFlow | undefined {
  const first = Number(sourceField);
  const second = destinationField === undefined ? 0 : Number(destinationField);
  if (!Number.isInteger(first) || !Number.isInteger(second)) return undefined;

  if (protocol === 'icmp') {
    const code = Number(icmpCode);
    if (!Number.isInteger(code)) return undefined;
    return {
      protocol, sourceIP, destinationIP,
      sourcePort: sourcePort ?? 0, destinationPort: first, icmpCode: code,
    };
  }
  return { protocol, sourceIP, destinationIP, sourcePort: first, destinationPort: second };
}

function protocolName(protocol: number): string {
  if (protocol === IP_PROTO_TCP) return 'TCP';
  if (protocol === IP_PROTO_UDP) return 'UDP';
  if (protocol === IP_PROTO_ICMP) return 'ICMP';
  return String(protocol);
}

function idleClock(sinceMs: number): string {
  return asaClock(sinceMs / 1000);
}

function connFlags(session: FirewallSession): string {
  const flags: string[] = [];
  if (session.tcpState === 'established' || session.tcpState === undefined) flags.push('U');
  if (session.counters.bytesS2C > 0) flags.push('I');
  if (session.counters.bytesC2S > 0) flags.push('O');
  return flags.join('');
}

function connLine(
  session: FirewallSession, now: number, zoneName: (iface: string) => string,
): string {
  const bytes = session.counters.bytesC2S + session.counters.bytesS2C;
  return `${protocolName(session.c2s.protocol)}`
    + ` ${zoneName(session.egressInterface)} ${session.c2s.destIP}:${session.c2s.destPort}`
    + ` ${zoneName(session.ingressInterface)} ${session.c2s.sourceIP}:${session.c2s.sourcePort},`
    + ` idle ${idleClock(now - session.lastSeenAt)}, bytes ${bytes},`
    + ` flags ${connFlags(session)}`;
}

const ASA_PROTOCOL_NUMBERS: Readonly<Record<string, number>> = {
  tcp: IP_PROTO_TCP, udp: IP_PROTO_UDP, icmp: IP_PROTO_ICMP,
};

function isContiguousMask(mask: string): boolean {
  const parsed = IPAddress.tryParse(mask);
  if (parsed === null) return false;
  const bits = parsed.toUint32();
  const inverted = (~bits) >>> 0;
  return ((inverted + 1) & inverted) === 0;
}

export class AsaShell implements AsaShowHost, AsaNetworkHost {
  private readonly fsm = new CLIStateMachine<AsaMode>(
    'exec', ASA_MODES, ASA_TOP_LEVEL as AsaMode, ASA_EXEC_LEVEL as AsaMode,
  );
  private socleInstance?: AsaSocle;
  private negatedLine = false;
  private currentDnsGroup?: string;
  private pendingAsync: Promise<string> | null = null;

  private readonly state: AsaRunningState;
  private readonly access: AsaAccessCommands;
  private readonly session: AsaSession;
  private readonly administration: AsaAdministration;
  private readonly configuration: AsaConfiguration;
  private readonly interfaces: AsaInterfaceCommands;
  private readonly servicePolicies: AsaServicePolicyCommands;
  private readonly translations: AsaNatCommands;
  private readonly siteToSite: AsaVpnCommands;

  constructor(private readonly fw: AsaFirewall) {
    this.state = fw.runningState();
    this.access = new AsaAccessCommands(fw, { enter: (mode) => { this.mode = mode as AsaMode; } });
    this.session = new AsaSession(fw, { mode: () => this.mode, enter: (mode) => { this.mode = mode; } });
    this.administration = new AsaAdministration(fw, this.session);
    const replay = (lines: readonly string[]): void => {
      const shell = new AsaShell(fw);
      shell.openAtConfiguration();
      for (const line of lines) shell.execute(line);
    };
    this.servicePolicies = new AsaServicePolicyCommands(fw, { enter: (mode) => { this.mode = mode as AsaMode; } });
    this.translations = new AsaNatCommands(fw, () => this.access.selectedNetworkObject());
    this.siteToSite = new AsaVpnCommands(fw, { enter: (mode) => { this.mode = mode as AsaMode; } });
    this.configuration = new AsaConfiguration(fw, this.access, this.administration, this.servicePolicies, this.translations, this.siteToSite, replay);
    this.interfaces = new AsaInterfaceCommands(fw, {
      enter: (mode) => { this.mode = mode; },
      configurationLines: () => this.configuration.lines(),
      replay,
    }, this.siteToSite);
  }

  private get mode(): AsaMode { return this.fsm.mode; }
  private set mode(value: AsaMode) { this.fsm.mode = value; }

  getPrompt(): string {
    return buildPrompt(this.mode, this.fw.getName(), ASA_PROMPTS);
  }

  getMode(): AsaMode {
    return this.mode;
  }

  openAtPrivilegedExec(): void {
    this.session.enable();
  }

  openAs(user: string): void { this.session.openAs(user); }

  openAtConfiguration(): void {
    this.session.enable();
    this.mode = 'config';
  }

  private socle(): AsaSocle {
    if (!this.socleInstance) {
      this.socleInstance = new AsaSocle(() => this.fw.getName(), this.device, {
        show: () => this, access: () => this.access, interfaces: () => this.interfaces, administration: () => this.administration, configuration: () => this.configuration,
        servicePolicies: () => this.servicePolicies, translations: () => this.translations, siteToSite: () => this.siteToSite,
      }, (mode) => { this.mode = mode as AsaMode; });
    }
    return this.socleInstance;
  }

  private readonly device = {
    timeRangeStore: () => this.fw.accessPolicy(),
    timeRangeClockMs: () => this.fw.localNow(),
    timeRangesUsedByAcls: () => this.fw.accessPolicy().listTimeRanges().map((range) => range.name)
      .filter((name) => this.fw.accessPolicy().lists.configurationLines().some((line) => line.includes(` time-range ${name}`))),
  };

  showView(view: AsaShowView): string {
    const vues: Record<AsaShowView, () => string> = {
      nameif: () => this.showNameif(),
      conn: () => this.showConn(true),
      'conn-count': () => this.showConn(false),
      version: () => this.showVersion(),
      logging: () => this.fw.getLoggingConfig().render(),
    };
    return vues[view]();
  }

  private legacyLines(input: string): HelpLine[] {
    const prefix = input.trimStart();
    return this.vocabulary().filter(word => word.startsWith(prefix))
      .map(word => ({ keyword: word, description: ASA_COMMAND_HELP[word] ?? '' }));
  }

  private socleLines(input: string): HelpLine[] {
    const stem = stemOf(input);
    return this.socle().suggestions(input, this.mode, 'QUESTION_MARK')
      .map(line => ({ keyword: `${stem} ${line.keyword}`.trim(), description: line.description }));
  }

  private knownLines(input: string): string[] {
    return knownCommandLines(input, this.vocabulary(),
      (at) => this.socle().suggestions(at, this.mode, 'QUESTION_MARK'));
  }

  completions(input: string): readonly string[] {
    return wordwiseCandidates(input, this.knownLines(input));
  }

  tabComplete(input: string): string | null {
    return uniqueWordCompletion(input, this.knownLines(input));
  }

  help(inputBeforeQuestion: string): readonly string[] {
    return helpOrRefusal(renderContinuationHelp(inputBeforeQuestion, mergeHelpLines(
      this.legacyLines(inputBeforeQuestion), this.socleLines(inputBeforeQuestion))),
      ASA_INVALID_INPUT);
  }

  private vocabulary(): readonly string[] {
    return ASA_VOCABULARY[this.mode];
  }

  execute(rawLine: string): string {
    const line = rawLine.trim();
    if (line.length === 0) return '';

    const piped = parsePipeFilter(line);
    if (piped.filter) return applyPipeFilter(this.execute(piped.cmd), piped.filter);

    if (line.endsWith('?')) {
      return this.help(line.slice(0, -1)).join('\n') || ASA_INVALID_INPUT;
    }

    if (!this.authorized(line)) return ASA_UNAUTHORIZED;

    const unimplemented = this.unimplementedMatch(line);
    if (unimplemented) return asaNotImplemented(unimplemented, ASA_UNIMPLEMENTED_REASONS[unimplemented]);

    const typedIn = this.mode;
    const attempt = this.socle().run(line, this.mode);
    if (attempt.status !== 'ok' || attempt.output === ASA_INVALID_INPUT) this.mode = typedIn;
    if (attempt.status === 'ok') return attempt.output;

    const negated = line.startsWith('no ');
    const body = negated ? line.slice(3).trim() : line;
    const tokens = body.split(/\s+/);
    this.negatedLine = negated;

    const navigated = this.navigate(tokens);
    if (navigated !== null) return navigated;

    const answer = this.dispatch(tokens, negated);
    if (answer !== ASA_INVALID_INPUT) return answer;
    if (attempt.status === 'incomplete') return ASA_INCOMPLETE;
    return attempt.status === 'ambiguous' ? asaAmbiguous(attempt.token) : answer;
  }

  private authorized(line: string): boolean {
    if (!this.state.commandAuthorization) return true;
    const words = line.split(/\s+/);
    const body = words[0] === 'no' ? words.slice(1) : words;
    const navigation = resolveAbbreviation(body[0], this.navigationVocabulary());
    const [first, second, third] = navigation.kind === 'unique' ? [navigation.keyword] : this.socle().keywordsOf(line, this.mode) ?? body;
    if (first !== 'show' && first !== 'clear') return this.session.permits('configure', first);
    const nested = second === 'running-config' || second === 'configure';
    return this.session.permits(first, nested ? third ?? second : second ?? '');
  }

  interactionPlanFor(commandLine: string): CommandInteractionPlan | null {
    const [typed, argument, ...extra] = commandLine.trim().split(/\s+/);
    if (!typed || extra.length > 0 || !this.authorized(commandLine.trim())) return null;
    const match = resolveAbbreviation(typed, this.navigationVocabulary());
    if (match.kind !== 'unique') return null;
    if (match.keyword === 'login' && argument === undefined) return this.session.loginPlan();
    if (match.keyword !== 'enable') return null;
    const level = argument === undefined ? 15 : Number(argument);
    return Number.isInteger(level) && level >= 0 && level <= 15 ? this.session.enablePlan(level) : null;
  }

  serialLoginPlan(): CommandInteractionPlan | null { return this.session.serialPlan(); }

  closesSession(line: string): boolean {
    const match = resolveAbbreviation(line.trim().toLowerCase(), this.navigationVocabulary());
    if (match.kind !== 'unique') return false;
    return match.keyword === 'logout' || ((match.keyword === 'exit' || match.keyword === 'quit') && (this.mode === 'exec' || this.mode === 'privileged'));
  }

  private dispatch(tokens: string[], negated: boolean): string {
    if (this.mode === 'exec' || this.mode === 'privileged') return this.execCommand(tokens);

    const answer = this.configFamilyCommand(tokens, negated);
    if (answer !== ASA_INVALID_INPUT) return answer;

    return this.execCommand(tokens);
  }

  private configFamilyCommand(tokens: string[], negated: boolean): string {
    const answer = this.configCommand(tokens, negated);
    if (answer !== ASA_INVALID_INPUT) this.mode = 'config';
    return answer;
  }

  private unimplementedMatch(line: string): string | undefined {
    return Object.keys(ASA_UNIMPLEMENTED_REASONS).find(key => line.startsWith(key));
  }

  private navigationVocabulary(): string[] {
    const words = ['exit', 'login', 'logout', 'quit'];
    if (this.mode !== 'exec' && this.mode !== 'privileged') words.push('end');
    if (this.mode === 'exec') words.push('enable');
    if (this.mode === 'privileged') words.push('disable', 'configure');
    return words;
  }

  private navigate(tokens: string[]): string | null {
    const [typed, ...rest] = tokens;
    const vocabulary = this.navigationVocabulary();
    const match = resolveAbbreviation(typed, vocabulary);
    if (match.kind === 'ambiguous') return asaAmbiguous(typed ?? '');
    if (match.kind === 'none') return null;
    const head = match.keyword;

    if (head === 'enable') {
      const level = rest[0] === undefined ? 15 : Number(rest[0]);
      if (!Number.isInteger(level) || level < 0 || level > 15) return ASA_INVALID_INPUT;
      this.session.enable(level);
      return '';
    }
    if (head === 'login') return ASA_LOGIN_NEEDS_DIALOGUE;
    if (head === 'disable' || head === 'logout') { this.clearSubMode(); this.session.disable(); return ''; }

    if (head === 'configure') {
      if (!expandsTo(rest[0], 'terminal', ['terminal'])) return ASA_INVALID_INPUT;
      this.mode = 'config';
      return '';
    }

    if (head === 'end') {
      this.fsm.end();
      this.clearSubMode();
      return '';
    }

    if (head === 'exit' || head === 'quit') {
      this.fsm.exit();
      if (this.mode === 'exec') this.session.disable();
      this.clearSubMode();
      return '';
    }

    return null;
  }

  private clearSubMode(): void {
    this.interfaces.forgetSelection();
    this.access.forgetSelection();
    this.siteToSite.forgetSelection();
    if (!this.mode.startsWith('config-pmap')) this.servicePolicies.forgetSelection();
    this.currentDnsGroup = undefined;
  }

  takePendingAsync(): Promise<string> | null {
    const pending = this.pendingAsync;
    this.pendingAsync = null;
    return pending;
  }

  private nameifs(): string[] {
    return this.fw.getInterfaceTable().names().map((name) => this.fw.getZoneTable().zoneOf(name)).filter((zone): zone is string => zone !== undefined);
  }

  private afterResolving(target: string, run: () => string): string {
    this.fw.applyDnsConfiguration();
    if (!this.fw.settlesLater(target)) return run();
    this.pendingAsync = this.fw.awaitHostName(target).then(() => { this.fw.applyDnsConfiguration(); return run(); });
    return '';
  }

  ping(words: readonly string[]): string {
    const tcp = words[0] === 'tcp';
    const rest = tcp ? words.slice(1) : [...words];
    const source = rest.length > 1 && this.nameifs().includes(rest[0]) ? rest.shift() : undefined;
    void source;
    const target = rest.shift();
    if (target === undefined) return '% Incomplete command.';
    const port = tcp ? rest.shift() : undefined;
    if (tcp && port === undefined) return '% Incomplete command.';
    let repeat = 5;
    let timeout = 2;
    while (rest.length > 0) {
      const keyword = rest.shift();
      const value = Number(rest.shift());
      if (!Number.isInteger(value) || value < 1) return ASA_INVALID_INPUT;
      if (keyword === 'repeat') repeat = value;
      else if (keyword === 'timeout') timeout = value;
      else return ASA_INVALID_INPUT;
    }
    return this.afterResolving(target, () => (tcp ? this.tcpPing(target, port as string, repeat, timeout) : this.icmpPing(target, repeat, timeout)));
  }

  private pingReport(header: string[], rows: CiscoPingRow[], count: number): string {
    const marks = rows.map((row) => (row.success ? '!' : '?')).join('');
    return [...header, marks, formatCiscoPingSummary(rows, count)].join('\n');
  }

  private icmpPing(target: string, repeat: number, timeout: number): string {
    const run = this.fw.beginPing(target);
    if ('refusal' in run) return UNKNOWN_HOST_MESSAGE;
    const rows: CiscoPingRow[] = [];
    for (let sequence = 0; sequence < repeat; sequence++) {
      const reply = run.step(sequence);
      rows.push({ success: reply !== null, rttMs: 0, ttl: 0, seq: sequence, fromIP: target });
    }
    return this.pingReport([`Sending ${repeat}, 100-byte ICMP Echos to ${target}, timeout is ${timeout} seconds:`], rows, repeat);
  }

  private tcpPing(target: string, port: string, repeat: number, timeout: number): string {
    const address = this.fw.resolvedAddressOf(target);
    const portNumber = Number(port);
    if (address === null || !Number.isInteger(portNumber) || portNumber < 1 || portNumber > 65535) return UNKNOWN_HOST_MESSAGE;
    const rows: CiscoPingRow[] = [];
    for (let sequence = 0; sequence < repeat; sequence++) {
      const socket = this.fw.probeTcp(address, portNumber);
      rows.push({ success: socket, rttMs: 0, ttl: 0, seq: sequence, fromIP: address });
    }
    const local = this.fw.localAddressToward(address) ?? '0.0.0.0';
    return this.pingReport([
      'Type escape sequence to abort.',
      'No source specified. Pinging from identity interface.',
      `Sending ${repeat} TCP SYN requests to ${address} port ${portNumber}`,
      `from ${local}, timeout is ${timeout} seconds:`,
    ], rows, repeat);
  }

  traceroute(words: readonly string[]): string {
    const target = words[0];
    if (target === undefined) return '% Incomplete command.';
    if (words.length > 1) return ASA_INVALID_INPUT;
    return this.afterResolving(target, () => {
      const route = this.fw.traceRoute(target);
      if (route === null) return UNKNOWN_HOST_MESSAGE;
      return [`Tracing the route to ${route.address}`, ...route.hops.map((hop) => {
        const hopAddress = hop.from ?? '*';
        const times = hop.from === undefined ? '* * *' : '0 msec 0 msec 0 msec';
        return `${padToWidth(String(hop.ttl), 2, 'right')} ${hopAddress} ${times}`.replace(/ \* \* \*$/, hop.from === undefined ? ' * * *' : '');
      })].join('\n');
    });
  }

  route(words: readonly string[]): string {
    const [nameif, network, mask, gateway, metricWord] = words;
    if (gateway === undefined) return '% Incomplete command.';
    const metric = metricWord === undefined ? 1 : Number(metricWord);
    if (!this.nameifs().includes(nameif) || !isValidIPv4(network) || !isValidIPv4(mask) || !isValidIPv4(gateway) || !Number.isInteger(metric) || metric < 1 || metric > 255) return ASA_INVALID_INPUT;
    this.fw.addRoute(nameif, network, mask, gateway, metric);
    this.state.routeLines.push({ nameif, network, mask, gateway, metric });
    return '';
  }

  removeRoute(words: readonly string[]): string {
    const [nameif, network, mask, gateway] = words;
    if (gateway === undefined) return '% Incomplete command.';
    const index = this.state.routeLines.findIndex((line) => line.nameif === nameif && line.network === network && line.mask === mask && line.gateway === gateway);
    if (index < 0) return ASA_INVALID_INPUT;
    this.state.routeLines.splice(index, 1);
    this.fw.removeRoute(network, mask, gateway);
    return '';
  }

  dnsDomainLookup(nameif: string, enabled: boolean): string {
    if (!this.nameifs().includes(nameif)) return ASA_INVALID_INPUT;
    if (enabled) this.state.dnsLookupInterfaces.add(nameif);
    else this.state.dnsLookupInterfaces.delete(nameif);
    return '';
  }

  dnsServerGroup(name: string): string {
    if (!this.state.dnsGroups.has(name)) this.state.dnsGroups.set(name, { servers: [], domain: '' });
    this.currentDnsGroup = name;
    this.mode = 'config-dns-server-group';
    return '';
  }

  nameServer(addresses: readonly string[], present: boolean): string {
    const group = this.currentDnsGroup === undefined ? undefined : this.state.dnsGroups.get(this.currentDnsGroup);
    if (group === undefined) return ASA_INVALID_INPUT;
    for (const address of addresses) {
      const at = group.servers.indexOf(address);
      if (present && at < 0) group.servers.push(address);
      if (!present && at >= 0) group.servers.splice(at, 1);
    }
    return group.servers.length > 6 ? ASA_INVALID_INPUT : '';
  }

  groupDomainName(name: string, present: boolean): string {
    const group = this.currentDnsGroup === undefined ? undefined : this.state.dnsGroups.get(this.currentDnsGroup);
    if (group === undefined) return ASA_INVALID_INPUT;
    group.domain = present ? name : '';
    return '';
  }

  private execCommand(tokens: string[]): string {
    const [head, ...rest] = tokens;
    if (head === 'packet-tracer') return this.packetTracer(rest);
    if (head === 'clear') return this.clearCommand(rest);
    return ASA_INVALID_INPUT;
  }

  private configCommand(tokens: string[], negated: boolean): string {
    const [head, ...rest] = tokens;

    if (head === 'logging') return this.loggingCommand(tokens.slice(1), negated);
    if (head === 'same-security-traffic') return this.sameSecurityTraffic(rest, negated);
    if (head === 'hostname') { this.fw.setName(rest[0]); return ''; }
    if (head === 'ssh' || head === 'telnet') return this.managementAccess(head, rest, negated);
    if (head === 'crypto' && rest[0] === 'key' && rest[1] === 'generate') return '';
    return ASA_INVALID_INPUT;
  }

  private managementAccess(service: AsaManagementService, rest: string[], negated: boolean): string {
    if (service === 'ssh') {
      const setting = this.sshSetting(rest, negated);
      if (setting !== null) return setting;
    }
    if (rest[0] === 'timeout' || rest[0] === 'version' || rest[0] === 'scopy') return '';
    const [network, mask, iface] = rest;
    if (!network || !mask || !iface) return ASA_INVALID_INPUT;
    if (!isContiguousMask(mask) || IPAddress.tryParse(network) === null) return ASA_INVALID_INPUT;
    const ports = this.fw.getZoneTable().interfacesOf(iface);
    if (ports.length === 0) return ASA_INVALID_INPUT;
    const entries = this.state.managementSources;
    const same = (e: AsaManagementSource) =>
      e.service === service && e.network === network && e.mask === mask && e.iface === iface;
    const index = entries.findIndex(same);
    if (negated) {
      if (index >= 0) entries.splice(index, 1);
    } else if (index < 0) {
      entries.push({ service, network, mask, iface });
    }
    this.applyManagementSources(service, iface, ports);
    return '';
  }

  private applyManagementSources(
    service: AsaManagementService, iface: string, ports: readonly string[],
  ): void {
    const mine = this.state.managementSources.filter(e => e.service === service && e.iface === iface);
    for (const name of ports) {
      const current = ASA_MANAGEMENT_SERVICES.filter((s) => this.fw.allowsAccess(name, s));
      if (mine.length === 0) {
        this.fw.clearManagementSources(service, name);
        this.fw.setAllowedAccess(name, current.filter((s) => s !== service));
        continue;
      }
      this.fw.setManagementSources(service, name, mine.map(e => ({ network: e.network, mask: e.mask })));
      this.fw.setAllowedAccess(name, [...new Set([...current, service])]);
    }
  }

  private sshSetting(rest: string[], negated: boolean): string | null {
    const [keyword, value] = rest;
    if (keyword === 'timeout') {
      if (negated) {
        this.state.sshTimeoutMinutes = ASA_SSH_DEFAULT_TIMEOUT_MINUTES;
      } else {
        const minutes = Number(value);
        if (!Number.isInteger(minutes) || minutes < 1 || minutes > 60) return ASA_INVALID_INPUT;
        this.state.sshTimeoutMinutes = minutes;
      }
      this.fw.setAdminIdleTimeout(this.state.sshTimeoutMinutes);
      return '';
    }
    if (keyword === 'version') {
      if (negated) { this.state.sshVersion = null; return ''; }
      if (value !== '1' && value !== '2') return ASA_INVALID_INPUT;
      this.state.sshVersion = value === '1' ? 1 : 2;
      return '';
    }
    if (keyword === 'key-exchange') return this.sshKeyExchange(rest.slice(1), negated);
    if (keyword === 'cipher') return this.sshCipher(rest.slice(1), negated);
    if (keyword === 'scopy') {
      if (value !== 'enable') return ASA_INVALID_INPUT;
      this.state.sshScopy = !negated;
      return '';
    }
    return null;
  }

  private sshKeyExchange(rest: string[], negated: boolean): string {
    if (rest[0] !== 'group') return ASA_INVALID_INPUT;
    if (negated) this.state.sshKeyExchangeGroup = null;
    else if (rest[1] !== undefined && rest[1] in ASA_KEY_EXCHANGE_GROUPS) this.state.sshKeyExchangeGroup = rest[1];
    else return ASA_INVALID_INPUT;
    this.fw.applySshAlgorithms();
    return '';
  }

  private sshCipher(rest: string[], negated: boolean): string {
    const family = rest[0];
    if (family !== 'encryption' && family !== 'integrity') return ASA_INVALID_INPUT;
    if (negated) {
      if (family === 'encryption') this.state.sshEncryptionCustom = [];
      else this.state.sshIntegrityCustom = [];
    } else {
      if (rest[1] !== 'custom' || !rest[2]) return ASA_INVALID_INPUT;
      const names = rest[2].split(':');
      const known = family === 'encryption' ? IMPLEMENTED_CIPHERS : IMPLEMENTED_MACS;
      if (names.some((name) => !known.includes(name))) return ASA_INVALID_INPUT;
      if (family === 'encryption') this.state.sshEncryptionCustom = names;
      else this.state.sshIntegrityCustom = names;
    }
    this.fw.applySshAlgorithms();
    return '';
  }

  private sameSecurityTraffic(rest: string[], negated: boolean): string {
    if (rest[0] !== 'permit') return ASA_INVALID_INPUT;
    if (rest[1] !== 'inter-interface' && rest[1] !== 'intra-interface') return ASA_INVALID_INPUT;

    this.fw.setSameSecurityTraffic(rest[1], !negated);
    return '';
  }

  private interfaceNamed(zoneName: string): string | undefined {
    return this.fw.getZoneTable().interfacesOf(zoneName)[0];
  }

  private packetTracer(rest: string[]): string {
    if (this.mode === 'exec') return ASA_INVALID_INPUT;
    if (rest[0] !== 'input') return ASA_INVALID_INPUT;

    const ingressPort = this.interfaceNamed(rest[1]);
    if (!ingressPort) return ASA_INVALID_INPUT;

    const flow = parseTracerFlow(rest.slice(2));
    if (!flow) return ASA_INVALID_INPUT;

    const result = this.fw.simulate({ ingressPort, ...flow });
    return renderPacketTracer(result, iface => this.fw.getZoneTable().zoneOf(iface));
  }

  private showNameif(): string {
    const lines = ['Interface                Name                     Security'];
    for (const iface of this.fw.getInterfaceTable().names()) {
      const zone = this.fw.getZoneTable().zoneOf(iface);
      if (!zone) continue;
      const level = this.fw.getZoneTable().getZone(zone)?.securityLevel ?? 0;
      lines.push(`${padToWidth(iface, 25)}${padToWidth(zone, 25)}${level}`);
    }
    return lines.join('\n');
  }

  private showConn(withLines: boolean): string {
    const sessions = this.fw.getSessionTable().view().all();
    const header = `${sessions.length} in use, ${sessions.length} most used`;
    if (!withLines || sessions.length === 0) return header;

    const now = this.fw.now();
    return [header, ...sessions.map(session => connLine(session, now, this.zoneName.bind(this)))]
      .join('\n');
  }

  private connectionFilter(words: readonly string[]): ((session: FirewallSession) => boolean) | null {
    const tests: Array<(session: FirewallSession) => boolean> = [];
    for (let at = 0; at < words.length; at++) {
      const keyword = words[at].toLowerCase();
      const value = words[at + 1];
      if (keyword === 'all') continue;
      if (value === undefined) return null;
      at++;
      if (keyword === 'address' && isValidIPv4(value)) {
        tests.push(session => [session.c2s.sourceIP, session.c2s.destIP].includes(value));
      } else if (keyword === 'port' && /^\d{1,5}$/.test(value) && Number(value) <= 65535) {
        tests.push(session => [session.c2s.sourcePort, session.c2s.destPort].includes(Number(value)));
      } else if (keyword === 'protocol' && value.toLowerCase() in ASA_PROTOCOL_NUMBERS) {
        tests.push(session => session.c2s.protocol === ASA_PROTOCOL_NUMBERS[value.toLowerCase()]);
      } else {
        return null;
      }
    }
    return session => tests.every(test => test(session));
  }

  private clearCommand(rest: string[]): string {
    if (rest[0] === 'conn') {
      const matches = this.connectionFilter(rest.slice(1));
      if (matches === null) return ASA_INVALID_INPUT;
      this.fw.getSessionTable().clearMatching(matches);
      return '';
    }
    if (rest[0] === 'logging' && rest[1] === 'buffer') {
      if (rest.length > 2) return ASA_INVALID_INPUT;
      this.fw.getLoggingConfig().clearBuffer();
      return '';
    }
    return ASA_INVALID_INPUT;
  }

  private loggingCommand(args: string[], negated: boolean): string {
    let translated = args;
    if (args[0] === 'enable') translated = ['on', ...args.slice(1)];

    if (args[0] === 'host') {
      const iface = args[1];
      const address = args[2];
      if (iface === undefined || address === undefined) return ASA_INVALID_INPUT;
      if (!this.interfaceNamed(iface)) return ASA_INVALID_INPUT;

      if (negated) this.state.loggingHostInterfaces.delete(address);
      else this.state.loggingHostInterfaces.set(address, iface);
      translated = ['host', address, ...args.slice(3)];
    }
    const error = this.fw.getLoggingConfig().applyLogging(translated, negated);
    if (error !== null) return ASA_INVALID_INPUT;

    this.fw.syncSyslogAgent();
    return '';
  }

  private zoneName(iface: string): string {
    return this.fw.getZoneTable().zoneOf(iface) ?? iface;
  }

  private showVersion(): string {
    return [
      `Cisco Adaptive Security Appliance Software Version ${ASA_PROFILE.defaultVersion}`,
      '',
      `${this.fw.getName()} up 0 days 0 hours`,
    ].join('\n');
  }
}

import { parsePipeFilter, applyPipeFilter } from '../../../shells/cli-utils';
import { IMPLEMENTED_CIPHERS, IMPLEMENTED_MACS } from '../../../../protocols/ssh/transport/SshAlgorithms';
import {
  ASA_DEFAULT_DNS_GROUP, DNS_DEFAULT_RETRIES, DNS_DEFAULT_TIMEOUT, ASA_KEY_EXCHANGE_GROUPS, ASA_SSH_DEFAULT_TIMEOUT_MINUTES,
  SSH_CIPHER_LEVELS, type SshCipherLevel, type AsaManagementService, type AsaManagementSource, type AsaRunningState,
} from './AsaRunningState';
import type { AsaFirewall } from './AsaFirewall';
import { IPAddress } from '../../../../core/types';
import { isValidIPv4, isValidIPv6 } from '@/network/core/ip';
import { AsaAccessCommands } from './commands/AsaAccessCommands';
import { AsaInterfaceCommands } from './commands/AsaInterfaceCommands';
import { AsaRoutingCommands } from './commands/AsaRoutingCommands';
import { AsaInspectPolicyCommands } from './commands/AsaInspectPolicyCommands';
import { AsaServicePolicyCommands } from './commands/AsaServicePolicyCommands';
import { AsaNatCommands } from './commands/AsaNatCommands';
import { AsaConnectionCommands } from './commands/AsaConnectionCommands';
import { AsaTroubleshootingCommands } from './commands/AsaTroubleshootingCommands';
import { AsaDhcpCommands } from './commands/AsaDhcpCommands';
import { AsaFailoverCommands } from './commands/AsaFailoverCommands';
import { AsaAaaCommands } from './commands/AsaAaaCommands';
import { AsaSystemCommands } from './commands/AsaSystemCommands';
import { AsaFlowExportCommands } from './commands/AsaFlowExportCommands';
import { AsaMulticastCommands } from './commands/AsaMulticastCommands';
import { AsaUtilityCommands } from './commands/AsaUtilityCommands';
import type { AliasMode } from './utilities/AsaHousekeeping';
import type { CommandSpec } from '@/cli/CommandTable';
import { AsaWebvpnCommands } from './commands/AsaWebvpnCommands';
import { AsaDebugSession } from './debug/AsaDebugSession';
import { AsaDebugCommands } from './debug/AsaDebugCommands';
import { AsaPkiCommands } from './commands/AsaPkiCommands';
import { AsaThreatCommands } from './commands/AsaThreatCommands';
import { AsaReload } from './maintenance/AsaReload';
import { AsaBridgeCommands } from './commands/AsaBridgeCommands';
import { AsaNeighbourCommands } from './commands/AsaNeighbourCommands';
import { AsaGuardCommands } from './commands/AsaGuardCommands';
import { AsaBfdCommands } from './commands/AsaBfdCommands';
import { AsaOspf6Commands } from './commands/AsaOspf6Commands';
import { AsaDhcp6Commands } from './commands/AsaDhcp6Commands';
import { AsaDynamicDnsCommands } from './commands/AsaDynamicDnsCommands';
import { AsaIpv6Commands } from './commands/AsaIpv6Commands';
import { AsaFileCommands, FILE_VERBS } from './commands/AsaFileCommands';
import { AsaEventCommands } from './commands/AsaEventCommands';
import { AsaBgpListCommands } from './commands/AsaBgpListCommands';
import { AsaKeyChainCommands } from './commands/AsaKeyChainCommands';
import { AsaRouteMapCommands } from './commands/AsaRouteMapCommands';
import { AsaReachabilityCommands } from './commands/AsaReachabilityCommands';
import { AsaSnmpCommands } from './commands/AsaSnmpCommands';
import type { TerminalKind } from './snmp/AsaSnmpNotifications';
import { AsaTimeCommands } from './commands/AsaTimeCommands';
import { AsaLoggingCommands } from './commands/AsaLoggingCommands';
import { AsaVpnCommands } from './commands/AsaVpnCommands';
import { AsaAdministration } from './commands/AsaAdministration';
import { ASA_DEFAULT_PAGE, ASA_DEFAULT_WIDTH, type AsaCommandForm } from './AsaRunningState';
import { ASA_BANNERS } from './AsaBanners';
import { AsaSession } from './commands/AsaSession';
import { AsaConfiguration } from './commands/AsaConfiguration';
import { ASA_PROFILE } from './AsaProfile';

const ASA_MANAGEMENT_SERVICES = ['ping', 'ssh', 'telnet', 'http', 'https', 'snmp'] as const;
import { ASA_COMMAND_HELP, ASA_VOCABULARY } from './AsaVocabulary';
import {
  ASA_INCOMPLETE,
  ASA_INVALID_INPUT,
  ASA_LOGIN_NEEDS_DIALOGUE,
  ASA_STANDBY_WARNING,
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
import type { AsaPagerHost } from '@/cli/vendors/asa/asaSystemFamily';
import type { AsaBannerHost } from '@/cli/vendors/asa/asaTimeFamily';
import type { AsaTerminalHost } from '@/cli/vendors/asa/asaLoggingFamily';
import type { AsaNetworkHost } from '@/cli/vendors/asa/asaNetworkFamily';
import { namesInConfiguration, namesInstead } from './AsaNames';
import { AsaPingCommands, UNKNOWN_HOST_MESSAGE } from './commands/AsaPingCommands';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';

export type AsaMode = 'exec' | 'privileged' | 'config' | 'config-if' | 'config-subif' | 'config-object' | 'config-group' | 'config-dns-server-group'
  | 'config-service-object' | 'config-service-group' | 'config-protocol-group' | 'config-icmp-group' | 'config-time-range'
  | 'config-router-ospf'
  | 'config-router-eigrp'
  | 'config-router-rip'
  | 'config-router-bgp'
  | 'config-router-bgp-af' | 'config-router-bgp-af6'
  | 'config-cmap' | 'config-pmap' | 'config-pmap-c' | 'config-pmap-p'
  | 'config-cmap-regex' | 'config-cmap-http' | 'config-cmap-ftp' | 'config-pmap-http' | 'config-pmap-http-c' | 'config-pmap-http-p' | 'config-pmap-ftp' | 'config-pmap-ftp-c' | 'config-pmap-ftp-p' | 'config-pmap-esmtp' | 'config-pmap-esmtp-c' | 'config-pmap-esmtp-p'
  | 'config-ldap-attribute-map' | 'config-ca-trustpoint' | 'config-ca-crl' | 'config-ca-cert-map' | 'config-cert-chain' | 'config-ikev1-policy' | 'config-ikev2-policy' | 'config-ipsec-proposal' | 'config-ipsec-profile' | 'config-tunnel-general' | 'config-tunnel-ipsec' | 'config-tunnel-webvpn' | 'config-webvpn' | 'config-group-webvpn' | 'config-username-webvpn' | 'config-group-policy'
  | 'config-aaa-server-group' | 'config-aaa-server-host' | 'config-username' | 'config-sla-monitor' | 'config-sla-monitor-echo' | 'config-route-map' | 'config-applet' | 'config-router-ospf6' | 'config-keychain' | 'config-keychain-key' | 'config-bfd' | 'config-dhcpv6' | 'config-ddns-method';

const TYPED_SECRETS = [
  /\b(password|passwd|pre-shared-key|(?:failover|authentication) key|authentication-key(?: \d+ (?:md5|sha1|sha256|sha512|cmac))?|md5)(?: [078])? \S+/,
  /^(key)(?: [08])? \S+/, /^(logging ftp-server \S+ \S+ \S+)(?: [08])? \S+/, /^(snmp-server community)(?: [08])? \S+/, /^(snmp-server host .* community)(?: [08])? \S+/, /^(snmp-server user .* auth \S+) \S+(?= |$)/, /^(snmp-server user .* priv aes \d+) \S+/, /^(aaa-server \S+ (?:\(\S+\) )?host \S+) (?!timeout )\S+/,
];
const CONFIGURATION_VIEWS = ['running-config', 'startup-config'];
const LONGEST_HISTORY = 20;
const REFUSED = /^(ERROR|%)/;
const OWN_COMMAND = /^(no )?fail\w* lan u/;
const REPLICATED_EXEC = ['write memory', 'copy running-config startup-config'];
const FAMILY_WORDS = ['same-security-traffic', 'hostname', 'ssh', 'telnet', 'crypto'];

function isContiguousMask(mask: string): boolean {
  const parsed = IPAddress.tryParse(mask);
  if (parsed === null) return false;
  const bits = parsed.toUint32();
  const inverted = (~bits) >>> 0;
  return ((inverted + 1) & inverted) === 0;
}

export class AsaShell implements AsaShowHost, AsaNetworkHost, AsaTerminalHost, AsaBannerHost, AsaPagerHost {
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
  private readonly routing: AsaRoutingCommands;
  private readonly servicePolicies: AsaServicePolicyCommands;
  private readonly inspectPolicies: AsaInspectPolicyCommands;
  private readonly translations: AsaNatCommands;
  private readonly connections: AsaConnectionCommands;
  private readonly troubleshooting: AsaTroubleshootingCommands;
  private readonly siteToSite: AsaVpnCommands;
  private readonly dhcp: AsaDhcpCommands;
  private readonly failover: AsaFailoverCommands;
  private readonly logging: AsaLoggingCommands;
  private readonly aaa: AsaAaaCommands;
  private attended = true;
  private readonly time: AsaTimeCommands;
  private readonly snmp: AsaSnmpCommands;
  private readonly system: AsaSystemCommands;
  private readonly reachability: AsaReachabilityCommands;
  private readonly routeMaps: AsaRouteMapCommands;
  private readonly keyChains: AsaKeyChainCommands;
  private readonly bgpLists: AsaBgpListCommands;
  private readonly files: AsaFileCommands;
  private readonly pings: AsaPingCommands;
  private readonly ipv6: AsaIpv6Commands;
  private readonly dhcp6: AsaDhcp6Commands;
  private readonly ddns: AsaDynamicDnsCommands;
  private readonly ospf6: AsaOspf6Commands;
  private readonly bfd: AsaBfdCommands;
  private readonly guards: AsaGuardCommands;
  private readonly neighbours: AsaNeighbourCommands;
  private readonly bridges: AsaBridgeCommands;
  private readonly maintenance: AsaReload;
  private readonly threat: AsaThreatCommands;
  private readonly pki: AsaPkiCommands;
  private readonly utilities: AsaUtilityCommands;
  private readonly webvpn: AsaWebvpnCommands;
  private readonly debugs: AsaDebugSession;
  private readonly debugCommands: AsaDebugCommands;
  private readonly multicast: AsaMulticastCommands;
  private readonly flowExport: AsaFlowExportCommands;
  private readonly events: AsaEventCommands;
  private readonly typed: string[] = [];
  private pageLength?: number;
  private configuresHere = false;
  private monitoring = false;
  private readonly enteredBy = new Map<AsaMode, string>();
  private currentLine = '';
  private silent = false;
  private terminal: TerminalKind = 'console';
  private reconfiguredAtMs?: number;

  constructor(private readonly fw: AsaFirewall) {
    this.state = fw.runningState();
    this.access = new AsaAccessCommands(fw, { enter: (mode) => { this.mode = mode as AsaMode; } });
    this.session = new AsaSession(fw, { mode: () => this.mode, enter: (mode) => { this.mode = mode; }, attended: () => this.attended });
    this.administration = new AsaAdministration(fw, this.session, (mode, user) => { this.mode = mode as AsaMode; if (user !== undefined) this.siteToSite.selectUser(user); });
    this.aaa = new AsaAaaCommands(fw, { enter: (mode) => { this.mode = mode as AsaMode; }, later: (run) => { this.pendingAsync = run; return ''; }, configures: () => this.mode.startsWith('config') });
    const replay = (lines: readonly string[]): void => {
      const shell = new AsaShell(fw);
      shell.openAtConfiguration();
      shell.silent = true;
      for (const line of lines) shell.execute(line);
    };
    this.servicePolicies = new AsaServicePolicyCommands(fw, { enter: (mode) => { this.mode = mode as AsaMode; } });
    this.inspectPolicies = new AsaInspectPolicyCommands(fw, { enter: (mode) => { this.mode = mode as AsaMode; } });
    this.translations = new AsaNatCommands(fw, () => this.access.selectedNetworkObject());
    this.connections = new AsaConnectionCommands(fw);
    this.troubleshooting = new AsaTroubleshootingCommands(fw, {
      whenResolved: (names, run) => this.afterResolving(names, run),
      username: () => this.session.username,
    });
    this.dhcp = new AsaDhcpCommands(fw, () => this.interfaces.selectedRoutedPort());
    this.failover = new AsaFailoverCommands(fw);
    this.logging = new AsaLoggingCommands(fw);
    this.time = new AsaTimeCommands(fw);
    this.snmp = new AsaSnmpCommands(fw);
    this.system = new AsaSystemCommands(fw, () => this.typed);
    this.reachability = new AsaReachabilityCommands(fw, (mode) => { this.mode = mode as AsaMode; });
    this.siteToSite = new AsaVpnCommands(fw, { enter: (mode) => { this.mode = mode as AsaMode; } });
    this.configuration = new AsaConfiguration(fw, this.access, this.administration, this.servicePolicies, this.translations, this.siteToSite, this.failover, this.logging, this.aaa, this.time, this.snmp, this.reachability, () => this.bridges, () => this.routeMaps, () => this.events, () => this.flowExport, () => this.ipv6, () => this.ospf6, () => this.threat, () => this.multicast, () => this.pki, () => this.inspectPolicies, () => this.utilities, () => this.webvpn, replay);
    this.interfaces = new AsaInterfaceCommands(fw, {
      enter: (mode) => { this.mode = mode; },
      configurationLines: () => this.configuration.lines(),
      replay,
    }, this.siteToSite, this.dhcp);
    this.webvpn = new AsaWebvpnCommands(fw, { later: (run) => { this.pendingAsync = run; return ''; }, enter: (mode) => { this.mode = mode as AsaMode; }, policyAttributes: () => this.siteToSite.attributes, selectedTunnelGroup: () => this.siteToSite.selectedTunnelGroup() });
    this.debugs = new AsaDebugSession(() => fw.debugging());
    this.debugCommands = new AsaDebugCommands(this.debugs);
    this.utilities = new AsaUtilityCommands(fw, {
      show: (line) => { const output = this.perform(line); return output === ASA_INVALID_INPUT ? '' : output; },
      commandSpecs: (command) => this.specsNamed(command), availableCommands: () => this.help('').join('\n'),
      monitors: () => this.monitoring, selectedPort: () => this.interfaces.selectedRoutedPort(),
    });
    this.threat = new AsaThreatCommands(fw);
    this.pki = new AsaPkiCommands(fw, { enter: (mode) => { this.mode = mode as AsaMode; }, later: (run) => { this.pendingAsync = run; return ''; } });
    this.multicast = new AsaMulticastCommands(fw, () => this.interfaces.selectedRoutedPort());
    this.guards = new AsaGuardCommands(fw);
    this.neighbours = new AsaNeighbourCommands(fw);
    this.bridges = new AsaBridgeCommands(fw, { selectedPort: () => this.interfaces.selectedPort(), clearEverything: () => this.configuration.clearAll() });
    this.maintenance = new AsaReload(fw, () => this.configuration.writeMemory());
    this.bfd = new AsaBfdCommands(fw, { selectedPort: () => this.interfaces.selectedRoutedPort(), enter: (mode) => { this.mode = mode as AsaMode; } });
    this.ospf6 = new AsaOspf6Commands(fw, { enter: (mode) => { this.mode = mode as AsaMode; }, selectedPort: () => this.interfaces.selectedRoutedPort() });
    this.ipv6 = new AsaIpv6Commands(fw, () => this.interfaces.selectedRoutedPort());
    this.pings = new AsaPingCommands(fw, { withAddress: (target, run) => this.withAddress(target, run), takePendingAsync: () => this.takePendingAsync() });
    this.ddns = new AsaDynamicDnsCommands(fw, { selectedPort: () => this.interfaces.selectedRoutedPort(), enterMethod: () => { this.mode = 'config-ddns-method'; } });
    this.dhcp6 = new AsaDhcp6Commands(fw, { selectedPort: () => this.interfaces.selectedRoutedPort(), enterPool: () => { this.mode = 'config-dhcpv6'; } });
    this.files = new AsaFileCommands(fw, {
      later: (run) => { this.pendingAsync = run; return ''; }, runningText: () => this.configuration.showConfiguration('running-in-clear', []), writeMemory: () => this.configuration.writeMemory(), mergeStartup: () => this.configuration.mergeStartup(),
      captureText: (name) => this.troubleshooting.showCapture(name),
    });
    this.flowExport = new AsaFlowExportCommands(fw);
    this.events = new AsaEventCommands(fw, { enter: (mode) => { this.mode = mode as AsaMode; }, later: (run) => { this.pendingAsync = run; return ''; } });
    this.bgpLists = new AsaBgpListCommands(fw);
    this.keyChains = new AsaKeyChainCommands(fw, (mode) => { this.mode = mode as AsaMode; });
    this.routeMaps = new AsaRouteMapCommands(fw, { enter: (mode) => { this.mode = mode as AsaMode; }, selectedPort: () => this.interfaces.selectedRoutedPort() });
    this.routing = new AsaRoutingCommands(fw, { enter: (mode) => { this.mode = mode as AsaMode; }, selectedPort: () => this.interfaces.selectedRoutedPort() });
  }

  private get mode(): AsaMode { return this.fsm.mode; }
  private set mode(value: AsaMode) {
    this.fsm.mode = value;
    if (value.startsWith('config-')) this.enteredBy.set(value, this.currentLine);
  }

  getPrompt(): string {
    return buildPrompt(this.mode, this.promptHead(), ASA_PROMPTS);
  }

  private promptHead(): string {
    const { settings } = this.fw.failover();
    const state = `${this.fw.failover().isActive() ? 'act' : 'stby'}${settings.enabled ? '' : 'NoFailover'}`;
    const shown: Record<string, string | undefined> = {
      hostname: this.fw.getName(), domain: this.state.dnsGroups.get(ASA_DEFAULT_DNS_GROUP)?.domain, state, priority: settings.isPrimary() ? 'pri' : 'sec',
    };
    return this.state.promptWords.map((word) => shown[word]).filter(Boolean).join('/') || this.fw.getName();
  }

  replicatedLines(): readonly string[] { return this.configuration.replicatedLines(); }

  clearForReplication(): void { this.configuration.clearForReplication(); }

  modeWords(): string { return this.mode === 'config-if' || this.mode === 'config-subif' ? 'interface sub-command' : this.mode; }

  getMode(): AsaMode {
    return this.mode;
  }

  openUnrecordedAtPrivilegedExec(): void {
    this.silent = true;
    this.openAtPrivilegedExec();
  }

  openAtPrivilegedExec(): void {
    this.attended = false;
    this.session.enable();
  }

  openAs(user: string): void {
    this.terminal = 'virtual';
    this.session.openAs(user);
  }

  openAtConfiguration(): void {
    this.attended = false;
    this.session.enable();
    this.mode = 'config';
  }

  private socle(): AsaSocle {
    if (!this.socleInstance) {
      this.socleInstance = new AsaSocle(() => this.fw.getName(), this.device, {
        show: () => this, access: () => this.access, interfaces: () => this.interfaces, administration: () => this.administration, configuration: () => this.configuration,
        routing: () => this.routing, siteToSite: () => this.siteToSite, dhcp: () => this.dhcp, failover: () => this.failover, aaa: () => this.aaa, time: () => this.time, banners: () => this, snmp: () => this.snmp, system: () => this.system, reachability: () => this.reachability, routeMaps: () => this.routeMaps, files: () => this.files, ipv6: () => this.ipv6, dhcp6: () => this.dhcp6, ddns: () => this.ddns, ospf6: () => this.ospf6, bfd: () => this.bfd, guards: () => this.guards, neighbours: () => this.neighbours, bridge: () => this.bridges, maintenance: () => this.maintenance, keyChains: () => this.keyChains, bgpLists: () => this.bgpLists, threat: () => this.threat, multicast: () => this.multicast, pki: () => this.pki, utilities: () => this.utilities, debugging: () => this.debugCommands, webvpn: () => this.webvpn, flowExport: () => this.flowExport, events: () => this.events, pager: () => this, logging: () => this.logging, terminal: () => this,
        servicePolicies: () => this.servicePolicies, inspectPolicies: () => this.inspectPolicies, translations: () => this.translations,
        connections: () => this.connections, troubleshooting: () => this.troubleshooting,
      }, (mode) => { this.mode = mode as AsaMode; }, () => this.fw.bridging().mode === 'transparent', () => this.fw.inBridgeGroup(this.interfaces.selectedPort()));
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
    };
    return vues[view]();
  }

  private specsNamed(typed: string): { readonly command: string; readonly specs: readonly CommandSpec[] } | undefined {
    const match = resolveAbbreviation(typed, [...new Set(this.socle().suggestions('', this.mode, 'QUESTION_MARK').map(({ keyword }) => keyword))]);
    if (match.kind !== 'unique') return undefined;
    const specs = this.socle().specsOf(match.keyword, this.mode);
    return specs.length === 0 ? undefined : { command: match.keyword, specs };
  }

  consoleIdleMs(): number {
    const { authentication, housekeeping } = this.state;
    return authentication.has('serial') || (authentication.has('enable') && this.mode !== 'exec') ? housekeeping.consoleTimeoutMinutes * 60_000 : 0;
  }

  consoleIdled(): boolean {
    this.session.disable();
    return this.state.authentication.has('serial');
  }

  private legacyLines(input: string): HelpLine[] {
    const prefix = input.trimStart();
    return this.vocabulary().filter(word => word.startsWith(prefix))
      .map(word => ({ keyword: word, description: ASA_COMMAND_HELP[word] ?? '' }));
  }

  private socleLines(input: string): HelpLine[] {
    const stem = stemOf(input);
    return this.socle().suggestions(input, this.mode, 'QUESTION_MARK', true)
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
    const aliases = /\s/.test(inputBeforeQuestion) ? [] : this.state.housekeeping.shownAliases(inputBeforeQuestion, this.aliasMode());
    return aliases.length === 0 ? this.commandHelp(inputBeforeQuestion) : [...aliases, ...this.commandHelp(inputBeforeQuestion)];
  }

  private commandHelp(inputBeforeQuestion: string): readonly string[] {
    return helpOrRefusal(renderContinuationHelp(inputBeforeQuestion, mergeHelpLines(
      this.legacyLines(inputBeforeQuestion), this.socleLines(inputBeforeQuestion))),
      ASA_INVALID_INPUT);
  }

  private vocabulary(): readonly string[] {
    return ASA_VOCABULARY[this.mode];
  }

  private aliasMode(): AliasMode | undefined {
    if (this.mode === 'exec' || this.mode === 'privileged') return 'exec';
    if (this.mode === 'config') return 'configure';
    return this.mode === 'config-if' || this.mode === 'config-subif' ? 'interface' : undefined;
  }

  private expanded(line: string): string { return this.state.housekeeping.expand(line, this.aliasMode()); }

  execute(rawLine: string): string {
    const read = this.pki.read(rawLine);
    if (read !== undefined) { this.settleNames(); return read; }
    const typed = rawLine.trim();
    const line = typed.endsWith('?') ? typed : this.expanded(typed);
    if (line.length === 0) return '';

    const piped = parsePipeFilter(line);
    if (piped.filter) {
      const { filter } = piped;
      const output = this.execute(piped.cmd);
      this.pendingAsync = this.pendingAsync?.then((later) => applyPipeFilter(later, filter)) ?? null;
      return applyPipeFilter(output, filter);
    }

    if (line.endsWith('?')) {
      return this.help(line.slice(0, -1)).join('\n') || ASA_INVALID_INPUT;
    }

    if (this.attended) this.remember(line);
    const asksServer = this.attended && this.state.commandAuthorization?.group !== undefined;
    if (!asksServer && !this.authorized(line)) return ASA_UNAUTHORIZED;

    const unimplemented = this.unimplementedMatch(line);
    if (unimplemented) return asaNotImplemented(unimplemented, ASA_UNIMPLEMENTED_REASONS[unimplemented]);

    if (!asksServer) return this.replicated(line, () => this.perform(line));
    this.pendingAsync = this.serverAuthorizes(line).then((allowed) => {
      if (!allowed) return ASA_UNAUTHORIZED;
      const output = this.replicated(line, () => this.perform(line));
      return this.takePendingAsync() ?? output;
    });
    return '';
  }

  private remember(line: string): void {
    this.typed.push(line);
    if (this.typed.length > LONGEST_HISTORY) this.typed.shift();
  }

  private serverAuthorizes(line: string): Promise<boolean> {
    return this.fw.administrators().commandAllowed(this.session.username, this.shownLine(line), () => this.authorized(line));
  }

  private replicated(line: string, run: () => string): string {
    const failover = this.fw.failover();
    const announces = !this.silent && failover.replicatesCommands();
    const context = this.contextOf(this.mode);
    const changes = this.configures(line);
    const configures = !this.silent && failover.settings.enabled && changes;
    if (failover.isLocked() && !this.fw.isReplaying() && changes) return ASA_INVALID_INPUT;
    this.currentLine = line;
    const user = this.session.username;
    this.configuresHere = !this.silent && this.mode.startsWith('config') && changes;
    const configuring = this.mode.startsWith('config');
    const output = run();
    if (changes) this.settleNames();
    if (!this.silent && !failover.isReceiving() && !this.fw.isReplaying()) {
      if (!REFUSED.test(output)) this.recordCommand(user, line);
      if (configuring && !this.mode.startsWith('config')) this.leaveConfiguration();
    }
    if (!configures || REFUSED.test(output)) return output;
    if (announces) failover.replicateCommand(context, line);
    else if (!failover.isActive() && !failover.isReceiving() && !this.fw.isReplaying() && !OWN_COMMAND.test(line)) return [ASA_STANDBY_WARNING, output].filter(Boolean).join('\n');
    return output;
  }

  private settleNames(): void {
    const settle = (): void => { this.fw.dynamicDns().settle(); };
    settle();
    this.pendingAsync = this.pendingAsync?.then((output) => { settle(); return output; }) ?? null;
  }

  private recordCommand(user: string, line: string): void {
    const shown = this.shownLine(line);
    const head = resolveAbbreviation(line.split(/\s+/)[0], ['show', ...this.navigationVocabulary()]);
    if (head.kind === 'unique' && head.keyword === 'show') this.fw.logNumbered('111009', `User '${user}' executed cmd: ${shown}`);
    else {
      this.fw.logNumbered('111008', `User '${user}' executed the '${shown}' command.`);
      if (this.configuresHere) {
        this.fw.noteConfigured(user);
        this.reconfiguredAtMs = this.fw.getUptimeMs();
      }
      if (this.attended) this.fw.administrators().commandTyped(user, shown, this.requirementOf(line, (form, command) => this.session.requiredLevel(form, command)));
    }
  }

  private leaveConfiguration(): void {
    this.fw.snmpSettings().configurationLeft(this.terminal, this.reconfiguredAtMs);
    this.reconfiguredAtMs = undefined;
  }

  private shownLine(line: string): string { return TYPED_SECRETS.reduce((text, secret) => text.replace(secret, '$1 *****'), line); }

  banner(kind: string, text: string | undefined): string {
    const target = ASA_BANNERS.find((each) => each === kind)!;
    if (text === undefined) return this.state.banners.remove(target) ? '' : ASA_INVALID_INPUT;
    return this.state.banners.append(target, text) ? '' : ASA_INVALID_INPUT;
  }

  pageLines(): number { return this.pageLength ?? this.state.pagerLines; }

  sessionPager(lines: string): string { this.pageLength = Number(lines); return ''; }

  defaultPager(lines: string | undefined): string {
    this.state.pagerLines = lines === undefined ? ASA_DEFAULT_PAGE : Number(lines);
    this.pageLength = undefined;
    return '';
  }

  showPager(): string { return this.pageLines() === 0 ? 'no pager' : `pager lines ${this.pageLines()}`; }

  terminalWidth(columns: string | undefined): string { this.state.terminalWidth = columns === undefined ? ASA_DEFAULT_WIDTH : Number(columns); return ''; }

  showMessagesHere(on: boolean): string {
    this.monitoring = on;
    return '';
  }

  subscribeOutput(sink: (line: string) => void): () => void {
    this.fw.printOnConsole(sink);
    const stop = this.fw.getLoggingConfig().subscribeMonitor((line) => { if (this.monitoring) sink(line); });
    const closeDebugs = this.debugs.open(sink);
    return () => { this.fw.printOnConsole(undefined); stop(); closeDebugs(); };
  }

  private contextOf(mode: AsaMode): readonly string[] {
    const chain: string[] = [];
    for (let at: string | null | undefined = mode; at !== null && at !== undefined && at.startsWith('config-'); at = ASA_MODES[at].parent) {
      const entered = this.enteredBy.get(at as AsaMode);
      if (entered !== undefined) chain.unshift(entered);
    }
    return chain;
  }

  private configures(line: string): boolean {
    if (OWN_COMMAND.test(line)) return false;
    if (REPLICATED_EXEC.includes((this.socle().keywordsOf(line, this.mode) ?? []).join(' '))) return this.fw.failover().isActive();
    if (!this.mode.startsWith('config')) return false;
    return this.socle().configures(line, this.mode) ?? FAMILY_WORDS.includes(line.replace(/^no /, '').split(/\s+/)[0]);
  }

  private perform(line: string): string {
    const typedIn = this.mode;
    const attempt = this.socle().run(line, this.mode);
    if (attempt.status !== 'ok' || attempt.output === ASA_INVALID_INPUT) this.fsm.mode = typedIn;
    if (attempt.status === 'ok') return this.withNames(line, attempt.output);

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

  private withNames(line: string, output: string): string {
    if (!this.state.namesShown || this.state.names.size === 0) return output;
    const [verb, view] = this.socle().keywordsOf(line, this.mode) ?? [];
    if (verb === 'write' || (verb === 'show' && CONFIGURATION_VIEWS.includes(view))) return namesInConfiguration(output, this.state.names);
    return verb === 'show' && view !== 'dns-hosts' ? namesInstead(output, this.state.names) : output;
  }

  private authorized(line: string): boolean {
    return this.state.commandAuthorization === null || this.requirementOf(line, (form, command) => this.session.permits(form, command));
  }

  private requirementOf<T>(line: string, read: (form: AsaCommandForm, command: string) => T): T {
    const words = line.split(/\s+/);
    const body = words[0] === 'no' ? words.slice(1) : words;
    const navigation = resolveAbbreviation(body[0], this.navigationVocabulary());
    const [first, second, third] = navigation.kind === 'unique' ? [navigation.keyword] : this.socle().keywordsOf(line, this.mode) ?? body;
    if (first !== 'show' && first !== 'clear') return read('configure', first);
    const nested = second === 'running-config' || second === 'configure';
    return read(first, nested ? third ?? second : second ?? '');
  }

  interactionPlanFor(commandLine: string): CommandInteractionPlan | null {
    const line = this.expanded(commandLine.trim());
    if (!line) return null;
    if (this.state.commandAuthorization?.group === undefined) return this.authorized(line) ? this.dialogueFor(line) : null;
    const plan = this.dialogueFor(line);
    if (plan === null) return null;
    let allowed = false;
    return {
      steps: [
        { kind: 'run', run: async ({ output }) => { allowed = await this.serverAuthorizes(line); if (!allowed) output(ASA_UNAUTHORIZED); } },
        { kind: 'branch', to: () => (allowed ? null : 'refused') },
        ...plan.steps,
        { kind: 'label', name: 'refused' },
      ],
    };
  }

  private dialogueFor(line: string): CommandInteractionPlan | null {
    const [typed, argument, ...extra] = line.split(/\s+/);
    if (this.mode !== 'exec' && typed === 'test') return this.aaa.testPlan(line);
    if (this.mode.startsWith('config') && typed === 'crypto') return this.pki.dialogue(line);
    const verb = this.mode === 'exec' ? undefined : FILE_VERBS.find((each) => each === this.socle().keywordsOf(line, this.mode)?.[0]);
    if (argument === undefined && this.mode !== 'exec' && this.socle().keywordsOf(line, this.mode)?.[0] === 'ping') return this.pings.dialogue();
    if (verb !== undefined) return this.files.dialogue(verb, line.slice(typed.length).trim());
    if (this.mode !== 'exec' && this.socle().keywordsOf(line, this.mode)?.[0] === 'change-password') return this.administration.changePasswordPlan(line);
    if (this.mode !== 'exec' && this.socle().keywordsOf(line, this.mode)?.[0] === 'reload') return this.maintenance.dialogue(line.slice(typed.length).trim());
    if (extra.length > 0) return null;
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
    if (this.mode === 'exec' || this.mode === 'privileged') return ASA_INVALID_INPUT;

    return this.configFamilyCommand(tokens, negated);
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
    this.routing.forgetSelection();
    this.siteToSite.forgetSelection();
    this.aaa.forgetSelection();
    if (this.mode.startsWith('config-pmap')) return;
    this.servicePolicies.forgetSelection();
    this.inspectPolicies.forgetSelection();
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

  private afterResolving(targets: readonly string[], run: () => string): string {
    this.fw.applyDnsConfiguration();
    const awaited = targets.filter((target) => this.fw.settlesLater(target));
    if (awaited.length === 0) return run();
    this.pendingAsync = Promise.all(awaited.map((target) => this.fw.awaitHostReply(target))).then(() => { this.fw.applyDnsConfiguration(); return run(); });
    return '';
  }

  private withAddress(target: string, run: (address: string | null) => string): string {
    const typed = this.state.addressNamed(target);
    if (isValidIPv4(typed) || isValidIPv6(typed)) return run(typed);
    this.fw.applyDnsConfiguration();
    const known = this.fw.resolvedAddressOf(typed);
    if (known !== null || !this.fw.getDnsClient().awaitingReply(typed)) return run(known);
    this.pendingAsync = this.fw.awaitHostReply(typed).then(run);
    return '';
  }

  ping(words: readonly string[]): string { return this.pings.ping(words); }

  traceroute(words: readonly string[]): string {
    const target = words[0];
    if (target === undefined) return '% Incomplete command.';
    if (words.length > 1) return ASA_INVALID_INPUT;
    return this.afterResolving([target], () => {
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
    const [nameif, typedNetwork, mask, typedGateway, ...options] = words;
    const [network, gateway] = [this.namedAddress(typedNetwork), this.namedAddress(typedGateway)];
    if (gateway === undefined) return '% Incomplete command.';
    const metric = options.length === 0 || options[0] === 'track' ? 1 : Number(options.shift());
    const track = options[0] === 'track' && /^\d{1,3}$/.test(options[1] ?? '') && Number(options[1]) >= 1 && Number(options[1]) <= 500 ? Number(options[1]) : undefined;
    if (options.length !== (track === undefined ? 0 : 2) || (track !== undefined && this.fw.inBridgeGroup(this.fw.portNamed(nameif) ?? ''))) return ASA_INVALID_INPUT;
    if (!this.nameifs().includes(nameif) || !this.fw.leadsOut(nameif) || !isValidIPv4(network) || !isValidIPv4(mask) || !isValidIPv4(gateway) || !Number.isInteger(metric) || metric < 1 || metric > 255) return ASA_INVALID_INPUT;
    if (this.state.routeLines.some((line) => line.nameif === nameif && line.network === network && line.mask === mask && line.gateway === gateway)) this.removeRoute(words);
    this.state.routeLines.push({ nameif, network, mask, gateway, metric, track });
    if (this.fw.reachability().holds(track)) this.fw.addRoute(nameif, network, mask, gateway, metric);
    return '';
  }

  private namedAddress(word: string | undefined): string | undefined { return word === undefined ? undefined : this.state.addressNamed(word); }

  removeRoute(words: readonly string[]): string {
    const [nameif, typedNetwork, mask, typedGateway] = words;
    const [network, gateway] = [this.namedAddress(typedNetwork), this.namedAddress(typedGateway)];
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
    if (!this.state.dnsGroups.has(name)) this.state.dnsGroups.set(name, { servers: [], domain: '', retries: DNS_DEFAULT_RETRIES, timeout: DNS_DEFAULT_TIMEOUT });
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

  groupRetries(count: string | undefined): string { return this.groupNumber('retries', count, 0, 10, DNS_DEFAULT_RETRIES); }

  groupTimeout(seconds: string | undefined): string { return this.groupNumber('timeout', seconds, 1, 30, DNS_DEFAULT_TIMEOUT); }

  private groupNumber(setting: 'retries' | 'timeout', typed: string | undefined, low: number, high: number, standard: number): string {
    const group = this.currentDnsGroup === undefined ? undefined : this.state.dnsGroups.get(this.currentDnsGroup);
    const value = typed === undefined ? standard : Number(typed);
    if (group === undefined || !Number.isInteger(value) || value < low || value > high) return ASA_INVALID_INPUT;
    group[setting] = value;
    return '';
  }

  groupDomainName(name: string, present: boolean): string {
    const group = this.currentDnsGroup === undefined ? undefined : this.state.dnsGroups.get(this.currentDnsGroup);
    if (group === undefined) return ASA_INVALID_INPUT;
    group.domain = present ? name : '';
    return '';
  }

  private configCommand(tokens: string[], negated: boolean): string {
    const [head, ...rest] = tokens;

    if (head === 'same-security-traffic') return this.sameSecurityTraffic(rest, negated);
    if (head === 'hostname') { this.fw.setName(rest[0]); return ''; }
    if (head === 'ssh' || head === 'telnet') return this.managementAccess(head, rest, negated);
    return ASA_INVALID_INPUT;
  }

  private managementAccess(service: AsaManagementService, rest: string[], negated: boolean): string {
    if (service === 'ssh') {
      const setting = this.sshSetting(rest, negated);
      if (setting !== null) return setting;
    }
    if (rest[0] === 'timeout' || rest[0] === 'version' || rest[0] === 'scopy') return '';
    const [typedNetwork, mask, iface] = rest;
    const network = this.namedAddress(typedNetwork);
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
    if (keyword === 'stricthostkeycheck' && value === undefined) {
      this.state.sshStrictHostKeyCheck = !negated;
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
    const level = rest[1] as SshCipherLevel;
    if (negated || level in SSH_CIPHER_LEVELS[family]) {
      if (negated) this.state.sshLevels.delete(family);
      else this.state.sshLevels.set(family, level);
      if (family === 'encryption') this.state.sshEncryptionCustom = [];
      else this.state.sshIntegrityCustom = [];
    } else {
      if (rest[1] !== 'custom' || !rest[2]) return ASA_INVALID_INPUT;
      const names = rest[2].split(':');
      const known = family === 'encryption' ? IMPLEMENTED_CIPHERS : IMPLEMENTED_MACS;
      if (names.some((name) => !known.includes(name))) return ASA_INVALID_INPUT;
      this.state.sshLevels.delete(family);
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

}

import type { AsaUtilityCommands } from './AsaUtilityCommands';
import type { AsaWebvpnCommands } from './AsaWebvpnCommands';
import { bytesToHex, utf8ToBytes } from '@/crypto/encoding';
import { md5 } from '@/crypto/hash';
import type { AsaConfigurationHost } from '@/cli/vendors/asa/asaConfigurationFamily';
import type { AsaFirewall } from '../AsaFirewall';
import { ASA_NAT_SECTIONS, ASA_PROFILE } from '../AsaProfile';
import { DEFAULT_UNREACHABLE_RATE } from '../AsaIcmpRules';
import { ASA_DEFAULT_PAGE, ASA_DEFAULT_WIDTH, DNS_DEFAULT_RETRIES, DNS_DEFAULT_TIMEOUT } from '../AsaRunningState';
import { ASA_INCOMPLETE, ASA_OWN_ACCOUNT, ASA_INVALID_INPUT } from '../AsaMessages';
import type { AsaAdministration } from './AsaAdministration';
import { interfacesBootShutdown } from '@/network/devices/inspection/InterfaceStatusView';
import type { AsaAccessCommands } from './AsaAccessCommands';
import type { AsaNatCommands } from './AsaNatCommands';
import type { AsaInspectPolicyCommands } from './AsaInspectPolicyCommands';
import type { AsaServicePolicyCommands } from './AsaServicePolicyCommands';
import type { AsaFailoverCommands } from './AsaFailoverCommands';
import type { AsaFlowExportCommands } from './AsaFlowExportCommands';
import type { AsaMulticastCommands } from './AsaMulticastCommands';
import type { AsaPkiCommands } from './AsaPkiCommands';
import type { AsaThreatCommands } from './AsaThreatCommands';
import type { AsaOspf6Commands } from './AsaOspf6Commands';
import type { AsaIpv6Commands } from './AsaIpv6Commands';
import type { AsaEventCommands } from './AsaEventCommands';
import type { AsaBridgeCommands } from './AsaBridgeCommands';
import { TRANSPARENT_LINE } from '../bridge/AsaBridging';
import type { AsaRouteMapCommands } from './AsaRouteMapCommands';
import type { AsaReachabilityCommands } from './AsaReachabilityCommands';
import type { AsaSnmpCommands } from './AsaSnmpCommands';
import type { AsaTimeCommands } from './AsaTimeCommands';
import type { AsaAaaCommands } from './AsaAaaCommands';
import type { AsaLoggingCommands } from './AsaLoggingCommands';
import type { AsaVpnCommands } from './AsaVpnCommands';
import { maskAsaSecrets } from '../vpn/AsaVpnConfiguration';

const NAMED_SECTIONS = ['access-group', 'access-list', 'object', 'object-group', 'time-range'];
const SERVICE_POLICY_SECTIONS = ['class-map', 'policy-map', 'service-policy', 'timeout'];
const VPN_SECTIONS = ['crypto', 'tunnel-group', 'tunnel-group-map', 'group-policy', 'sysopt'];
const FAILOVER_SECTIONS = ['failover', 'monitor-interface', 'prompt'];
const GUARD_SECTIONS = ['ip', 'fragment', 'service', 'sysopt'] as const;
const OWN_LINE = /^(failover lan unit |firewall transparent$)/;
const NO_STARTUP = 'No Configuration';

export class AsaConfiguration implements AsaConfigurationHost {
  constructor(
    private readonly fw: AsaFirewall, private readonly access: AsaAccessCommands,
    private readonly administration: AsaAdministration,
    private readonly servicePolicies: AsaServicePolicyCommands, private readonly translations: AsaNatCommands,
    private readonly siteToSite: AsaVpnCommands,
    private readonly failover: AsaFailoverCommands,
    private readonly logging: AsaLoggingCommands,
    private readonly aaa: AsaAaaCommands,
    private readonly time: AsaTimeCommands,
    private readonly snmp: AsaSnmpCommands,
    private readonly reachability: AsaReachabilityCommands,
    private readonly bridges: () => AsaBridgeCommands,
    private readonly routeMaps: () => AsaRouteMapCommands,
    private readonly events: () => AsaEventCommands,
    private readonly flowExport: () => AsaFlowExportCommands,
    private readonly ipv6: () => AsaIpv6Commands,
    private readonly ospf6: () => AsaOspf6Commands,
    private readonly threat: () => AsaThreatCommands,
    private readonly multicast: () => AsaMulticastCommands,
    private readonly pki: () => AsaPkiCommands,
    private readonly inspectPolicies: () => AsaInspectPolicyCommands,
    private readonly utilities: () => AsaUtilityCommands,
    private readonly webvpn: () => AsaWebvpnCommands,
    private readonly replay: (lines: readonly string[]) => void,
  ) {}

  showConfiguration(which: 'running' | 'startup' | 'running-in-clear', section: readonly string[]): string {
    const { startupConfiguration } = this.fw.runningState();
    if (which === 'running-in-clear') return this.inClear();
    return maskAsaSecrets(which === 'startup' ? startupConfiguration ?? NO_STARTUP : this.inClear(section));
  }

  private inClear(section: readonly string[] = []): string {
    if (section.length === 0) return [': Saved', '', ':', `ASA Version ${ASA_PROFILE.defaultVersion} `, '!', ...this.lines(), ': end'].join('\n');
    return this.section(section).join('\n');
  }

  private section(words: readonly string[]): string[] {
    const everything = words[0] === 'all';
    if (everything) return words[1] === 'policy-map' ? this.kept(words.slice(1), this.fw.servicePolicies().configurationLines(true)) : [ASA_INVALID_INPUT];
    return this.kept(words, this.lines());
  }

  private kept(words: readonly string[], lines: readonly string[]): string[] {
    const named = words[0] === 'interface' && words[1] !== undefined ? this.fw.interfaceTyped(words.slice(1).join(' ')) : undefined;
    const wanted = (named === undefined ? words : ['interface', named]).map((word) => word.toLowerCase());
    const kept: string[] = [];
    let keeping = false;
    for (const line of lines) {
      if (line === '!') { keeping = false; continue; }
      if (!line.startsWith(' ')) {
        const typed = line.toLowerCase().replace(/^no /, '').split(' ');
        keeping = wanted.every((word, at) => typed[at] === word);
      }
      if (keeping) kept.push(line);
    }
    return words[0]?.toLowerCase() === 'dhcprelay' && words.length === 1 ? [...kept, ...this.fw.dhcpService().relayInterfaceLines()] : kept;
  }

  lines(): string[] {
    const { fw } = this;
    const state = fw.runningState();
    const policy = fw.accessPolicy();
    const vpn = fw.siteToSite().configuration;
    const administration = this.administration.lines();
    const objectNat = this.translations.configurationLines(ASA_NAT_SECTIONS.auto);
    const lines = [
      ...(fw.bridging().mode === 'transparent' ? [TRANSPARENT_LINE] : []),
      `hostname ${fw.getName()}`,
      ...administration.early,
      ...this.utilities().lines().aliases,
      state.namesShown ? 'names' : 'no names', ...state.nameLines(),
      ...this.multicast().routingLines(),
      ...fw.dynamicDns().methodLines(),
      '!', ...this.interfaceLines(),
      ...fw.servicePolicies().applications.patterns.lines(),
      ...policy.timeRangeLines(),
      ...state.banners.lines(),
      state.ftpPassive ? 'ftp mode passive' : 'no ftp mode passive',
      ...(state.tftpServer === undefined ? [] : [['tftp-server', state.tftpServer.nameif, state.tftpServer.host, state.tftpServer.path].filter(Boolean).join(' ')]),
      ...fw.deviceClock().lines(),
      ...this.dnsLines(),
      ...(fw.sameSecurityTrafficEnabled('inter-interface') ? ['same-security-traffic permit inter-interface'] : []),
      ...(fw.sameSecurityTrafficEnabled('intra-interface') ? ['same-security-traffic permit intra-interface'] : []),
      ...policy.catalog.configurationLines(),
      ...policy.catalog.groupLines(),
      ...policy.lists.configurationLines(),
      ...this.denyFlowLines(),
      ...(state.pagerLines === ASA_DEFAULT_PAGE ? [] : [state.pagerLines === 0 ? 'no pager' : `pager lines ${state.pagerLines}`]),
      ...(state.terminalWidth === ASA_DEFAULT_WIDTH ? [] : [`terminal width ${state.terminalWidth}`]),
      ...fw.getLoggingConfig().asRunningConfigLines(),
      ...this.flowExport().lines(),
      ...this.namedInterfaceLines(),
      ...fw.bfdSettings().lines(),
      ...fw.failover().settings.lines(),
      ...fw.failover().settings.monitoringLines(),
      ...fw.guards().reversePathLines(),
      ...fw.guards().fragmentLines(),
      ...(state.icmp.rules.length === 0 && state.icmp.unreachable === DEFAULT_UNREACHABLE_RATE ? [] : state.icmp.lines()),
      ...this.utilities().lines().network,
      ...this.bridges().lines(),
      ...fw.arpGuard.lines(),
      ...[...state.staticArps].map(([where, mac]) => `arp ${where} ${mac}`),
      ...this.translations.configurationLines(ASA_NAT_SECTIONS.manual),
      '!',
      ...objectNat,
      ...(objectNat.length > 0 ? ['!'] : []),
      ...this.translations.configurationLines(ASA_NAT_SECTIONS.autoAfter),
      ...policy.lists.bindingLines(),
      ...this.routeMaps().prefixLines(),
      ...fw.dynamicRouting().bgpLists.lines(),
      ...this.routeMaps().routeMapLines(),
      ...this.multicast().pimLines(),
      ...fw.dynamicRouting().keyChains.lines(),
      ...fw.dynamicRouting().routerLines(),
      ...state.routeLines.map((route) => `route ${route.nameif} ${route.network} ${route.mask} ${route.gateway} ${route.metric}${route.track === undefined ? '' : ` track ${route.track}`}`),
      ...this.multicast().routeLines(),
      ...this.ospf6().routerLines(),
      ...this.ipv6().lines(),
      ...fw.servicePolicies().timeouts.lines(),
      ...this.aaa.lines(),
      ...this.aaa.trafficLines(),
      ...this.utilities().administrationLines(),
      ...administration.late,
      ...this.aaa.accountingLines(),
      ...this.snmp.lines(),
      ...this.snmp.sessionThresholdLines(),
      ...fw.established.lines(),
      ...fw.guards().serviceLines(),
      ...fw.guards().sysoptLines(),
      ...vpn.sysoptLines(),
      ...vpn.poolLines(), ...vpn.assignmentLines(),
      ...this.reachability.slaLines(),
      ...this.pki().lines(),
      ...vpn.cryptoLines(),
      ...this.reachability.trackLines(),
      ...this.managementLines(),
      ...(state.managementAccess === null ? [] : [`management-access ${state.managementAccess}`]),
      ...fw.dhcpService().serverLines(),
      ...fw.dhcpService().relayLines(),
      ...fw.dynamicDns().clientLines(),
      ...fw.dhcp6Service().poolLines(),
      ...fw.dhcp6Service().relayLines(),
      ...this.threat().lines(),
      ...this.time.ntpLines(),
      ...fw.siteToSite().webvpn.certificateLines(),
      ...fw.siteToSite().webvpn.globalLines(),
      ...vpn.groupPolicyLines(),
      ...this.administration.accountLines(),
      ...vpn.tunnelGroupLines((group) => fw.siteToSite().webvpn.groupLines(group)),
      ...vpn.groupMapLines(),
      '!',
      ...fw.servicePolicies().configurationLines(),
      ...this.logging.smtpLines(),
      ...this.events().lines(),
      ...(state.promptWords.length === 0 ? [] : [`prompt ${state.promptWords.join(' ')}`]),
    ];
    return lines;
  }

  private interfaceLines(): string[] {
    const dhcp = this.fw.dhcpService();
    const { forcedSpeeds, forcedDuplexes } = this.fw.runningState();
    return this.fw.interfaceNames().flatMap((name) => {
      const info = this.fw.getInterfaceTable().get(name);
      const shared = this.fw.failover().addressOf(name);
      const zone = this.fw.getZoneTable().zoneOf(name);
      const vlan = this.fw.getVlanInterface(name);
      const { tunnels } = this.fw.siteToSite().configuration;
      const down = tunnels.get(name)?.shutdown ?? !this.fw.getInterfaceTable().isUp(name);
      const group = this.fw.bridging().groups.groupOf(name);
      return [
        `interface ${name}`,
        ...(this.fw.isManagementOnly(name) ? [' management-only'] : []),
        ...this.utilities().interfaceLines(name),
        ...(info?.description ? [` description ${info.description}`] : []),
        ...(forcedSpeeds.has(name) ? [` speed ${forcedSpeeds.get(name)}`] : []),
        ...(forcedDuplexes.has(name) ? [` duplex ${forcedDuplexes.get(name)}`] : []),
        ...(down ? [' shutdown'] : []),
        ...(vlan === undefined ? [] : [vlan.vid === null ? ' no vlan' : ` vlan ${vlan.vid}`]),
        ...(!this.fw.mayBeNamed(name) ? [] : [
          zone === undefined ? ' no nameif' : ` nameif ${zone}`,
          ...(group === undefined ? [] : [` bridge-group ${group}`]),
          zone === undefined ? ' no security-level' : ` security-level ${this.fw.securityLevelOf(name) ?? 0}`,
        ]),
        ...(!this.fw.mayHoldAddress(name) ? [] : [dhcp.clientTakesRoute(name) !== undefined ? ` ip address dhcp${dhcp.clientTakesRoute(name) ? ' setroute' : ''}`
          : shared !== undefined ? ` ip address ${shared.active} ${shared.mask}${shared.standby === undefined ? '' : ` standby ${shared.standby}`}`
          : info?.ip && info.mask ? ` ip address ${info.ip} ${info.mask}` : ' no ip address']),
        ...dhcp.interfaceLines(name),
        ...this.fw.dynamicDns().interfaceLines(name),
        ...this.fw.dynamicRouting().interfaceLines(name),
        ...this.routeMaps().interfaceLines(name),
        ...this.ipv6().interfaceLines(name),
        ...this.fw.dhcp6Service().interfaceLines(name),
        ...this.ospf6().interfaceLines(name),
        ...this.fw.bfdSettings().interfaceLines(name),
        ...this.multicast().interfaceLines(name),
        ...this.fw.siteToSite().configuration.tunnelLines(name),
        '!',
      ];
    });
  }

  private namedInterfaceLines(): string[] {
    return this.fw.interfaceNames().flatMap((name) => {
      const zone = this.fw.getZoneTable().zoneOf(name);
      return zone === undefined ? [] : [`mtu ${zone} ${this.fw.getInterfaceTable().get(name)?.mtu ?? 1500}`];
    });
  }

  private dnsLines(): string[] {
    const { dnsLookupInterfaces, dnsGroups } = this.fw.runningState();
    return [
      ...[...dnsLookupInterfaces].map((nameif) => `dns domain-lookup ${nameif}`),
      ...[...dnsGroups].flatMap(([name, group]) => [
        `dns server-group ${name}`,
        ...group.servers.map((server) => ` name-server ${server}`),
        ...(group.retries === DNS_DEFAULT_RETRIES ? [] : [` retries ${group.retries}`]),
        ...(group.timeout === DNS_DEFAULT_TIMEOUT ? [] : [` timeout ${group.timeout}`]),
        ...(group.domain === '' ? [] : [` domain-name ${group.domain}`]),
      ]),
    ];
  }

  private denyFlowLines(): string[] {
    const { denyFlow } = this.fw.runningState();
    return (['alert-interval', 'deny-flow-max'] as const)
      .flatMap((key) => (denyFlow[key] === undefined ? [] : [`access-list ${key} ${denyFlow[key]}`]));
  }

  private managementLines(): string[] {
    const state = this.fw.runningState();
    return [
      ...state.managementSources.filter((source) => source.service === 'telnet').map((source) => `telnet ${source.network} ${source.mask} ${source.iface}`),
      ...state.managementSources.filter((source) => source.service === 'ssh').map((source) => `ssh ${source.network} ${source.mask} ${source.iface}`),
      `ssh timeout ${state.sshTimeoutMinutes}`,
      ...(state.sshVersion === null ? [] : [`ssh version ${state.sshVersion}`]),
      ...(state.sshStrictHostKeyCheck ? [] : ['no ssh stricthostkeycheck']),
      ...(state.sshScopy ? ['ssh scopy enable'] : []),
      ...(state.sshKeyExchangeGroup === null ? [] : [`ssh key-exchange group ${state.sshKeyExchangeGroup}`]),
      ...(state.sshHostKeyType === null ? [] : [`ssh key-exchange hostkey ${state.sshHostKeyType}`]),
      ...[...state.sshLevels].map(([family, level]) => `ssh cipher ${family} ${level}`),
      ...(state.sshEncryptionCustom.length === 0 ? [] : [`ssh cipher encryption custom ${state.sshEncryptionCustom.join(':')}`]),
      ...(state.sshIntegrityCustom.length === 0 ? [] : [`ssh cipher integrity custom ${state.sshIntegrityCustom.join(':')}`]),
    ];
  }

  writeMemory(): string {
    const text = this.inClear();
    const bytes = utf8ToBytes(text);
    const sum = bytesToHex(md5(bytes)).match(/.{8}/g)!.join(' ');
    this.fw.runningState().startupConfiguration = text;
    this.fw.runningState().savedChecksum = sum;
    return ['Building configuration...', `Cryptochecksum: ${sum}`, '', `${bytes.length} bytes copied in 0.210 secs`, '[OK]'].join('\n');
  }

  writeErase(): string {
    this.fw.runningState().startupConfiguration = null;
    return '[OK]';
  }

  mergeStartup(): string {
    const text = this.fw.runningState().startupConfiguration;
    if (text !== null) this.fw.mergeConfiguration(text);
    return '';
  }

  clearConfigure(words: readonly string[]): string {
    const [section, name, ...rest] = words;
    if (section === undefined) return ASA_INCOMPLETE;
    if (section === 'router') return rest.length < 2 && this.fw.dynamicRouting().clear(name, rest[0]) ? '' : ASA_INVALID_INPUT;
    if (section === 'crypto' && name === 'ca') return this.pki().clearSection(rest.join(' ')) ? '' : ASA_INVALID_INPUT;
    if (section === 'key') { if (name !== 'chain' || rest.length > 1) return ASA_INVALID_INPUT; this.fw.dynamicRouting().keyChains.clear(rest[0]); return ''; }
    if (section === 'ipv6' && name === 'prefix-list') return rest.length > 1 ? ASA_INVALID_INPUT : this.routeMaps().clearPrefixLists('ipv6', rest[0]);
    if (section === 'ipv6' && name === 'router') return rest.length > 0 ? ASA_INVALID_INPUT : this.ospf6().clearRouters();
    if (section === 'ip') return this.clearReversePath([name, ...rest]);
    if (rest.length > 0) return ASA_INVALID_INPUT;
    if (section === 'username' && name === undefined && this.administration.deletesItself()) return ASA_OWN_ACCOUNT;
    if (FAILOVER_SECTIONS.includes(section)) return name === undefined ? this.failover.clearConfiguration(section) : ASA_INVALID_INPUT;
    if (section === 'all') { this.clearEverything(); return ''; }
    if (NAMED_SECTIONS.includes(section)) return this.access.clearConfiguration(section, name) ? '' : ASA_INVALID_INPUT;
    if (SERVICE_POLICY_SECTIONS.includes(section)) return this.servicePolicies.clearConfiguration(section, name);
    if (section === 'sysopt' && name === undefined) { this.fw.guards().clear('sysopt'); this.fw.holdClosedConnections(false); }
    if (VPN_SECTIONS.includes(section)) return this.siteToSite.clearConfiguration(section, name);
    if (section === 'aaa-server') return this.aaa.clearConfiguration(name);
    if (section === 'regex') { if (name !== undefined) return ASA_INVALID_INPUT; this.inspectPolicies().clearRegexes(); return ''; }
    if (section === 'event') { if (name !== 'manager') return ASA_INVALID_INPUT; this.events().clear(); return ''; }
    if (this.bridges().clearConfiguration(section)) return name === undefined ? '' : ASA_INVALID_INPUT;
    if (section === 'route-map') return this.routeMaps().clearRouteMaps(name);
    if (section === 'prefix-list') return this.routeMaps().clearPrefixLists('ipv4', name);
    if (section === 'sla' && name !== 'monitor') return name === undefined ? ASA_INCOMPLETE : ASA_INVALID_INPUT;
    if (section === 'snmp-server' && name !== undefined) return this.snmp.clearSection(name);
    if (name !== undefined && section !== 'sla') return ASA_INVALID_INPUT;
    this.clearSection(section);
    return '';
  }

  private clearReversePath(words: readonly (string | undefined)[]): string {
    if (words.join(' ') !== 'verify reverse-path') return words[1] === undefined ? ASA_INCOMPLETE : ASA_INVALID_INPUT;
    this.fw.guards().clear('ip');
    return '';
  }

  replicatedLines(): string[] { return this.lines().filter((line) => !OWN_LINE.test(line)); }

  clearForReplication(): void { this.clearEverything(true); }

  clearAll(): void { this.clearEverything(); }

  private clearEverything(replicated = false): void {
    if (!replicated) this.failover.clearConfiguration('failover');
    this.failover.clearConfiguration('monitor-interface');
    this.failover.clearConfiguration('prompt');
    this.fw.dynamicRouting().clear();
    this.fw.dynamicRouting().keyChains.clear();
    this.fw.dynamicRouting().bgpLists.clear();
    this.fw.bfdSettings().clear();
    this.events().clear();
    this.threat().clear();
    this.multicast().clear();
    this.pki().clear();
    this.fw.dynamicRouting().ospf6.clear();
    this.fw.dynamicRouting().ospf6Interfaces.clear();
    this.fw.dynamicRouting().applyOspf6();
    this.fw.dhcp6Service().clear();
    this.fw.ipv6Settings().clear();
    this.flowExport().clear();
    this.fw.policyRoutes().bindings.clear();
    this.fw.policyRoutes().costs.clear();
    this.routeMaps().clearRouteMaps(undefined);
    this.routeMaps().clearPrefixLists('ipv4', undefined);
    this.routeMaps().clearPrefixLists('ipv6', undefined);
    for (const section of GUARD_SECTIONS) this.fw.guards().clear(section);
    this.fw.holdClosedConnections(false);
    this.fw.arpGuard.clear();
    this.fw.established.clear();
    this.siteToSite.clearAll();
    this.webvpn().clear();
    this.fw.servicePolicies().restoreDefaults();
    this.snmp.sessionThreshold(undefined);
    for (const section of ['command-alias', 'quota', 'access-group', 'access-list', 'nat', 'route', 'snmp-server', 'object-group', 'object', 'time-range']) {
      if (NAMED_SECTIONS.includes(section)) this.access.clearConfiguration(section, undefined);
      else this.clearSection(section);
    }
    for (const section of ['track', 'sla', 'icmp', 'management-access', 'pager', 'terminal', 'banner', 'clock', 'ntp', 'dhcprelay', 'dhcpd', 'ssh', 'telnet', 'dns', 'logging', 'smtp-server', 'ftp', 'tftp-server', 'mtu', 'arp', 'aaa', 'password-policy', 'username', 'passwd', 'privilege', 'same-security-traffic']) this.clearSection(section);
    this.aaa.clearConfiguration(undefined);
    this.fw.dynamicDns().clear();
    this.clearInterfaces(replicated);
    this.fw.clearBridging();
    this.clearSection('name');
    this.fw.runningState().enablePasswords.clear();
    this.fw.runningState().denyFlow['alert-interval'] = undefined;
    this.fw.runningState().denyFlow['deny-flow-max'] = undefined;
  }

  private clearSection(section: string): void {
    if (section === 'aaa' || section === 'auth-prompt') this.fw.trafficAccess().reset();
    if (section === 'auth-prompt') return;
    const state = this.fw.runningState();
    if (section === 'route') {
      for (const route of state.routeLines.splice(0)) this.fw.removeRoute(route.network, route.mask, route.gateway);
      return;
    }
    if (section === 'webvpn') { this.webvpn().closeGlobal(); return; }
    if (section === 'established') { this.fw.established.clear(); return; }
    if (section === 'arp') this.fw.arpGuard.clear();
    if (section === 'fragment' || section === 'service') { this.fw.guards().clear(section); return; }
    if (section === 'password-policy') { state.passwordPolicy.clear(); return; }
    if (section === 'ddns') { this.fw.dynamicDns().clearMethods(); return; }
    if (section === 'dhcpd') { this.fw.dhcpService().clearServer(); return; }
    if (section === 'dhcprelay') { this.fw.dhcpService().clearRelay(); return; }
    if (section === 'nat') { this.translations.clearConfiguration(); return; }
    if (section === 'dns') { state.dnsGroups.clear(); state.dnsLookupInterfaces.clear(); this.fw.applyDnsConfiguration(); return; }
    if (section === 'logging') { this.logging.clearConfiguration(); return; }
    if (section === 'snmp-server') { this.snmp.clearConfiguration(); return; }
    if (section === 'multicast-routing' || section === 'pim' || section === 'mroute') { this.multicast().clear(section); return; }
    if (section === 'threat-detection') { this.threat().clear(); return; }
    if (section === 'flow-export') { this.flowExport().clear(); return; }
    if (section === 'track' || section === 'sla') { this.reachability.clear(section); return; }
    if (section === 'ftp') { state.ftpPassive = true; return; }
    if (section === 'tftp-server') { state.tftpServer = undefined; return; }
    if (section === 'icmp') { state.icmp.clear(); return; }
    if (section === 'management-access') { state.managementAccess = null; return; }
    if (section === 'pager') { state.pagerLines = ASA_DEFAULT_PAGE; return; }
    if (section === 'terminal') { state.terminalWidth = ASA_DEFAULT_WIDTH; return; }
    if (section === 'banner') { state.banners.clear(); return; }
    if (section === 'clock') { this.time.clearClock(); return; }
    if (section === 'ntp') { this.time.clearNtp(); return; }
    if (section === 'interface') { this.clearInterfaces(); return; }
    this.replay(this.section([section]).map((line) => (line.startsWith('no ') ? line.slice(3) : `no ${line.trim()}`)));
  }

  private clearInterfaces(keepsLinks = false): void {
    this.fw.dynamicRouting().forgetInterfaces();
    this.fw.bfdSettings().clearInterfaces();
    this.fw.dynamicDns().forgetInterfaces();
    this.replay(this.fw.interfaceNames().filter((name) => !this.fw.failover().settings.reserves(name)).flatMap((name) => (this.fw.getVlanInterface(name) !== undefined || this.fw.getPort(name) === undefined || this.bridges().isBridgeInterface(name) ? [`no interface ${name}`] : [
      `interface ${name}`, 'no nameif', ...(this.fw.bridging().groups.groupOf(name) === undefined ? [] : ['no bridge-group']), 'no ip address', 'no description', 'no speed', 'no duplex', ...(this.fw.runningState().housekeeping.macAddresses.has(name) ? ['no mac-address'] : []), 'no management-only',
      ...(keepsLinks ? [] : [interfacesBootShutdown() ? 'shutdown' : 'no shutdown']),
    ])));
  }
}

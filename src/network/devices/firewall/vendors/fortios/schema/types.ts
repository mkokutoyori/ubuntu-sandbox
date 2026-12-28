import type { AccessProxyVip, AccessProxyDefinition, AccessProxyVirtualHost } from '../../../ztna/AccessProxyRegistry';
import type { CrlSource, CrlVerification } from '../../../vpn/CrlPolicy';
import type { OcspServerEntry, CertificateSettings } from '../../../vpn/OcspPolicy';
import type { VdomResource, VdomResourceLimits } from '../../../vdom/VdomLimits';
import type { ConsoleSettingsPatch } from '../../../mgmt/ConsoleSettings';
import type { SshAlgorithmPreferences } from '../../../../../protocols/ssh/transport/SshTransport';
import type { SessionHelperEntry } from '../../../session/SessionHelperTable';
import type { ProxyAddress } from '../../../proxy/ProxyAddresses';
import type { SnifferProfile } from '../../../inspection/PacketSniffers';
import type { InternetServiceCustom } from '../../../model/InternetServiceCustom';
import type { IpMacBindingEntry, IpMacBindingSetting } from '../../../session/IpMacBindings';
import type { InterfacePolicy } from '../../../inspection/InterfacePolicies';
import type { MulticastPolicy } from '../../../session/MulticastPolicies';
import type { ConfigSaveMode } from '../../../config/ConfigSaveMode';
import type { ConserveThresholds } from '../../../health/SystemLoad';
import type { LdbMonitorType } from '../../../health/LdbMonitor';
import type { LinkMonitorConfig } from '../../../health/LinkMonitor';
import type { LdbMethod } from '../../../nat/RealServerPool';
import type { ArgumentSpec, EnumValue } from '../../../../../../cli/ArgumentTypes';
import type { ObjectStore } from '../../../model/ObjectStore';
import type { LogSettingsPatch } from '../../../logging/LogSettings';
import type { PasswordExpiryPolicy } from '../../../mgmt/ManagementPlane';
import type { AccessList, PrefixList } from '../../../routing/AccessList';
import type { PeerType } from '../../../vpn/IpsecTunnelTable';
import type { PolicyStore } from '../../../model/PolicyStore';
import type { DosPolicyStore } from '../../../dos/DosPolicyStore';

import type { AccessGroup } from '../../../authz/AccessMatrix';
import type { SdwanConfiguration } from '../../../sdwan/SdwanTable';
import type { HaConfiguration } from '../../../ha/HaTypes';
import type { DhcpScope } from '../../../l3/FirewallDhcp';
import type { Dhcp6Scope } from '../../../l3/FirewallDhcp6';
import type {
  SyslogCollectorSettings, SyslogFilterSettings,
} from '../../../logging/SyslogCollectors';
import type { NtpSettings } from '../../../mgmt/FirewallNtp';
import type {
  SnmpCommunitySettings, SnmpMibViewSettings, SnmpSysinfoSettings, SnmpUserSettings,
} from '../../../mgmt/FirewallSnmp';
import type { FirewallDnsSettings } from '../../../l3/FirewallDnsClient';
import type { DnsServerInterface, DnsZone } from '../../../l3/FirewallDnsServer';

import type {
  BgpConfiguration, OspfConfiguration, RipConfiguration,
} from '../../../routing/DynamicRoutingTypes';
import type { SwitchGroupPatch } from '../../../l3/SwitchGroupTable';
import type { GeoIpOverride } from '../../../model/GeoIpOverrides';

export type FortiAccessGroup = AccessGroup;

export type FortiScope = 'global' | 'vdom' | 'both';

export interface FortiObjectView {
  readonly key: string;
  hasPhysicalKey(): boolean;
  effective(attribute: string): readonly string[];
  isExplicit(attribute: string): boolean;
  setting(path: string, attribute: string): readonly string[];
  childEntries(name: string): readonly FortiObjectView[];
  childSetting(name: string, attribute: string): readonly string[];
  childGroup(name: string): FortiObjectView | undefined;
  parentObject(): FortiObjectView | undefined;
}

export interface FortiSchemaEnvironment {
  setting(path: string, attribute: string): readonly string[];
  isPhysicalPort?(name: string): boolean;
  interfaceAddresses?(): readonly string[];
  interfaceIndex?(name: string): number;
  referenceHolders?(target: readonly string[], key: string, holders?: readonly string[]): readonly string[];
  keysHolding?(path: string, attribute: string, value: string): readonly string[];
}

export const EMPTY_ENVIRONMENT: FortiSchemaEnvironment = Object.freeze({
  setting: () => Object.freeze([]),
});

export interface FortiRejection {
  readonly lines: readonly string[];
  readonly code: number;
  readonly compact?: boolean;
  readonly bare?: boolean;
  readonly inline?: boolean;
  readonly token?: string;
}

export interface FortiAttributeSpec {
  readonly name: string;
  readonly help: string;
  readonly parts: readonly ArgumentSpec[];
  readonly optionalParts?: number;
  readonly completesWith?: readonly string[];
  readonly multiValue?: boolean;
  readonly maxLength?: number;
  readonly anyNetmask?: boolean;
  readonly rejects?: (value: string, object?: FortiObjectView, environment?: FortiSchemaEnvironment) => FortiRejection | null;
  readonly hiddenErrorAt?: 'attribute' | 'value';
  readonly checkedName?: string;
  readonly unknownAddressText?: boolean;
  readonly referenceTo?: readonly string[];
  readonly quoted?: boolean;
  readonly quoteValue?: (value: string) => boolean;
  readonly defaultValue?: readonly string[];
  readonly availableWhen?: (object: FortiObjectView) => boolean;
  readonly unimplemented?: string;
  readonly showDefault?: boolean;
  readonly showInGet?: boolean;
  readonly blankInGetUntilSet?: boolean;
  readonly shownInGetWhen?: (object: FortiObjectView) => boolean;
  readonly getDisplay?: (value: string) => string;
  readonly getDisplayAll?: (values: readonly string[]) => string;
  readonly canonical?: (value: string) => string;
  readonly unsetWhenEmpty?: boolean;
  readonly unsetAt?: string;
  readonly omittedAt?: string;
  readonly getEmpty?: string;
  readonly liveValue?: (key: string, environment: FortiSchemaEnvironment) => readonly string[];
  readonly readsValues?: (values: readonly string[]) => readonly string[] | FortiRejection;
  readonly unknownReference?: FortiRejection;
  readonly unsetRefusal?: (object: FortiObjectView) => FortiRejection | null;
  readonly namesHost?: boolean;
  readonly noticeOnSet?: (values: readonly string[], object: FortiObjectView) => string | null;
  readonly replacesOnSet?: Readonly<Record<string, readonly string[] | null>>;
  readonly impliesOnSet?: (values: readonly string[], object: FortiObjectView) => Readonly<Record<string, readonly string[]>>;
  readonly omittedWhenEmpty?: boolean;
  readonly absentFromGetWhenEmpty?: boolean;
  readonly acceptsEmptyValue?: boolean;
  readonly unimplementedValues?: Readonly<Record<string, string>>;
  readonly readOnly?: boolean;
  readonly hidden?: boolean;
  readonly secret?: boolean;
  readonly allowsReservedCharacters?: boolean;
  readonly appliesImmediately?: (
    values: readonly string[], context: FortiCommitContext,
  ) => void;
  readonly adjustsOnSet?: (values: readonly string[]) => FortiSetAdjustment | null;
  readonly datasourceReference?: boolean;
  readonly unknownReferenceCode?: number;
  readonly certificateReference?: boolean;
  readonly unknownReferenceLead?: (value: string) => string;
  readonly referenceExempts?: (value: string) => boolean;
  readonly acceptsValue?: (value: string) => boolean;
  readonly expectedValue?: string;
  readonly valueRefusal?: (
    value: string, environment: FortiSchemaEnvironment,
  ) => string | null;
}

export interface FortiSetAdjustment {
  readonly notice: string;
  readonly attribute: string;
  readonly values: readonly string[];
}

export interface FortiLeaveRefusal {
  readonly refusal: string;
}

export interface FortiLeaveQuestion {
  readonly lines: readonly string[];
  readonly otherwise: FortiSetAdjustment | FortiLeaveRefusal;
}

export type { LldpSetting, LldpVdomSetting } from '../../../l2/LldpIntent';
import type { LldpSetting, LldpVdomSetting } from '../../../l2/LldpIntent';
import type { LogRollingPolicy } from '../../../logging/LogRoller';

export interface FortiInterfacePatch {
  readonly explicitWebProxy?: boolean;
  readonly vrf?: number;
  readonly vdom?: string;
  readonly addressingMode?: 'static' | 'dhcp' | 'pppoe';
  readonly leasePolicy?: {
    readonly gateway: boolean;
    readonly distance: number;
    readonly dnsServerOverride: boolean;
  };
  readonly dhcpClient?: { readonly identifier: string; readonly renewTimeSec: number };
  readonly ip?: string;
  readonly remoteIp?: string;
  readonly loopback?: boolean;
  readonly mask?: string;
  readonly up?: boolean;
  readonly allowAccess?: readonly string[];
  readonly type?: string;
  readonly parent?: string;
  readonly vlanId?: number;
  readonly mtu?: number;
  readonly deviceIdentification?: boolean;
  readonly macOverride?: string;
  readonly aggregate?: {
    readonly members: readonly string[];
    readonly lacpMode: 'static' | 'active' | 'passive';
    readonly lacpSpeed: 'slow' | 'fast';
    readonly algorithm: 'L2' | 'L3' | 'L4';
    readonly minLinks: number;
    readonly minLinksDown: 'operational' | 'administrative';
    readonly lacpHaSecondary: boolean;
  };
  readonly netflowSampler?: 'disable' | 'tx' | 'rx' | 'both';
  readonly lldp?: {
    readonly transmission: LldpSetting;
    readonly reception: LldpSetting;
  };
}

export interface FortiStaticRoute {
  readonly id: string;
  readonly destination: string;
  readonly mask: string;
  readonly gateway: string;
  readonly iface: string;
  readonly distance: number;
  readonly priority: number;
  readonly weight: number;
  readonly blackhole: boolean;
  readonly enabled: boolean;
  readonly bfd: boolean;
  readonly vrf?: number;
  readonly sdwanZones?: readonly string[];
}

export interface FortiSchedulePatch {
  readonly name: string;
  readonly days: readonly string[];
  readonly start: string;
  readonly end: string;
  readonly onetime: boolean;
}

export interface FortiVip6Patch {
  readonly name: string;
  readonly externalFrom: string;
  readonly externalTo: string;
  readonly mappedFrom: string;
  readonly sources: readonly string[];
  readonly portForward?: {
    readonly protocol: 'tcp' | 'udp' | 'sctp';
    readonly externalFrom: number;
    readonly externalTo: number;
    readonly mappedFrom: number;
  };
}

export interface FortiNat64VipPatch extends Omit<FortiVip6Patch, 'mappedFrom'> {
  readonly mappedFrom?: string;
  readonly nat66MappedFrom?: string;
  readonly addRoute: boolean;
}

export interface FortiNat46VipPatch {
  readonly name: string;
  readonly externalFrom: string;
  readonly externalTo: string;
  readonly mappedFrom: string;
  readonly externalInterfaces: readonly string[];
  readonly sourceFilters: readonly string[];
  readonly arpReply: boolean;
  readonly addRoute: boolean;
  readonly followsNat44: boolean;
  readonly portForward?: FortiVip6Patch['portForward'];
}

export type FortiIpPool6Patch =
  | {
    readonly name: string; readonly type: 'overload'; readonly startIP: string; readonly endIP: string;
    readonly nat46: boolean; readonly addNat46Route: boolean;
  }
  | { readonly name: string; readonly type: 'nptv6'; readonly internalPrefix: string; readonly externalPrefix: string };

export interface FortiIpPoolPatch {
  readonly name: string;
  readonly type: string;
  readonly startIP: string;
  readonly endIP: string;
  readonly sourceStartIP?: string;
  readonly sourceEndIP?: string;
  readonly blockSize: number;
  readonly blocksPerUser: number;
  readonly pbaTimeout: number;
  readonly permitAnyHost: boolean;
  readonly arpReply: boolean;
  readonly nat64: boolean;
  readonly addNat64Route: boolean;
  readonly excludesSubnetEnds: boolean;
  readonly startPort: number;
  readonly endPort: number;
  readonly sessionQuotas: ReadonlyMap<number, number>;
  readonly arpInterface?: string;
  readonly associatedInterface?: string;
  readonly comment?: string;
}

export interface FortiVipPatch {
  readonly name: string;
  readonly externalAddress: string;
  readonly externalEndAddress?: string;
  readonly mappedAddress: string;
  readonly mappedEndAddress?: string;
  readonly externalInterfaces: readonly string[];
  readonly sourceFilters: readonly string[];
  readonly arpReply: boolean;
  readonly portForward: boolean;
  readonly protocol: number;
  readonly externalPortFrom: number;
  readonly externalPortTo: number;
  readonly mappedPort: number;
  readonly natSourceVip: boolean;
  readonly comment?: string;
}

export interface FortiFqdnVipPatch {
  readonly name: string;
  readonly externalAddress: string;
  readonly externalEndAddress?: string;
  readonly mappedAddressObject: string;
  readonly externalInterfaces: readonly string[];
  readonly sourceFilters: readonly string[];
  readonly arpReply: boolean;
  readonly comment?: string;
}

export interface FortiCentralSnatPatch {
  readonly id: string;
  readonly position: number;
  readonly enabled: boolean;
  readonly translate: boolean;
  readonly sourceInterfaces: readonly string[];
  readonly destinationInterfaces: readonly string[];
  readonly originalAddresses: readonly string[];
  readonly destinationAddresses: readonly string[];
  readonly protocol: number;
  readonly sourcePortFrom: number;
  readonly sourcePortTo: number;
  readonly translatedPortFrom?: number;
  readonly translatedPortTo?: number;
  readonly pool?: string;
  readonly comment?: string;
}

export interface FortiCentralSnat6Patch {
  readonly id: string;
  readonly position: number;
  readonly enabled: boolean;
  readonly translate: boolean;
  readonly sourceInterfaces: readonly string[];
  readonly destinationInterfaces: readonly string[];
  readonly originalAddresses: readonly string[];
  readonly destinationAddresses: readonly string[];
  readonly protocol: number;
  readonly pools: readonly string[];
  readonly family: 'nat66' | 'nat64' | 'nat46';
  readonly destinationPort: number;
}

export interface FortiPolicyRoutePatch {
  readonly id: string;
  readonly position: number;
  readonly enabled: boolean;
  readonly action: 'permit' | 'deny';
  readonly inputDevices: readonly string[];
  readonly sources: readonly string[];
  readonly destinations: readonly string[];
  readonly outputDevice?: string;
  readonly gateway?: string;
  readonly protocol: number;
  readonly startPort: number;
  readonly endPort: number;
  readonly startSourcePort: number;
  readonly endSourcePort: number;
  readonly tos: number;
  readonly tosMask: number;
  readonly inputDeviceNegate: boolean;
  readonly sourceNegate: boolean;
  readonly destinationNegate: boolean;
  readonly comment?: string;
}

export interface FortiSessionTimers {
  readonly tcpHalfOpenSec: number;
  readonly tcpHalfCloseSec: number;
  readonly tcpTimeWaitSec: number;
  readonly tcpResetSec: number;
  readonly udpIdleSec: number;
  readonly blockedSec: number;
}

export interface FortiGlobalSettings {
  readonly hostname?: string;
  readonly multiVdom: boolean;
  readonly ipConflictDetection?: boolean;
  readonly cfgSaveMode?: ConfigSaveMode;
  readonly authHttpPort?: number;
  readonly authHttpsPort?: number;
  readonly authKeepAlive?: boolean;
  readonly fragmentMemoryMb?: number;
  readonly adminSshPort?: number;
  readonly sshAlgorithms?: SshAlgorithmPreferences;
  readonly adminTelnetPort?: number;
  readonly adminHttpPort?: number;
  readonly adminHttpsPort?: number;
  readonly adminTimeoutMin?: number;
  readonly adminLockoutThreshold?: number;
  readonly adminLockoutDurationSec?: number;
  readonly adminLoginMax?: number;
  readonly adminSshPassword?: boolean;
  readonly adminConcurrent?: boolean;
  readonly preLoginBanner?: boolean;
  readonly postLoginBanner?: boolean;
  readonly lldpTransmission?: boolean;
  readonly lldpReception?: boolean;
  readonly timezone?: string;
  readonly conserveThresholds?: ConserveThresholds;
  readonly avFailopen?: string;
  readonly revisionOnLogout?: boolean;
  readonly adminHttpsRedirect?: boolean;
  readonly adminServerCertificate?: string;
  readonly sessionTimers?: FortiSessionTimers;
}

export interface FortiIpsGlobalSettings {
  readonly failOpen: boolean;
}

export interface FortiSessionTtlPort {
  readonly id: string;
  readonly protocol: number;
  readonly startPort: number;
  readonly endPort: number;
  readonly timeoutSec: number;
}

export interface FortiLdbMonitorPatch {
  readonly name: string;
  readonly type: LdbMonitorType;
  readonly intervalSec: number;
  readonly timeoutSec: number;
  readonly retry: number;
  readonly port: number;
}

export interface FortiRealServerPatch {
  readonly id: string;
  readonly address: string;
  readonly port: number;
  readonly weight: number;
  readonly enabled: boolean;
  readonly maxConnections: number;
}

export interface FortiBalancedVipPatch {
  readonly name: string;
  readonly externalAddress: string;
  readonly externalEndAddress?: string;
  readonly externalInterfaces: readonly string[];
  readonly sourceFilters: readonly string[];
  readonly arpReply: boolean;
  readonly protocol: number;
  readonly externalPort: number;
  readonly method: LdbMethod;
  readonly monitors: readonly string[];
  readonly servers: readonly FortiRealServerPatch[];
  readonly sslOffload?: { readonly mode: 'half' | 'full'; readonly certificate: string };
  readonly clientCertificate?: { readonly emptyAction: 'accept' | 'block' };
  readonly comment?: string;
}

export interface AsymmetricRouting {
  readonly tcp: boolean;
  readonly icmp: boolean;
}

export interface FortiVdomSettings {
  readonly centralNat: boolean;
  readonly tcpSessionWithoutSyn: boolean;
  readonly recordsDeniedSessions: boolean;
  readonly strictSourceCheck: boolean;
  readonly asymmetricRouting: AsymmetricRouting;
  readonly opmode: 'nat' | 'transparent';
  readonly manageIP?: string;
  readonly manageMask?: string;
  readonly gateway?: string;
}

export interface FortiMemoryLogPatch {
  readonly enabled?: boolean;
  readonly capacity?: number;
  readonly maxBytes?: number;
  readonly fullThresholds?: {
    readonly first?: number;
    readonly second?: number;
    readonly final?: number;
  };
}

export interface FortiCommitDevice {
  applyInterface(name: string, patch: FortiInterfacePatch): void;
  removeInterface(name: string): void;
  applyZone(name: string, members: readonly string[], intrazone: string): void;
  removeZone(name: string): void;
  applyStaticRoute(route: FortiStaticRoute): void;
  isSdwanZone(name: string): boolean;
  removeStaticRoute(id: string): void;
  applySchedule(schedule: FortiSchedulePatch): void;
  removeSchedule(name: string): void;
  applyTrafficShaper(shaper: import('../../../model/TrafficShaper').TrafficShaper): void;
  removeTrafficShaper(name: string): void;
  applyIpsCustom(signature: Omit<import('../../../inspection/UtmProfiles').IpsCustomSignature, 'ruleId'>): string | void;
  removeIpsCustom(tag: string): void;
  applyIpsSensor(sensor: import('../../../inspection/UtmProfiles').IpsSensor): void;
  removeIpsSensor(name: string): void;
  applyPerIpShaper(shaper: import('../../../model/TrafficShaper').PerIpShaper): void;
  removePerIpShaper(name: string): void;
  applyVdomSettings(settings: FortiVdomSettings): void;
  setVdomLldp(transmission: LldpVdomSetting, reception: LldpVdomSetting): void;
  setSessionDirtyMode(mode: string): void;
  onPolicyChanged(policyId: string, policyMode: string): void;
  applyIpPool(pool: FortiIpPoolPatch): void;
  removeIpPool(name: string): void;
  applyIpPool6(pool: FortiIpPool6Patch): void;
  removeIpPool6(name: string): void;
  applyVip6(vip: FortiVip6Patch): void;
  removeVip6(name: string): void;
  applyNat64Vip(vip: FortiNat64VipPatch): void;
  applyStaticArp(id: string, entry: { readonly interface: string; readonly ip: string; readonly mac: string }): void;
  removeStaticArp(id: string): void;
  applyProxyArp(id: string, entry: { readonly interface: string; readonly ip: string; readonly endIp: string }): void;
  removeProxyArp(id: string): void;
  applyShapingPolicy(draft: import('../../../model/PolicyStore').RuleDraft, position: number): void;
  removeShapingPolicy(id: string): void;
  applyVip(vip: FortiVipPatch): void;
  applyNat46Vip(vip: FortiNat46VipPatch): void;
  applyFqdnVip(vip: FortiFqdnVipPatch): string | void;
  removeVip(name: string): void;
  applyCentralSnat(entry: FortiCentralSnatPatch): void;
  removeCentralSnat(id: string): void;
  applyCentralSnat6(entry: FortiCentralSnat6Patch): void;
  removeCentralSnat6(id: string): void;
  applyPolicyRoute(route: FortiPolicyRoutePatch): void;
  removePolicyRoute(id: string): void;
  applyMemoryLog(patch: FortiMemoryLogPatch): void;
  applyGlobalSettings(settings: FortiGlobalSettings): void;
  applyIpsGlobal(settings: FortiIpsGlobalSettings): void;
  applyLdbMonitor(monitor: FortiLdbMonitorPatch): void;
  applyFragmentMemoryThreshold(megabytes: number): void;
  refusePasswordReuse(admin: string, secret: string): string | null;
  refuseReuseLimit(limit: number): string | null;
  localStamp(): readonly string[];
  refuseBoundInterface(iface: string, excludingTables: readonly string[]): string | null;
  applyIpv6Address(iface: string, address: string, prefixLength: number): boolean;
  applyIpv6AllowAccess(iface: string, services: readonly string[]): void;
  applyIpv6StaticRoute(route: {
    id: string; destination: string; prefixLength: number;
    gateway: string; iface: string; distance: number; priority: number; enabled: boolean;
  }): void;
  removeIpv6StaticRoute(id: string): void;
  removeLdbMonitor(name: string): void;
  applyLinkMonitor(monitor: LinkMonitorConfig): void;
  removeLinkMonitor(name: string): void;
  applyBalancedVip(vip: FortiBalancedVipPatch): string | void;
  applyAccessProxyVip(vip: AccessProxyVip): string | void;
  removeAccessProxyVip(name: string): void;
  applyAccessProxy(proxy: AccessProxyDefinition): string | void;
  removeAccessProxy(name: string): void;
  applyAccessProxyVirtualHost(host: AccessProxyVirtualHost): string | void;
  removeAccessProxyVirtualHost(name: string): void;
  applyReplacementMessage(message: string, buffer: string): void;
  applyConsoleSettings(settings: ConsoleSettingsPatch): void;
  applyDnsSettings(settings: FirewallDnsSettings): void;
  applyDns64(settings: { readonly prefix: string; readonly alwaysSynthesize: boolean } | undefined): void;
  applyDnsServerInterface(entry: DnsServerInterface): void;
  removeDnsServerInterface(iface: string): void;
  applySessionTtlDefault(seconds: number): void;
  applySessionTtlPort(entry: FortiSessionTtlPort): void;
  removeSessionTtlPort(id: string): void;
  applySessionHelper(entry: SessionHelperEntry): void;
  removeSessionHelper(id: number): void;
  hasSessionHelperTwin(entry: SessionHelperEntry): boolean;
  applyIpMacBindingSetting(setting: IpMacBindingSetting): void;
  applyIpMacBinding(entry: IpMacBindingEntry): void;
  applyMulticastPolicy(policy: MulticastPolicy): void;
  removeMulticastPolicy(id: number): void;
  applyMulticastRouting(enabled: boolean): void;
  applyMulticastAddress(name: string, start: string, end: string): void;
  removeMulticastAddress(name: string): void;
  ipTranslations(): readonly { id: string; start: number; end: number; mapStart: number }[];
  applyIpTranslation(entry: { id: string; start: number; end: number; mapStart: number }): void;
  removeIpTranslation(id: string): void;
  applyInterfacePolicy(policy: InterfacePolicy): void;
  removeInterfacePolicy(id: number): void;
  removeIpMacBinding(id: number): void;
  applyDnsZone(zone: DnsZone): void;
  removeDnsZone(name: string): void;
  resolveFqdnNow(fqdn: string): void;
  setCaptivePortalInterface(iface: string, on: boolean): void;
  setDhcpRelay(iface: string, servers: readonly string[] | null): void;
  setDhcpRelayOption(iface: string, on: boolean): void;
  refreshCaptivePortal(): void;
  applySyslogCollector(settings: SyslogCollectorSettings): string | void;
  applySyslogFilter(settings: SyslogFilterSettings): string | void;
  applyLogSettings(patch: LogSettingsPatch): void;
  silenceLogEvents(subtypes: readonly string[]): void;
  applyPolicyCaptureSize(megabytes: number): void;
  applyLogRolling(policy: LogRollingPolicy): void;
  applyPasswordExpiry(policy: PasswordExpiryPolicy): void;
  applyAccessList(list: AccessList): void;
  removeAccessList(name: string): void;
  applyPrefixList(list: PrefixList): void;
  applyRouteMap(patch: import('../../../routing/DynamicRoutingTypes').RouteMapPatch): void;
  removeRouteMap(name: string): void;
  applyAsPathList(patch: import('../../../routing/DynamicRoutingTypes').AsPathListPatch): void;
  removeAsPathList(name: string): void;
  applyGreTunnel(name: string, tunnel: {
    boundInterface: string; localGateway: string; remoteGateway: string;
    keyInbound: number | null; keyOutbound: number | null;
    checksumTransmission: boolean; checksumReception: boolean;
    sequenceTransmission: boolean; sequenceReception: boolean;
  }): string | void;
  removeGreTunnel(name: string): void;
  applyExplicitProxy(settings: { status: boolean; port: number; defaultAction: 'accept' | 'deny' }): void;
  applyProxyPolicy(id: string, policy: { id: string; name: string; srcIntf: readonly string[]; dstIntf: readonly string[]; srcAddr: readonly string[]; dstAddr: readonly string[]; schedule: string; action: 'accept' | 'deny'; enabled: boolean }): void;
  removeProxyPolicy(id: string): void;
  applySniffer(profile: SnifferProfile): void;
  removeSniffer(id: number): void;
  applyInternetServiceCustom(service: InternetServiceCustom): void;
  removeInternetServiceCustom(name: string): void;
  applyProxyAddress(entry: ProxyAddress): void;
  removeProxyAddress(name: string): void;
  applyVxlan(name: string, device: { interface: string; vni: number; port: number; remoteIps: readonly string[]; learn: boolean }): string | void;
  removeVxlan(name: string): void;
  applyIpsecConcentrator(id: number, concentrator: { name: string; members: readonly string[]; srcCheck: boolean }): string | void;
  removeIpsecConcentrator(id: number): void;
  applyPkiPeer(peer: { name: string; ca: string; subject: string; cn: string; ocspOverrideServer: string }): void;
  applyFortiToken(serial: string, token: { seed: string; active: boolean }): void;
  removeFortiToken(serial: string): void;
  applyEmailServer(settings: import('../../../mgmt/EmailService').EmailServerSettings): void;
  automation(): import('../../../automation/AutomationEngine').AutomationEngine;
  setBanPersistency(persistency: string): void;
  applyOcspServer(entry: OcspServerEntry): void;
  removeOcspServer(name: string): void;
  applyCrlSource(source: CrlSource): void;
  removeCrlSource(name: string): void;
  applyCrlVerification(verification: CrlVerification): void;
  applyCertificateSettings(settings: CertificateSettings): void;
  removePkiPeer(name: string): void;
  applyPkiPeerGroup(name: string, members: readonly string[]): void;
  removePkiPeerGroup(name: string): void;
  applyNetflow(settings: { activeTimeoutSec: number; inactiveTimeoutSec: number; templateTxCounter: number; templateTxTimeoutSec: number; collectors: ReadonlyArray<{ ip: string; port: number }> }): void;
  applyBfdNeighbors(neighbours: ReadonlyArray<{ ip: string; interface: string }>): string | void;
  applyKeyChain(patch: import('../../../routing/DynamicRoutingTypes').KeyChainPatch): void;
  removeKeyChain(name: string): void;
  applyCommunityList(patch: import('../../../routing/DynamicRoutingTypes').CommunityListPatch): void;
  removeCommunityList(name: string): void;
  removePrefixList(name: string): void;
  applyPrefixList6(list: PrefixList): void;
  removePrefixList6(name: string): void;
  maxVirtualDomains(): number;
  applyVdomProperty(vdom: string, limits: VdomResourceLimits): string | void;
  vdomCeiling(resource: VdomResource): number | undefined;
  applyVdom(name: string): void;
  removeVdom(name: string): void;
  applyVdomLink(name: string): void;
  removeVdomLink(name: string): void;
  applySwitchInterface(name: string, patch: SwitchGroupPatch): string | void;
  applyGeoIpOverride(override: GeoIpOverride): void;
  removeGeoIpOverride(name: string): boolean;
  removeSwitchInterface(name: string): void;
  applyAntivirusProfile(profile: FortiAntivirusPatch): void;
  removeAntivirusProfile(name: string): void;
  applyApplicationList(list: FortiApplicationListPatch): void;
  removeApplicationList(name: string): void;
  applyWebFilterProfile(profile: FortiWebFilterPatch): void;
  applyWebFilterOverrides(settings: import('../../../inspection/WebFilterOverrides').WebFilterOverrideSettings): void;
  webFilterFeatureSet(name: string): string | undefined;
  removeWebFilterProfile(name: string): void;
  applySearchEngine(engine: FortiSearchEnginePatch): void;
  removeSearchEngine(name: string): void;
  applyDnsFilterProfile(profile: FortiDnsFilterPatch): void;
  removeDnsFilterProfile(name: string): void;
  applyFileFilterProfile(profile: import('../../../inspection/UtmProfiles').FileFilterProfile): void;
  removeFileFilterProfile(name: string): void;
  applySslSshProfile(profile: FortiSslSshPatch): void;
  removeSslSshProfile(name: string): void;
  applyProtocolOptions(options: FortiProtocolOptionsPatch): void;
  removeProtocolOptions(name: string): void;
  applyLocalUser(user: FortiLocalUserPatch): void;
  removeLocalUser(name: string): void;
  applyUserGroup(group: FortiUserGroupPatch): void;
  removeUserGroup(name: string): void;
  applyRemoteAuthServer(server: FortiRemoteServerPatch): void;
  applyLdapServer(server: FortiLdapServerPatch): void;
  applyPhase1(tunnel: FortiPhase1Patch): void;
  applySslVpnSettings(settings: FortiSslVpnPatch): string | void;
  applySslVpnPortal(portal: FortiSslVpnPortalPatch): void;
  removeSslVpnPortal(name: string): void;
  applySdwan(settings: SdwanConfiguration): string | void;
  applyHa(settings: HaConfiguration): string | void;
  applyRip(settings: RipConfiguration): string | void;
  applyOspf(settings: OspfConfiguration): string | void;
  applyOspf6(settings: import('../../../routing/DynamicRoutingTypes').Ospf6Configuration): void;
  applyBgp(settings: BgpConfiguration): string | void;
  applyVrfLeaks(leaks: ReadonlyArray<{ origin: number; target: number; iface: string; routeMap?: string }>): void;
  applyDhcpScope(scope: DhcpScope): string | void;
  interfaceIsDhcpClient(name: string): boolean;
  removeDhcpScope(id: string): void;
  applyIpv6RouterAdvertisement(iface: string, options: {
    send: boolean; managed: boolean; other: boolean;
    prefixes: readonly import('../../../l3/FirewallIpv6').AdvertisedPrefix[];
  }): void;
  applyDhcp6Scope(scope: Dhcp6Scope): void;
  removeDhcp6Scope(id: string): void;
  acquireDhcpLease(iface: string): void;
  applyOnetimeSchedule(schedule: {
    name: string; start: string; end: string;
  }): string | void;
  applyScheduleGroup(group: {
    name: string; members: readonly string[];
  }): string | void;
  applyNtp(settings: NtpSettings): string | void;
  applySnmpSysinfo(settings: SnmpSysinfoSettings): void;
  applySnmpCommunity(settings: SnmpCommunitySettings): void;
  removeSnmpCommunity(id: string): void;
  applySnmpUser(settings: SnmpUserSettings): void;
  removeSnmpUser(name: string): void;
  applySnmpMibView(view: SnmpMibViewSettings): void;
  removeSnmpMibView(name: string): void;
  hasInterface(name: string): boolean;
  applyLocalCertificate(entry: FortiLocalCertificatePatch): string | void;
  removeLocalCertificate(name: string): void;
  applyCaCertificate(entry: FortiCaCertificatePatch): string | void;
  removeCaCertificate(name: string): void;
  removePhase1(name: string): void;
  applyPhase2(tunnel: FortiPhase2Patch): void;
  removePhase2(name: string): void;
  removeRemoteAuthServer(name: string): void;
  applyAuthSetting(setting: FortiAuthSettingPatch): void;
  applyAccessProfile(profile: FortiAccessProfilePatch): void;
  removeAccessProfile(name: string): void;
  applyAdminAccount(admin: FortiAdminPatch): void;
  removeAdminAccount(name: string): void;
  applyApiUser(user: FortiApiUserPatch): void;
  removeApiUser(name: string): void;
  applyUrlFilterTable(table: FortiFilterTablePatch): void;
  removeUrlFilterTable(id: string): void;
  applyDomainFilterTable(table: FortiFilterTablePatch): void;
  removeDomainFilterTable(id: string): void;
}

export interface FortiAntivirusPatch {
  readonly name: string;
  readonly http: string;
  readonly ftp: string;
  readonly smtp: string;
  readonly quarantineSec?: number;
  readonly comment?: string;
}

export interface FortiUrlFilterPatch {
  readonly id: string;
  readonly pattern: string;
  readonly type: string;
  readonly action: string;
  readonly enabled: boolean;
}

export interface FortiCategoryFilterPatch {
  readonly id: string;
  readonly category: number;
  readonly action: string;
  readonly logged: boolean;
  readonly warnSec: number;
  readonly prompt: string;
  readonly groups: readonly string[];
}

export interface FortiLocalUserPatch {
  readonly name: string;
  readonly type: string;
  readonly password?: string;
  readonly server?: string;
  readonly enabled: boolean;
  readonly emailTo?: string;
  readonly twoFactor?: string;
  readonly fortitoken?: string;
}

export interface FortiGroupMatchPatch {
  readonly id: string;
  readonly serverName: string;
  readonly groupName: string;
}

export interface FortiUserGroupPatch {
  readonly name: string;
  readonly groupType: string;
  readonly members: readonly string[];
  readonly matches: readonly FortiGroupMatchPatch[];
  readonly authTimeoutMin: number;
}

export interface FortiRemoteServerPatch {
  readonly name: string;
  readonly kind: 'radius' | 'tacacs+' | 'ldap';
  readonly address: string;
  readonly secret: string;
  readonly port: number;
  readonly authType?: string;
  readonly secondaryAddress?: string;
  readonly secondarySecret?: string;
  readonly tertiaryAddress?: string;
  readonly tertiarySecret?: string;
}

export interface FortiSslVpnRulePatch {
  readonly id: string;
  readonly groups: readonly string[];
  readonly users: readonly string[];
  readonly portal: string;
}

export interface FortiSslVpnPatch {
  readonly enabled: boolean;
  readonly port: number;
  readonly serverCertificate: string;
  readonly sourceInterfaces: readonly string[];
  readonly idleTimeout?: number;
  readonly authTimeout?: number;
  readonly sourceAddresses?: readonly string[];
  readonly sourceAddressNegated?: boolean;
  readonly defaultPortal?: string;
  readonly tunnelIpPools?: readonly string[];
  readonly dnsServers?: readonly string[];
  readonly dnsSuffix?: string;
  readonly addressAssignment?: 'first-available' | 'round-robin';
  readonly checksSourceIp?: boolean;
  readonly loginAttemptLimit?: number;
  readonly loginBlockTime?: number;
  readonly httpOnlyCookie?: boolean;
  readonly createsClientRoutes?: boolean;
  readonly precedesAdministration?: boolean;
  readonly rules: readonly FortiSslVpnRulePatch[];
}

export interface FortiSslVpnPortalPatch {
  readonly name: string;
  readonly tunnelMode: boolean;
  readonly limitUserLogins: boolean;
  readonly ipMode: string;
  readonly ipPools: readonly string[];
  readonly splitTunneling: boolean;
  readonly splitNegate: boolean;
  readonly splitAddresses: readonly string[];
  readonly dnsServers: readonly string[];
  readonly dnsSuffix: string;
  readonly keepAlive: boolean;
  readonly autoConnect: boolean;
  readonly savePassword: boolean;
}

export interface FortiLocalCertificatePatch {
  readonly name: string;
  readonly certificatePem: string;
  readonly privateKeyPem: string;
  readonly comments?: string;
}

export interface FortiCaCertificatePatch {
  readonly name: string;
  readonly certificatePem: string;
  readonly trusted: boolean;
}

export interface FortiPhase1Patch {
  readonly peerType?: PeerType;
  readonly peerId?: string;
  readonly peerName?: string;
  readonly peerGroupName?: string;
  readonly localId?: string;
  readonly name: string;
  readonly boundInterface: string;
  readonly ikeVersion: 1 | 2;
  readonly exchangeMode?: 'main' | 'aggressive';
  readonly type: string;
  readonly remoteGateway: string;
  readonly proposals: readonly string[];
  readonly dhGroups: readonly number[];
  readonly presharedKey: string;
  readonly keyLifeSeconds: number;
  readonly authMethod: 'psk' | 'signature';
  readonly certificate: string;
  readonly dpd: string;
  readonly dpdRetryIntervalSeconds: number;
  readonly dpdRetryCount: number;
  readonly natTraversal: string;
  readonly policyBased: boolean;
  readonly modeCfg?: boolean;
  readonly authUserGroup?: string;
  readonly dialupGroup?: string;
  readonly poolStart?: string;
  readonly poolEnd?: string;
  readonly poolNetmask?: string;
  readonly splitInclude?: string;
  readonly xauthType?: string;
  readonly eap?: boolean;
  readonly eapIdentity?: 'use-id-payload' | 'send-request';
  readonly authUser?: string;
  readonly authPassword?: string;
  readonly dnsServers?: readonly string[];
  readonly ppk?: { readonly mode: 'disable' | 'allow' | 'require'; readonly identity: string; readonly secret: string };
  readonly comments?: string;
}

export interface FortiPhase2Patch {
  readonly name: string;
  readonly phase1Name: string;
  readonly proposals: readonly string[];
  readonly sourceSubnet: string;
  readonly sourceMask: string;
  readonly destinationSubnet: string;
  readonly destinationMask: string;
  readonly pfs: boolean;
  readonly dhGroups: readonly number[];
  readonly keyLifeSeconds: number;
  readonly autoNegotiate: boolean;
}

export interface FortiLdapServerPatch {
  readonly name: string;
  readonly address: string;
  readonly port: number;
  readonly baseDn: string;
  readonly cnid: string;
  readonly bindType: string;
  readonly username?: string;
  readonly password?: string;
  readonly secondaryAddress?: string;
  readonly tertiaryAddress?: string;
  readonly security: string;
  readonly caCertificate?: string;
  readonly identityCheck: boolean;
  readonly memberAttribute: string;
  readonly groupMemberCheck: string;
  readonly groupSearchBase: string;
  readonly groupObjectFilter: string;
  readonly recursive: boolean;
}

export interface FortiAuthSettingPatch {
  readonly timeoutMinutes: number;
  readonly timeoutType: string;
  readonly secureHttp?: boolean;
}

export interface FortiAccessProfilePatch {
  readonly name: string;
  readonly rights: Readonly<Record<string, string>>;
  readonly permissions?: Readonly<Record<string, string>>;
  readonly comments?: string;
  readonly idleTimeoutMin?: number;
}

export interface FortiTrustHostPatch {
  readonly index: number;
  readonly address: string;
  readonly mask: string;
}

export interface FortiAdminPatch {
  readonly name: string;
  readonly password?: string;
  readonly profile: string;
  readonly vdoms: readonly string[];
  readonly trustHosts: readonly FortiTrustHostPatch[];
  readonly sshPublicKeys?: readonly string[];
  readonly comments?: string;
}

export interface FortiApiUserPatch {
  readonly name: string;
  readonly apiKey?: string;
  readonly profile: string;
  readonly trustHosts: readonly FortiTrustHostPatch[];
  readonly schedule?: string;
}

export interface FortiFilterTablePatch {
  readonly id: string;
  readonly name: string;
  readonly entries: readonly FortiUrlFilterPatch[];
  readonly comment?: string;
}

export interface FortiApplicationListPatch {
  readonly name: string;
  readonly entries: ReadonlyArray<{
    id: string; application: string; action: string; log: boolean; quarantineSec?: number;
  }>;
  readonly otherApplicationAction?: string;
  readonly comment?: string;
}

export interface FortiWebFilterPatch {
  readonly name: string;
  readonly urlFilterTable?: string;
  readonly categoryFilters: readonly FortiCategoryFilterPatch[];
  readonly logAllUrl: boolean;
  readonly featureSet: string;
  readonly safeSearch: readonly string[];
  readonly youtubeRestrict: string;
  readonly vimeoRestrict: string;
  readonly comment?: string;
}

export interface FortiSearchEnginePatch {
  readonly name: string;
  readonly hostname: string;
  readonly url: string;
  readonly query: string;
  readonly safesearch: string;
  readonly safesearchStr: string;
}

export interface FortiDnsFilterPatch {
  readonly name: string;
  readonly domainFilterTable?: string;
  readonly blockAction: 'block' | 'redirect' | 'block-sevrfail';
  readonly redirectPortal?: string;
  readonly redirectPortal6?: string;
  readonly categoryFilters: readonly FortiCategoryFilterPatch[];
  readonly comment?: string;
}

export interface FortiSslSshPatch {
  readonly name: string;
  readonly httpsMode: string;
  readonly httpsPorts: readonly number[];
  readonly caName: string;
  readonly untrustedCaName?: string;
  readonly serverCertMode?: string;
  readonly untrustedCert?: string;
  readonly sniServerCertCheck?: string;
  readonly minSslVersion?: string;
  readonly clientCertificate?: string;
  readonly exemptions?: readonly FortiSslExemptPatch[];
  readonly comment?: string;
}

export interface FortiSslExemptPatch {
  readonly type: string;
  readonly category?: number;
  readonly regex?: string;
  readonly addressName?: string;
}

export interface FortiProtocolOptionsPatch {
  readonly name: string;
  readonly httpPorts: readonly number[];
  readonly httpsPorts: readonly number[];
  readonly ftpPorts: readonly number[];
  readonly dnsPorts: readonly number[];
  readonly oversizeLimitMb: number;
  readonly blockOversize: boolean;
  readonly comment?: string;
}

export interface FortiCommitContext {
  readonly policy: PolicyStore;
  readonly localIn: PolicyStore;
  readonly localIn6: PolicyStore;
  readonly dos: DosPolicyStore;
  readonly dos6: DosPolicyStore;
  readonly objects: ObjectStore;
  readonly device: FortiCommitDevice;
  readonly vdom: string;
  readonly position: number;
  readonly restoring: boolean;
}

export interface FortiLeaveChange {
  readonly created: boolean;
  readonly attributes: readonly string[];
}

export interface FortiDerivedEntry {
  readonly path: readonly string[];
  readonly key: string;
  readonly values: Readonly<Record<string, readonly string[]>>;
  readonly inCurrentVdom?: boolean;
  readonly followsOwner?: boolean;
}

export interface FortiTableSpec {
  readonly path: readonly string[];
  readonly kind: 'table' | 'object';
  readonly keyType?: 'name' | 'integer' | 'address';
  readonly keyRejects?: (key: string) => FortiRejection | null;
  readonly keyRefusedAfterAdd?: (key: string) => FortiRejection | null;
  readonly maxEntriesAsReturnCode?: boolean;
  readonly keyName?: string;
  readonly quotedKey?: boolean;
  readonly ordered?: boolean;
  readonly verbs?: { readonly clone?: boolean; readonly rename?: boolean; readonly move?: boolean; readonly delete?: boolean };
  readonly scope: FortiScope;
  readonly accessGroup: FortiAccessGroup;
  readonly help: string;
  readonly renderOrder: number;
  readonly attributes: readonly FortiAttributeSpec[];
  readonly children?: readonly FortiTableSpec[];
  readonly availableWhen?: (parent: FortiObjectView) => boolean;
  readonly predefined?: readonly string[];
  readonly fixedKeys?: readonly string[];
  readonly keyOnConfigLine?: boolean;
  readonly scopeOnly?: boolean;
  readonly unavailable?: string;
  readonly requiresMultiVdom?: boolean;
  readonly noAutoUuid?: boolean;
  readonly getAfter?: string;
  readonly getAfterOtherwise?: string;
  readonly getListColumns?: readonly string[];
  readonly getListExtras?: (object: FortiObjectView, position: number) => readonly string[];
  readonly getRowLine?: (entry: FortiObjectView) => string;
  readonly fullShowsEmpty?: boolean;
  readonly factorySettings?: Readonly<Record<string, readonly string[]>>;
  readonly showWhenEmpty?: boolean;
  readonly getTrailer?: (object: FortiObjectView) => string | null;
  readonly shownAtCreation?: readonly string[];
  readonly showOrder?: readonly string[];
  readonly commitDefaults?: Readonly<Record<string, readonly string[]>>;
  readonly commitDefaultsFrom?: (object: FortiObjectView, context: FortiCommitContext) => Readonly<Record<string, readonly string[]>>;
  readonly derivedEntries?: (object: FortiObjectView) => readonly FortiDerivedEntry[];
  readonly noticeOnLeave?: (object: FortiObjectView, change: FortiLeaveChange) => string | undefined;
  readonly confirmsOnLeave?: (object: FortiObjectView) => FortiLeaveQuestion | null;
  readonly creationDefaults?: Readonly<Record<string, readonly string[]>>;
  readonly createdEntries?: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>>;
  readonly maxEntries?: (context: FortiCommitContext) => number;
  readonly maxUserEntries?: (context: FortiCommitContext) => number | undefined;
  readonly onCommit?: (
    object: FortiObjectView, context: FortiCommitContext) => string | void;
  readonly onDelete?: (key: string, context: FortiCommitContext) => void;
}

export function pathKey(path: readonly string[]): string {
  return path.join(' ');
}

export function attributeMap(
  spec: FortiTableSpec,
): ReadonlyMap<string, FortiAttributeSpec> {
  const map = new Map<string, FortiAttributeSpec>();
  for (const attribute of spec.attributes) map.set(attribute.name, attribute);
  return map;
}

export function childMap(spec: FortiTableSpec): ReadonlyMap<string, FortiTableSpec> {
  const map = new Map<string, FortiTableSpec>();
  for (const child of spec.children ?? []) {
    map.set(child.path[child.path.length - 1], child);
  }
  return map;
}

export function keyAttributeName(spec: FortiTableSpec): string | undefined {
  if (spec.kind !== 'table') return undefined;

  const first = spec.attributes[0];
  if (!first) return undefined;
  return first.readOnly === true || first.unimplemented !== undefined
    ? first.name
    : undefined;
}

export function attributeArity(spec: FortiAttributeSpec): number {
  return spec.parts.length;
}

export function attributeMinimumArity(spec: FortiAttributeSpec): number {
  return spec.parts.length - (spec.optionalParts ?? 0);
}

export function isQuoted(spec: FortiAttributeSpec): boolean {
  if (spec.quoted !== undefined) return spec.quoted;
  return spec.referenceTo !== undefined
    || spec.parts.every(part => part.type === 'WORD' || part.type === 'LINE');
}

const ENABLE_VALUES: readonly EnumValue[] = Object.freeze([
  { keyword: 'enable', description: 'Enable setting.' },
  { keyword: 'disable', description: 'Disable setting.' },
]);

export function enable(
  name: string, help: string, byDefault = false,
): FortiAttributeSpec {
  return {
    name,
    help,
    quoted: false,
    parts: [{ name, type: 'ENUM', description: help, values: ENABLE_VALUES }],
    defaultValue: [byDefault ? 'enable' : 'disable'],
  };
}

export function text(
  name: string, help: string, defaultValue = '',
): FortiAttributeSpec {
  return {
    name,
    help,
    quoted: true,
    parts: [{ name, type: 'LINE', description: help, acceptsEmpty: true }],
    defaultValue: [defaultValue],
    allowsReservedCharacters: true,
  };
}

export function word(
  name: string, help: string, defaultValue = '',
): FortiAttributeSpec {
  return {
    name,
    help,
    quoted: true,
    parts: [{ name, type: 'WORD', description: help }],
    defaultValue: [defaultValue],
  };
}

export function choice(
  name: string, help: string, values: readonly EnumValue[], byDefault: string,
): FortiAttributeSpec {
  return {
    name,
    help,
    quoted: false,
    parts: [{ name, type: 'ENUM', description: help, values }],
    defaultValue: [byDefault],
  };
}

export function count(
  name: string, help: string, min: number, max: number, byDefault: number,
): FortiAttributeSpec {
  return {
    name,
    help,
    quoted: false,
    parts: [{ name, type: 'INT', description: help, range: [min, max] }],
    defaultValue: [String(byDefault)],
  };
}

export function refList(
  name: string, help: string, targets: readonly string[],
): FortiAttributeSpec {
  return {
    name,
    help,
    quoted: true,
    multiValue: true,
    referenceTo: targets,
    parts: [{ name, type: 'WORD', description: help }],
  };
}

export function reference(
  name: string, help: string, targets: readonly string[], defaultValue?: string,
): FortiAttributeSpec {
  return {
    name,
    help,
    quoted: true,
    referenceTo: targets,
    parts: [{ name, type: 'WORD', description: help }],
    defaultValue: defaultValue === undefined ? undefined : [defaultValue],
  };
}

export function address(name: string, help: string, byDefault?: string): FortiAttributeSpec {
  return {
    name,
    help,
    quoted: false,
    parts: [{ name, type: 'IP_ADDR', description: help }],
    defaultValue: byDefault === undefined ? undefined : [byDefault],
  };
}

export function addressMask(
  name: string, help: string, byDefault?: readonly string[],
): FortiAttributeSpec {
  return {
    name,
    help,
    quoted: false,
    parts: [
      { name, type: 'IP_ADDR', description: help },
      { name: `${name}-mask`, type: 'SUBNET_MASK', description: 'Subnet mask.' },
    ],
    defaultValue: byDefault === undefined ? undefined : [...byDefault],
  };
}

export function isoMoment(name: string, help: string): FortiAttributeSpec {
  return {
    name,
    help,
    quoted: false,
    parts: [
      { name: `${name}-date`, type: 'WORD', description: 'Date, format yyyy-mm-dd.' },
      { name, type: 'TIME', description: 'Time of day, format hh:mm:ss.' },
    ],
    defaultValue: undefined,
  };
}

export function moment(name: string, help: string): FortiAttributeSpec {
  return {
    name,
    help,
    quoted: false,
    parts: [
      { name, type: 'TIME', description: 'Time of day, format hh:mm.' },
      { name: `${name}-date`, type: 'WORD', description: 'Date, format yyyy/mm/dd.' },
    ],
    defaultValue: undefined,
  };
}

export function clock(name: string, help: string, byDefault?: string): FortiAttributeSpec {
  return {
    name,
    help,
    quoted: false,
    parts: [{ name, type: 'TIME', description: help }],
    defaultValue: byDefault === undefined ? undefined : [byDefault],
  };
}

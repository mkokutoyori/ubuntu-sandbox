/**
 * WindowsServer — Windows Server 2022 Standard.
 *
 * PRD Phase 1 (docs/PRD-Windows-Server.md §5 P1): a thin subclass of
 * `WindowsPC`, mirroring the established `LinuxServer extends LinuxMachine`
 * pattern. All cmd/PowerShell/services/filesystem/registry/event-log
 * behavior is inherited unchanged — `WindowsPC` already derives the correct
 * "Windows Server 2022 Standard" identity (systeminfo, wmic, registry,
 * Get-ComputerInfo, $PSVersionTable.OS) from the `'windows-server'` device
 * type passed to `EndHost`/`PSRegistryProvider`.
 *
 * This class exists (rather than just instantiating `WindowsPC('windows-
 * server', …)` directly) so later PRD phases have a dedicated home for
 * server-only state that a client must never see: the role/feature model
 * (P2), the SMB server (P3), AD DS (P5), DNS/DHCP/NPS/IIS role hosting
 * (P7-P11) all attach here, not to `WindowsPC`.
 */

import { registerDeviceFamily } from './deviceFamilies';
import { addDomainControllerFirewallRules } from './windows/builtInFirewallRules';
import { ON_DEMAND_ON_SERVER, SERVER_SERVICES } from './windows/server/shippedServices';
import { simulationNowMs } from '@/network/core/SystemClock';
import type { IEventBus } from '@/events/EventBus';

import { WindowsPC } from './WindowsPC';
import { RoleManager } from './windows/server/RoleManager';
import { DirectoryStore, DOMAIN_FSMO_ROLES, FOREST_FSMO_ROLES } from './windows/server/ad/DirectoryStore';
import { DEFAULT_DOMAIN_CONTROLLERS_POLICY } from './windows/server/ad/adGpo';
import { AD_NULL_GUID } from './windows/server/ad/AdTypes';
import type { SharePermission } from './windows/server/smb/SmbTypes';
import { WindowsDnsServerRole, type DnsZoneFileSink } from './windows/server/dns/WindowsDnsServerRole';
import type { DnsLogFileSink } from './windows/server/dns/DnsDebugLog';
import type { DnsServerIdentity } from './windows/server/dns/DnsServerSettings';
import { RegistryDnsParameterStore } from './windows/server/dns/DnsServerParameters';
import { DNS_ANALYTICAL_LOG, DNS_SERVER_EVENT_SOURCE } from './windows/server/dns/DnsAnalyticLog';
import { WindowsDhcpServerRole } from './windows/server/dhcp/WindowsDhcpServerRole';
import { WindowsNpsRole } from './windows/server/nps/WindowsNpsRole';
import { schannelServerPolicy } from './windows/SchannelProtocols';
import { WindowsIisRole } from './windows/server/iis/WindowsIisRole';
import { WindowsSnmpService, windowsSnmpHost } from './windows/server/snmp/WindowsSnmpService';
import { WindowsAdcsRole } from './windows/server/adcs/CaRole';
import { DfsNamespaceRegistry } from './windows/server/dfs/DfsNamespace';
import { WindowsDfsrRole } from './windows/server/dfs/DfsReplicationGroup';
import { ClusterService, type ClusterPeerConfig } from './windows/server/cluster/ClusterService';
import { WindowsWsusRole } from './windows/server/wsus/WsusRole';
import { WindowsPrintServerRole } from './windows/server/print/PrintServerRole';
import { randomSecret } from '@/network/kerberos/crypto';
import { ldapFailureText } from './windows/server/ad/ldap/ldapDiagnostic';
import { dialLdap } from './windows/server/ad/ldap/LdapClient';
import { RID_POOL_EVENT_SOURCE, RID_POOL_EVENTS, type RidPoolEventId } from './windows/server/ad/ridPoolEvents';
import { pullReplication, notifySyncNow, requestRidPool } from './windows/server/ad/replication/ReplicationSession';
import { ChangeNotificationReplicator, type ReplicationPeer } from './windows/server/ad/replication/ChangeNotificationReplicator';
import { directoryNamingContexts, scheduledPartners } from './windows/server/ad/replication/ReplicationNeighbors';
import { DirectoryMaintenance } from './windows/server/ad/DirectoryMaintenance';
import { ROLE_HOLDER_UNREACHABLE } from './windows/server/ad/ldap/ldapDiagnostic';
import { assignOperationMasterRole, fsmoRoleNamed, holdsPdcEmulator, operationMasterRoleHolder } from './windows/server/ad/ldap/directoryOperations';
import { createForest, joinForestAsChildDomain, getForestForDomain, getSchemaValidatorForDomain, type Forest } from './windows/server/ad/forest/Forest';
import { getExchangeOrganization, getOrCreateExchangeOrganization, type ExchangeServerRecord } from './windows/server/exchange/ExchangeOrganization';
import { MailboxStore, type MailboxOpResult, type DeliverResult, type StoredMailItem } from './windows/server/exchange/MailboxStore';
import { DistributionGroupStore, deliverExpanded, type DistributionGroupOpResult, type DistributionGroupType } from './windows/server/exchange/DistributionGroupStore';
import { buildGlobalAddressList, resolveGalRecipient, type GalEntry } from './windows/server/exchange/GlobalAddressList';
import { parseBinding, ipAllowedByRanges, selectSendConnector, type ReceiveConnectorDef, type SendConnectorDef } from './windows/server/exchange/TransportConnector';
import { MessageTrackingLog, type TrackingFileSink, type TrackingEntry, type TrackingFilter, type TrackingSource } from './windows/server/exchange/MessageTrackingLog';
import { TransportRuleStore, evaluateTransportRules, type TransportRule, type EvaluatedMessage, type TransportRuleOutcome } from './windows/server/exchange/TransportRuleEngine';
import { createDnsLookupAdapter } from '@/network/smtp/DnsLookupAdapter';
import { parseAutodiscoverRequestXml, renderAutodiscoverSuccessXml, renderAutodiscoverErrorXml, type AutodiscoverResponse } from './windows/server/exchange/Autodiscover';
import { DatabaseAvailabilityGroup, type MailboxDatabaseCopy } from './windows/server/exchange/DatabaseAvailabilityGroup';
import { SmtpServer, type SmtpAcceptedMessage } from '@/network/smtp/SmtpServer';
import { DeliveryQueue } from '@/network/smtp/queue';
import { domainOf } from '@/network/smtp/relay';
import { buildDsnForFailedDelivery } from '@/network/smtp/dsn';
import { Http1ServerSession } from '@/network/http/http1/Http1ServerSession';
import { createResponse, type HttpMessage } from '@/network/http/semantics/types';
import { IPAddress } from '@/network/core/types';
import { registerStandInForest } from './windows/server/ad/forest/StandInForest';
import { mirroredDirection, type TrustDirection, type TrustInfo, type TrustRecord } from './windows/server/ad/forest/TrustRelationship';
import { type AddsForestOptions, DEFAULT_AD_FUNCTIONAL_LEVEL, netbiosNameProblem, parseAdFunctionalLevel } from './windows/server/ad/adFunctionalLevels';
import { firstAdministratorPassword } from './windows/server/ad/adPromotionPolicy';
import { ntdsOptionBits } from './windows/WinRepadmin';
import { promotionKind, snapshotAsDelta, type ChildDomainPromotion, type DirectoryPromotion, type ForestPromotion, type ReplicaPromotion } from './windows/server/ad/DirectoryDelta';
import type { DirectorySnapshot } from './windows/server/ad/DirectoryStore';
import { W32TIME_NTP_SERVER_KEY } from './windows/W32TimeRegistry';

export interface AdDsOpResult { ok: boolean; message: string }

export interface ServiceHealthCheck {
  readonly serviceName: string;
  readonly status: 'Running' | 'Stopped';
  readonly expected: boolean;
}

export interface MailflowTestResult {
  readonly success: boolean;
  readonly fromMailbox: string;
  readonly toMailbox: string;
  readonly latencyMs: number;
  readonly failureReason?: string;
}

/** Real Exchange Windows service names per role (docs/PRD-Exchange.md §2.1 P12) — `Test-ServiceHealth` distinguishes a stopped-but-expected service from one this server's installed roles never expected in the first place. */
const EXCHANGE_ROLE_SERVICES: Readonly<Record<string, readonly string[]>> = {
  Mailbox: ['MSExchangeTransport', 'MSExchangeIS', 'MSExchangeADTopology'],
  ClientAccess: ['MSExchangeFrontEndTransport'],
};

const EXCHANGE_BIN_DIRECTORY = 'C:\\Program Files\\Microsoft\\Exchange Server\\V15\\Bin';

const EXCHANGE_SERVICE_IMAGES: Readonly<Record<string, string>> = {
  MSExchangeTransport: 'EdgeTransport.exe',
  MSExchangeIS: 'Microsoft.Exchange.Store.Service.exe',
  MSExchangeADTopology: 'Microsoft.Exchange.Directory.TopologyService.exe',
  MSExchangeFrontEndTransport: 'MSExchangeFrontendTransport.exe',
};

/** Real DC promotion auto-creates this site (PRD-Windows-Server-Advanced.md §5 P6) — matches the name `WinDomainDiag.cmdNltest` has always reported. */
const DEFAULT_SITE_NAME = 'Default-First-Site-Name';

/** MS-OXDSCLI Autodiscover well-known virtual directory port (docs/PRD-Exchange.md §2.1 P8) — HTTP form, see §0.2 scoping note. */
const AUTODISCOVER_PORT = 80;

interface TrackedMessage {
  newMessageId(): string;
  received(to: readonly string[]): void;
  delivered(to: string): void;
  sent(to: string): void;
  deferred(to: string, detail: string, source: TrackingSource): void;
  expanded(group: string, members: readonly string[]): void;
  failed(to: string, source: TrackingSource, dsnMessageId: string): void;
  dsn(to: string, dsnMessageId: string, bytes: number): void;
  dsnDelivered(to: string, dsnMessageId: string, bytes: number): void;
}

const DESKTOP_ONLY_TASKS = ['googleupdatetaskuser', 'onedrive standalone update task', 'simtesttask'];

const HOUR_MS = 3_600_000;
const REPLICATION_SCHEDULE_STEP_MS = HOUR_MS / 4;
const INTRA_SITE_SCHEDULE_MS = HOUR_MS;
const NTDS_PARAMETERS_KEY = 'HKLM\\SYSTEM\\CurrentControlSet\\Services\\NTDS\\Parameters';
const PROTECTION_FREQUENCY_SECONDS = { min: 60, max: 7200, default: 3600 } as const;

export class WindowsServer extends WindowsPC {
  private readonly roleManager: RoleManager = new RoleManager(this.getServiceManager());
  private directoryStore: DirectoryStore | null = null;
  private changeNotifier: ChangeNotificationReplicator | null = null;
  private changeNotificationOff: (() => void) | null = null;
  private directoryPromotion: DirectoryPromotion | null = null;
  private promotionClockMs: number | null = null;
  private dnsServerRoleInstance: WindowsDnsServerRole | null = null;
  private dhcpServerRoleInstance: WindowsDhcpServerRole | null = null;
  private npsRoleInstance: WindowsNpsRole | null = null;
  private iisRoleInstance: WindowsIisRole | null = null;
  private snmpServiceInstance: WindowsSnmpService | null = null;
  private adcsRoleInstance: WindowsAdcsRole | null = null;
  private dfsNamespaceRoleInstance: DfsNamespaceRegistry | null = null;
  private dfsrRoleInstance: WindowsDfsrRole | null = null;
  private clusterServiceInstance: ClusterService | null = null;
  private wsusRoleInstance: WindowsWsusRole | null = null;
  private printServerRoleInstance: WindowsPrintServerRole | null = null;
  private exchangeOrgName: string | null = null;
  private messageTracking: MessageTrackingLog | null = null;
  private readonly trackedByRaw = new Map<string, TrackedMessage>();
  private readonly receiveConnectors = new Map<string, { def: ReceiveConnectorDef; servers: SmtpServer[] }>();
  private readonly sendConnectors = new Map<string, SendConnectorDef>();
  private deliveryQueue: DeliveryQueue | null = null;
  private autodiscoverServer: Http1ServerSession | null = null;

  constructor(name: string = 'WinServer', x: number = 0, y: number = 0) {
    super('windows-server', name, x, y);
    this.setCurrentUser('Administrator');
    this.shipRemoteManagement();
    for (const task of DESKTOP_ONLY_TASKS) this.scheduledTasks.delete(task);
    this.getServiceManager().shipServices(SERVER_SERVICES, ON_DEMAND_ON_SERVER);
    this.accountsPolicy.restore({ computerRole: 'SERVER', passwordComplexity: true });
    this.declareRoleListeners();
    this.roleManager.onFeatureLifecycle(() => this.materializeInstalledRoles());
  }

  override setEventBus(bus: IEventBus | null): void {
    super.setEventBus(bus);
    this.declareRoleListeners();
  }

  private declareRoleListeners(): void {
    const services = this.getServiceManager();
    this.declareEndpoint({
      owner: { service: 'DNS' },
      active: () => this.roleManager.isInstalled('DNS') && services.isStarted('DNS'),
      endpoint: { open: (identity) => this.getDnsServerRole()?.start(identity), close: () => this.dnsServerRoleInstance?.stop() },
    });
    this.declareEndpoint({
      owner: { service: 'DHCPServer' },
      active: () => this.roleManager.isInstalled('DHCP') && services.isStarted('DHCPServer'),
      endpoint: { open: (identity) => this.getDhcpServerRole()?.start(identity), close: () => this.dhcpServerRoleInstance?.stop() },
    });
    this.declareEndpoint({
      owner: { service: 'IAS' },
      active: () => this.roleManager.isInstalled('NPAS') && services.isStarted('IAS'),
      endpoint: { open: (identity) => this.getNpsRole()?.start(identity), close: () => this.npsRoleInstance?.stop() },
    });
    this.declareEndpoint({
      owner: { image: 'System' },
      active: () => this.roleManager.isInstalled('Web-Server') && services.isStarted('W3SVC'),
      endpoint: { open: (identity) => this.getIisRole()?.start(identity), close: () => this.iisRoleInstance?.stop() },
    });
    this.declareEndpoint({
      owner: { service: 'SNMP' },
      active: () => this.roleManager.isInstalled('SNMP-Service') && services.isStarted('SNMP'),
      endpoint: { open: (identity) => this.getSnmpService()?.start(identity), close: () => this.snmpServiceInstance?.stop() },
    });
    this.declareEndpoint({
      owner: { image: 'System' },
      active: () => this.clusterServiceInstance !== null && services.isStarted('ClusSvc'),
      endpoint: { open: (identity) => this.clusterServiceInstance?.start(identity), close: () => this.clusterServiceInstance?.stop() },
    });
    this.declareEndpoint({
      owner: { image: 'System' },
      active: () => this.exchangeOrgName !== null,
      endpoint: { open: (identity) => this.autodiscoverServer?.start(identity), close: () => this.autodiscoverServer?.stop() },
    });
    this.declareEndpoint({
      owner: () => ({ service: services.isStarted('MSExchangeTransport') ? 'MSExchangeTransport' : 'MSExchangeFrontEndTransport' }),
      active: () => this.exchangeOrgName !== null
        && (services.isStarted('MSExchangeTransport') || services.isStarted('MSExchangeFrontEndTransport')),
      endpoint: {
        open: (identity) => { for (const connector of this.receiveConnectors.values()) for (const server of connector.servers) server.start(identity); },
        close: () => { for (const connector of this.receiveConnectors.values()) for (const server of connector.servers) server.stop(); },
      },
    });
    this.reconcileListeners();
  }

  /**
   * Bring every installed role's real listener up — and drop the one whose
   * feature was just uninstalled — at the instant the feature changes,
   * rather than on the first cmdlet that happens to reach for it. Each
   * getter is already idempotent and already returns null (stopping its
   * instance) when its feature is absent, so calling them all is the whole
   * implementation.
   */
  private materializeInstalledRoles(): void {
    this.getDnsServerRole();
    this.getDhcpServerRole();
    this.getNpsRole();
    this.getIisRole();
    this.reconcileListeners();
  }

  override getWindowsEdition(): 'client' | 'server' { return 'server'; }

  /** PRD Phase 2 (§5 P2): Server Manager's role/feature model. */
  getRoleManager(): RoleManager { return this.roleManager; }

  protected override hasImageBackup(): boolean { return this.roleManager.isInstalled('Windows-Server-Backup'); }

  /** PRD Phase 5 (§5 P5): the real AD DS directory, once `Install-ADDSForest` has promoted this server. */
  getDirectoryStore(): DirectoryStore | null { return this.directoryStore ?? null; }

  getDirectoryPromotion(): DirectoryPromotion | null { return this.directoryPromotion; }

  private directoryDate(): Date {
    return this.promotionClockMs !== null ? new Date(this.promotionClockMs) : this.simulatedDate();
  }

  protected override logonDomainNames(): { netbios: string; dns: string } | null {
    const store = this.directoryStore;
    if (store) return { netbios: store.netbiosName, dns: store.dnsName };
    return super.logonDomainNames();
  }

  /**
   * PRD Phase 7 (§5 P7): the DNS Server role, hosting the real DNS engine
   * over UDP/TCP 53 — null while the `DNS` role isn't installed. Lazily
   * created (and its listeners bound) on first access after
   * `Install-WindowsFeature DNS` succeeds, since `RoleManager` has no
   * generic per-feature install hook to bind the listener at the exact
   * instant the feature installs; any realistic sequence configures the
   * role (via a `DnsServer` cmdlet) immediately after installing it, so
   * this is not observable in practice.
   */
  private dnsServerIdentity(): DnsServerIdentity {
    const version = this.registry.getItemPropertyValues('HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion') ?? {};
    const [major, minor] = String(version.CurrentVersion ?? '10.0').split('.').map(Number);
    const domain = this.logonDomainNames();
    return {
      computerName: domain ? `${this.getHostname()}.${domain.dns}` : this.getHostname(),
      majorVersion: major, minorVersion: minor, buildNumber: Number(version.CurrentBuildNumber ?? 0),
      isReadOnlyDc: false,
      directoryAvailable: this.getDirectoryStore() !== null,
      addresses: this.getPorts().map(port => port.getIPAddress()?.toString()).filter((address): address is string => !!address),
    };
  }

  private dnsZoneFileSink(): DnsZoneFileSink {
    const directory = 'C:\\Windows\\System32\\dns';
    return {
      read: (fileName) => {
        const file = this.getFileSystem().readFile(`${directory}\\${fileName}`);
        return file.ok ? file.content ?? '' : null;
      },
      write: (fileName, text) => {
        const path = `${directory}\\${fileName}`;
        this.getFileSystem().mkdirp(path.slice(0, path.lastIndexOf('\\')));
        this.getFileSystem().createFile(path, text);
      },
      remove: (fileName) => { this.getFileSystem().deleteFile(`${directory}\\${fileName}`); },
    };
  }

  private dnsLogFileSink(): DnsLogFileSink {
    return {
      size: (path) => {
        const file = this.getFileSystem().readFile(path);
        return file.ok ? (file.content ?? '').length : null;
      },
      append: (path, text) => { this.getFileSystem().appendFile(path, text); },
      replace: (path, text) => {
        this.getFileSystem().deleteFile(path);
        this.getFileSystem().createFile(path, text);
      },
    };
  }

  getDnsServerRole(): WindowsDnsServerRole | null {
    if (!this.roleManager.isInstalled('DNS')) {
      if (this.dnsServerRoleInstance) { this.dnsServerRoleInstance.stop(); this.dnsServerRoleInstance = null; }
      return null;
    }
    if (!this.dnsServerRoleInstance) {
      this.dnsServerRoleInstance = new WindowsDnsServerRole(this, {
        parameters: new RegistryDnsParameterStore(this.registry),
        now: () => this.simulatedDate().getTime(),
        timeZone: () => this.identity.timezone,
        zoneFiles: this.dnsZoneFileSink(),
        logFiles: this.dnsLogFileSink(),
        directoryAvailable: () => this.getDirectoryStore() !== null,
        identity: () => this.dnsServerIdentity(),
        analytic: event => {
          this.eventLog.writeEventLog(DNS_ANALYTICAL_LOG, DNS_SERVER_EVENT_SOURCE, event.id, 'Information', event.name, { ...event.fields });
        },
      });
      this.eventLog.newEventLog(DNS_ANALYTICAL_LOG, DNS_SERVER_EVENT_SOURCE, false);
      this.reconcileListeners();
    }
    return this.dnsServerRoleInstance;
  }

  /**
   * PRD Phase 8 (§5 P8): the DHCP Server role, hosting the real DHCP engine
   * over UDP 67/68 — null while the `DHCP` role isn't installed. Domain
   * context is refreshed on every access (not just at creation) since
   * `Add-Computer`/`Install-ADDSForest` can join/promote this server to a
   * domain after the role was already installed and started.
   */
  getDhcpServerRole(): WindowsDhcpServerRole | null {
    if (!this.roleManager.isInstalled('DHCP')) {
      if (this.dhcpServerRoleInstance) { this.dhcpServerRoleInstance.stop(); this.dhcpServerRoleInstance = null; }
      return null;
    }
    if (!this.dhcpServerRoleInstance) {
      this.dhcpServerRoleInstance = new WindowsDhcpServerRole(this, {
        now: () => this.simulatedDate().getTime(),
        adminApReqFor: (peerName) => this.adminApReqFor(peerName),
        verifyAdministrator: (apReq) => this.authenticateAdministrator(apReq),
        resolve: (name) => (IPAddress.isValid(name) ? name : this.resolveHostnameSync(name)?.toString() ?? null),
        localAddressToward: (address) => this.sourceAddressFor(new IPAddress(address))?.toString() ?? null,
      });
      this.reconcileListeners();
    }
    this.dhcpServerRoleInstance.setDomainContext(
      this.getDirectoryStore() !== null || this.getDomainMembership() !== null,
    );
    this.dhcpServerRoleInstance.attachDnsRegistrar(this.getDnsServerRole());
    return this.dhcpServerRoleInstance;
  }

  /**
   * PRD Phase 9 (§5 P9): the NPS (RADIUS) role, hosting the real RADIUS
   * engine over UDP 1812/1813 — null while the `NPAS` role isn't
   * installed. Resolves users against the local SAM/AD (never a
   * dedicated NPS-only user list).
   */
  getNpsRole(): WindowsNpsRole | null {
    if (!this.roleManager.isInstalled('NPAS')) {
      if (this.npsRoleInstance) { this.npsRoleInstance.stop(); this.npsRoleInstance = null; }
      return null;
    }
    if (!this.npsRoleInstance) {
      this.npsRoleInstance = new WindowsNpsRole(this, this, this.eventLog, () => this.simulatedDate(), () => this.getBus());
      this.reconcileListeners();
    }
    return this.npsRoleInstance;
  }

  /**
   * PRD Phase 11 (§5 P11): the Web Server (IIS) role, hosting a minimal
   * `W3SVC` + "Default Web Site" over real TCP/80 — null while the
   * `Web-Server` role isn't installed.
   */
  getIisRole(): WindowsIisRole | null {
    if (!this.roleManager.isInstalled('Web-Server')) {
      if (this.iisRoleInstance) { this.iisRoleInstance.stop(); this.iisRoleInstance = null; }
      return null;
    }
    if (!this.iisRoleInstance) {
      this.iisRoleInstance = new WindowsIisRole(this, this.getFileSystem(), this.getCertStore(),
        () => this.registry.getItemPropertyValues('HKLM\\SYSTEM\\CurrentControlSet\\Services\\HTTP\\Parameters') ?? {});
      this.iisRoleInstance.tlsPolicy = () => schannelServerPolicy(this.registry);
      this.iisRoleInstance.verifyCredentials = (user, password) => this.resolveLocalOrDomainCredentials(user, password, 3, false).ok;
      this.reconcileListeners();
    }
    return this.iisRoleInstance;
  }

  getSnmpService(): WindowsSnmpService | null {
    if (!this.roleManager.isInstalled('SNMP-Service')) {
      if (this.snmpServiceInstance) { this.snmpServiceInstance.stop(); this.snmpServiceInstance = null; }
      return null;
    }
    if (!this.snmpServiceInstance) {
      this.snmpServiceInstance = new WindowsSnmpService({
        registry: () => this.registry,
        host: () => windowsSnmpHost({
          id: this.id,
          name: this.name,
          getHostname: () => this.getHostname(),
          getPort: (name) => this.getPort(name),
          getPorts: () => Array.from(this.getPorts().values()),
          sendFrame: (portName, frame) => { this.sendFrame(portName, frame); },
          sendUdpDatagram: (request) => this.sendUdpDatagram(request),
          ipCounters: () => ({ inReceives: this.getProtocolCounters().ipInReceives, outRequests: this.getProtocolCounters().ipOutRequests }),
        }, () => Number(this.registry.getItemPropertyValues('HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion')?.CurrentBuildNumber ?? 0)),
        bus: () => this.getBus(),
        scheduler: () => this.getScheduler(),
        resolveHost: () => null,
        udpBind: (port, listener, processName, owner) => this.udpBind(port, listener, processName, owner),
        udpClose: (port) => this.udpClose(port),
      });
      this.reconcileListeners();
    }
    return this.snmpServiceInstance;
  }

  /**
   * PRD Phase 13 (§5 P13): the AD CS (Certificate Services) role, `CertSvc`
   * — null while the `AD-Certificate` role isn't installed. Purely local
   * business logic (no network listener, per PRD §2.1.13): `certreq`/
   * `certutil` submit requests directly against this instance, which
   * delegates issuance/signing entirely to `CertificateAuthority` (`src/
   * network/pki/`, already mature) — no new cryptographic primitive.
   */
  getAdcsRole(): WindowsAdcsRole | null {
    if (!this.roleManager.isInstalled('AD-Certificate')) {
      this.adcsRoleInstance = null;
      return null;
    }
    if (!this.adcsRoleInstance) {
      this.adcsRoleInstance = new WindowsAdcsRole(() => this.simulatedDate().getTime(), this.getBus(), this.getHostname());
    }
    return this.adcsRoleInstance;
  }

  /**
   * PRD Phase 16 (§5 P16): DFS Namespaces — `New-DfsnRoot`/`New-DfsnFolder`
   * build a logical path redirecting to real `smbShares` targets (§5 P3)
   * — null while the `FS-DFS-Namespace` role isn't installed.
   */
  getDfsNamespaceRole(): DfsNamespaceRegistry | null {
    if (!this.roleManager.isInstalled('FS-DFS-Namespace')) {
      this.dfsNamespaceRoleInstance = null;
      return null;
    }
    if (!this.dfsNamespaceRoleInstance) this.dfsNamespaceRoleInstance = new DfsNamespaceRegistry();
    return this.dfsNamespaceRoleInstance;
  }

  /**
   * PRD Phase 16 (§5 P16): DFSR — this server's own membership across
   * every replication group it's part of; `null` while the
   * `FS-DFS-Replication` role isn't installed (also gates the TCP/5722
   * listener registered in `WindowsPC.initDefaultSockets`).
   */
  getDfsrRole(): WindowsDfsrRole | null {
    if (!this.roleManager.isInstalled('FS-DFS-Replication')) {
      this.dfsrRoleInstance = null;
      return null;
    }
    if (!this.dfsrRoleInstance) this.dfsrRoleInstance = new WindowsDfsrRole(this, this.getFileSystem(), this.getBus(), this.getHostname());
    return this.dfsrRoleInstance;
  }

  /**
   * PRD Phase 18 (§5 P18): this server's own membership in the WSFC cluster
   * it was formed into via `newCluster` — `null` until that has succeeded
   * (also gates/tears down on `Failover-Clustering` role uninstall, mirroring
   * the DFSR/AD CS role getters above). Unlike those roles, a bare install
   * of the feature doesn't lazily create a cluster membership: `New-Cluster`
   * must actually run first, since membership requires cluster-specific
   * parameters (name, peers) no lazy default could supply.
   */
  getClusterRole(): ClusterService | null {
    if (!this.roleManager.isInstalled('Failover-Clustering')) {
      if (this.clusterServiceInstance) { this.clusterServiceInstance.stop(); this.clusterServiceInstance = null; }
      return null;
    }
    return this.clusterServiceInstance;
  }

  /**
   * `New-Cluster -Name <clusterName> -Node <selfNodeName>,<peer1>,...` — run
   * identically on every participating node (same convention as
   * `New-DfsReplicationGroup`, §5 P16): each node builds its own
   * `ClusterService`, learning peer liveness purely from real periodic UDP
   * heartbeat traffic (port 3343) — no shared cluster object, no central
   * mediator.
   */
  newCluster(clusterName: string, selfNodeName: string, peers: readonly ClusterPeerConfig[]): AdDsOpResult {
    if (!this.roleManager.isInstalled('Failover-Clustering')) {
      return { ok: false, message: 'New-Cluster : The Failover Clustering feature is not installed on this computer.' };
    }
    if (this.clusterServiceInstance) {
      return { ok: false, message: `New-Cluster : This computer is already a member of cluster "${this.clusterServiceInstance.clusterName}".` };
    }
    this.clusterServiceInstance = new ClusterService(this, clusterName, selfNodeName, peers, () => this.getScheduler(), this.getBus());
    this.reconcileListeners();
    return { ok: true, message: '' };
  }

  /**
   * PRD Phase 19 (§5 P19): the WSUS role, `WsusService` — null while the
   * `UpdateServices` role isn't installed. Purely local business logic (no
   * network listener config beyond the always-open TCP/8530 registered in
   * `WindowsPC.initDefaultSockets`, gated on this getter like DFSR/RDP).
   */
  getWsusRole(): WindowsWsusRole | null {
    if (!this.roleManager.isInstalled('UpdateServices')) {
      this.wsusRoleInstance = null;
      return null;
    }
    if (!this.wsusRoleInstance) this.wsusRoleInstance = new WindowsWsusRole(() => this.simulatedDate().getTime());
    return this.wsusRoleInstance;
  }

  /**
   * PRD Phase 20 (§5 P20): the Print and Document Services role's shared
   * queues — null while `Print-Services` isn't installed (also gates the
   * TCP/515 LPD listener registered in `WindowsPC.initDefaultSockets`).
   * `Print-Services` itself was already part of the base PRD's role
   * catalog (§5 P2) since `LanmanServer`-style built-in services ship on
   * every SKU; this phase is the first to actually attach a role object.
   */
  getPrintServerRole(): WindowsPrintServerRole | null {
    if (!this.roleManager.isInstalled('Print-Services')) {
      this.printServerRoleInstance = null;
      return null;
    }
    if (!this.printServerRoleInstance) this.printServerRoleInstance = new WindowsPrintServerRole();
    return this.printServerRoleInstance;
  }

  /**
   * `Install-ADDSForest` — promotes this server to the first domain
   * controller of a brand-new forest. Requires the AD-Domain-Services
   * role already installed (real dependency order: `Install-WindowsFeature
   * AD-Domain-Services` then `Install-ADDSForest`), and that this server
   * isn't already a DC. Creates the domain's `DirectoryStore`, the DC's
   * own computer account under the Domain Controllers OU, and opens the
   * real TCP/389 LDAP listener (already registered at boot, gated on
   * `getDirectoryStore()` being non-null).
   */
  installADDSForest(domainName: string, netbiosName: string | undefined, safeModeAdminPassword: string, opts: AddsForestOptions = {}): AdDsOpResult {
    if (!this.roleManager.isInstalled('AD-Domain-Services')) {
      return { ok: false, message: 'Install-ADDSForest : The Active Directory Domain Services role is not installed on this computer.' };
    }
    if (this.directoryStore) {
      return { ok: false, message: 'Install-ADDSForest : This computer is already configured as a domain controller.' };
    }
    const netbios = netbiosName ?? domainName.split('.')[0].toUpperCase();
    const netbiosProblem = netbiosNameProblem(netbios);
    if (netbiosProblem) return { ok: false, message: `Install-ADDSForest : ${netbiosProblem}` };
    const forestLevel = opts.forestMode ?? DEFAULT_AD_FUNCTIONAL_LEVEL;
    const domainLevel = opts.domainMode ?? forestLevel;
    if (domainLevel.rank < forestLevel.rank) {
      return { ok: false, message: `Install-ADDSForest : The domain functional level ${domainLevel.keyword} cannot be lower than the forest functional level ${forestLevel.keyword}.` };
    }
    if (opts.whatIf) {
      return { ok: true, message: `What if: Performing the operation "Install-ADDSForest" on target "${this.getHostname()}".` };
    }
    const administratorPassword = opts.administratorPassword ?? this.firstDomainAdministratorPassword(safeModeAdminPassword);
    this.directoryStore = new DirectoryStore(domainName, netbios, administratorPassword, { now: () => this.directoryDate(), invocationId: opts.invocationId });
    this.getUserManager().trustDomainGroups(netbios);
    this.directoryPromotion = {
      kind: 'forest', domainName, netbiosName: netbios, safeModeAdminPassword, administratorPassword,
      forestMode: forestLevel.keyword, domainMode: domainLevel.keyword,
      installDns: opts.installDns, databasePath: opts.databasePath, logPath: opts.logPath, sysvolPath: opts.sysvolPath,
      invocationId: this.directoryStore.getInvocationId(), promotedAt: this.directoryDate().getTime(),
    };
    this.directoryStore.domainMode = domainLevel.domainMode;
    this.directoryStore.promoteDomainController(this.getHostname(), safeModeAdminPassword);
    this.linkRidMaster(this.directoryStore);
    this.directoryStore.ensureKrbtgtPrincipal(randomSecret());
    this.directoryStore.newSite(DEFAULT_SITE_NAME);
    this.directoryStore.ensureDefaultSiteLink();
    this.registerDirectoryAgent(this.directoryStore, DEFAULT_SITE_NAME, opts);
    const forest = createForest(domainName, netbios, this.directoryStore.getSchemaValidatorForSharing(), forestLevel.forestMode);
    forest.initializeFsmoRoles(this.getHostname());
    this.directoryStore.initializeDomainFsmoRoles(this.getHostname(), [...DOMAIN_FSMO_ROLES, ...FOREST_FSMO_ROLES]);
    this.provisionSysvol(domainName);
    this.registerDcServices();
    this.armChangeNotificationReplication();
    if (opts.installDns !== false) {
      this.roleManager.install('DNS');
      this.pointDnsClientAtLoopback();
    }
    this.provisionDomainDnsZone(domainName);
    this.provisionAdDsStoragePaths(opts);
    this.provisionDefaultDomainPolicy();
    this.logDirectoryServiceStartup();
    this.auditPolicy.seedDefaults('domain-controller');
    this.userRights.grantDomainControllerRights();
    return { ok: true, message: '' };
  }

  joinStandInForest(source: Forest, excludedDomain: string): void { registerStandInForest(source, excludedDomain); }

  replayDirectoryPromotion(promotion: DirectoryPromotion, baseline?: DirectorySnapshot): AdDsOpResult {
    this.promotionClockMs = promotion.promotedAt ?? null;
    try {
      return this.replayPinnedPromotion(promotion, baseline);
    } finally {
      this.promotionClockMs = null;
    }
  }

  private replayPinnedPromotion(promotion: DirectoryPromotion, baseline?: DirectorySnapshot): AdDsOpResult {
    switch (promotionKind(promotion)) {
      case 'childDomain': {
        const child = promotion as ChildDomainPromotion;
        return this.provisionChildDomain({ ...child, administratorPassword: child.administratorPassword ?? child.safeModeAdminPassword });
      }
      case 'replica': {
        const replica = promotion as ReplicaPromotion;
        const store = this.newReplicaStore(replica);
        if (baseline) store.importSnapshot(snapshotAsDelta(baseline));
        store.promoteDomainController(this.getHostname(), replica.safeModeAdminPassword);
        return this.completeReplicaPromotion(store, replica);
      }
      default: {
        const forest = promotion as ForestPromotion;
        return this.installADDSForest(forest.domainName, forest.netbiosName, forest.safeModeAdminPassword, {
          forestMode: parseAdFunctionalLevel(forest.forestMode) ?? undefined,
          domainMode: parseAdFunctionalLevel(forest.domainMode) ?? undefined,
          installDns: forest.installDns,
          databasePath: forest.databasePath,
          logPath: forest.logPath,
          sysvolPath: forest.sysvolPath,
          invocationId: forest.invocationId,
          administratorPassword: forest.administratorPassword ?? forest.safeModeAdminPassword,
        });
      }
    }
  }

  private firstDomainAdministratorPassword(safeModePassword: string): string {
    return firstAdministratorPassword(this.getUserManager().getPlaintextPassword('Administrator'), safeModePassword);
  }

  private pointDnsClientAtLoopback(): void {
    for (const port of this.getInterfaces()) {
      if (port.getIPAddress() !== null) this.setDnsServers(port.getName(), ['127.0.0.1']);
    }
  }

  private provisionAdDsStoragePaths(opts: AddsForestOptions): void {
    const fs = this.getFileSystem();
    fs.mkdirp(opts.databasePath ?? 'C:\\Windows\\NTDS');
    fs.mkdirp(opts.logPath ?? 'C:\\Windows\\NTDS');
  }

  /**
   * `Install-ExchangeServer -Roles Mailbox -OrganizationName "..."`
   * (docs/PRD-Exchange.md §2.1 P1) — condenses the real multi-step
   * `setup.exe /mode:Install /role:Mailbox` process (schema extension,
   * domain prep, binary install) into a single cmdlet, mirroring how
   * `installADDSForest` above condenses DC promotion. Requires this
   * server to already be domain-joined (member server or DC) — a real
   * Exchange install extends the AD schema and needs a domain to extend.
   * All servers sharing the same `-OrganizationName` join one shared
   * `ExchangeOrganization` (one org per forest, as in a real deployment).
   */
  installExchangeServer(organizationName: string, roles: readonly string[] = ['Mailbox']): AdDsOpResult {
    if (this.exchangeOrgName !== null) {
      return { ok: false, message: 'Install-ExchangeServer : Setup has already been run on this computer.' };
    }
    if (!this.getDomainMembership() && !this.directoryStore) {
      return { ok: false, message: 'Install-ExchangeServer : This computer must be joined to an Active Directory domain before Exchange Server can be installed.' };
    }
    const org = getOrCreateExchangeOrganization(organizationName);
    org.servers.set(this.getHostname(), { hostname: this.getHostname(), roles: new Set(roles), installedAt: simulationNowMs() });
    this.exchangeOrgName = organizationName;
    this.messageTracking = new MessageTrackingLog(this.trackingFileSink());
    this.startAutodiscoverService();
    this.startExchangeRoleServices(roles);
    if (roles.includes('Mailbox')) this.createDefaultReceiveConnectors();
    return { ok: true, message: '' };
  }

  private createDefaultReceiveConnectors(): void {
    const host = this.getHostname();
    this.newReceiveConnector({
      name: `Default Frontend ${host}`, bindings: ['0.0.0.0:25'], remoteIpRanges: [],
      authMechanisms: ['TLS', 'ExchangeServer'],
    });
    this.newReceiveConnector({
      name: `Client Frontend ${host}`, bindings: ['0.0.0.0:587'], remoteIpRanges: [],
      authMechanisms: ['TLS', 'BasicAuth'],
    });
  }

  private startExchangeRoleServices(roles: readonly string[]): void {
    const manager = this.getServiceManager();
    for (const role of roles) {
      for (const svcName of EXCHANGE_ROLE_SERVICES[role] ?? []) {
        if (!manager.getService(svcName)) {
          manager.createService(svcName, { binaryPath: `${EXCHANGE_BIN_DIRECTORY}\\${EXCHANGE_SERVICE_IMAGES[svcName]}`, displayName: `Microsoft Exchange ${svcName.replace('MSExchange', '')}`, startType: 'Automatic', imageShipped: true }, true);
        }
        manager.startService(svcName, true);
      }
    }
  }

  /**
   * MS-OXDSCLI Autodiscover (docs/PRD-Exchange.md §2.1 P8, § 4.7) — real
   * Exchange setup auto-provisions the `/autodiscover/autodiscover.xml`
   * virtual directory (no admin cmdlet creates it), so this starts
   * automatically once `Install-ExchangeServer` has run, exactly like a
   * real CAS role. HTTP form only (§ 0.2 scoping note) via the already
   * real, tested `Http1ServerSession` — no second HTTP engine.
   */
  private startAutodiscoverService(): void {
    if (this.autodiscoverServer) return;
    this.autodiscoverServer = new Http1ServerSession(
      this.getTcpStack(), AUTODISCOVER_PORT, (req) => this.handleAutodiscoverHttp(req), this.getBus(),
    );
  }

  /**
   * Resolves a real MS-OXDSCLI request against the GAL (§ 4.6) — a
   * mailbox not found in the GAL, or the org not installed, yields
   * `null` (rendered as a real `<Error>` response by the HTTP handler).
   * `mailboxServer` is this queried server's own hostname: `MailboxStore`
   * is a shared org-wide registry (§ grounding, `ExchangeOrganization.ts`),
   * not partitioned per-server database, so this is a documented
   * simplification for a multi-server org — a real deployment's
   * Autodiscover redirects to the actual mailbox database's server.
   */
  getAutodiscoverResponse(emailAddress: string): AutodiscoverResponse | null {
    if (this.exchangeOrgName === null) return null;
    const entry = this.getGlobalAddressList().find(
      (e) => e.kind === 'Mailbox' && e.primarySmtpAddress.toLowerCase() === emailAddress.toLowerCase(),
    );
    if (!entry) return null;
    const user = this.directoryStore?.getUser(entry.samAccountName) ?? null;
    return {
      smtpAddress: entry.primarySmtpAddress,
      displayName: user?.fullName || entry.samAccountName,
      mailboxServer: this.getHostname(),
      protocol: 'Exchange',
    };
  }

  private handleAutodiscoverHttp(req: HttpMessage): HttpMessage {
    const body = req.body ? new TextDecoder().decode(req.body) : '';
    const email = parseAutodiscoverRequestXml(body);
    const response = email ? this.getAutodiscoverResponse(email) : null;
    const xml = response
      ? renderAutodiscoverSuccessXml(response)
      : renderAutodiscoverErrorXml("The email address can't be found.");
    const res = createResponse(200, 'OK');
    res.headers.set('Content-Type', 'text/xml; charset=utf-8');
    res.body = new TextEncoder().encode(xml);
    return res;
  }

  getExchangeOrganizationName(): string | null { return this.exchangeOrgName; }

  getExchangeServer(hostname?: string): ExchangeServerRecord | null {
    if (this.exchangeOrgName === null) return null;
    const org = getExchangeOrganization(this.exchangeOrgName);
    return org?.servers.get(hostname ?? this.getHostname()) ?? null;
  }

  listExchangeServers(): ExchangeServerRecord[] {
    if (this.exchangeOrgName === null) return [];
    const org = getExchangeOrganization(this.exchangeOrgName);
    return org ? [...org.servers.values()] : [];
  }

  /**
   * `Enable-Mailbox`/`New-Mailbox`/`Get-Mailbox`/`Set-Mailbox`/
   * `Get-MailboxStatistics`/`Disable-Mailbox`/`Remove-Mailbox`
   * (docs/PRD-Exchange.md §2.1 P2) — the `MailboxStore` behind these
   * lives on the shared `ExchangeOrganization`, not per-server, so any
   * server in the org sees the same mailboxes (mirrors how `Get-
   * ExchangeServer` already works, § 2.1 P1).
   */
  getMailboxStore(): MailboxStore | null {
    if (this.exchangeOrgName === null) return null;
    return getExchangeOrganization(this.exchangeOrgName)?.mailboxes ?? null;
  }

  enableMailbox(identity: string): MailboxOpResult {
    const store = this.getMailboxStore();
    if (!store) return { ok: false, message: 'Enable-Mailbox : Exchange Server has not been installed on this computer.' };
    if (!this.directoryStore) return { ok: false, message: 'Enable-Mailbox : This computer is not configured as a domain controller.' };
    const user = this.directoryStore.getUser(identity);
    if (!user) return { ok: false, message: `Enable-Mailbox : The operation couldn't be performed because object '${identity}' couldn't be found.` };
    return store.enable(user.sam, `${user.sam}@${this.directoryStore.dnsName}`);
  }

  newMailbox(sam: string, password: string): MailboxOpResult {
    const store = this.getMailboxStore();
    if (!store) return { ok: false, message: 'New-Mailbox : Exchange Server has not been installed on this computer.' };
    if (!this.directoryStore) return { ok: false, message: 'New-Mailbox : This computer is not configured as a domain controller.' };
    const userRes = this.directoryStore.newUser(sam, { password });
    if (!userRes.ok) return { ok: false, message: `New-Mailbox : ${userRes.message}` };
    return store.enable(sam, `${sam}@${this.directoryStore.dnsName}`);
  }

  disableMailbox(identity: string): MailboxOpResult {
    const store = this.getMailboxStore();
    if (!store) return { ok: false, message: 'Disable-Mailbox : Exchange Server has not been installed on this computer.' };
    const sam = this.directoryStore?.resolveIdentity(identity) ?? identity;
    return store.disable(sam);
  }

  removeMailbox(identity: string): MailboxOpResult {
    const disableRes = this.disableMailbox(identity);
    if (!disableRes.ok) return disableRes;
    const removeRes = this.directoryStore?.removeUser(identity);
    if (removeRes && !removeRes.ok) return { ok: false, message: `Remove-Mailbox : ${removeRes.message}` };
    return { ok: true, message: '' };
  }

  /**
   * `Add-MailboxPermission`/`Add-RecipientPermission` (docs/PRD-Exchange.md
   * §2.1 P9) — reuses the AD ACL model already shipped for OU delegation
   * (`DirectoryStore.getAcl`/`setAcl` on the mailbox owner's own AD user
   * DN), not a second permission mechanism. `FullAccess` gates
   * `getMailboxContentsAsUser()`; `SendAs` gates real MAIL FROM
   * impersonation on an authenticated Receive Connector session
   * (`evaluateSendAsViolation()`, wired into `newReceiveConnector` above).
   * The mailbox owner always implicitly holds both rights on their own
   * mailbox, matching real Exchange defaults.
   */
  private grantMailboxRight(cmdletName: string, identity: string, trusteeIdentity: string, rights: 'FullAccess' | 'SendAs'): AdDsOpResult {
    const store = this.getMailboxStore();
    if (!store || !this.directoryStore) return { ok: false, message: `${cmdletName} : Exchange Server has not been installed on this computer.` };
    const mailbox = store.get(identity);
    if (!mailbox) return { ok: false, message: `${cmdletName} : The operation couldn't be performed because object '${identity}' couldn't be found.` };
    const targetUser = this.directoryStore.getUser(mailbox.adIdentity);
    if (!targetUser) return { ok: false, message: `${cmdletName} : The operation couldn't be performed because object '${identity}' couldn't be found.` };
    const trusteeSam = this.directoryStore.resolveIdentity(trusteeIdentity);
    if (!this.directoryStore.getUser(trusteeSam)) return { ok: false, message: `${cmdletName} : Couldn't find object "${trusteeIdentity}".` };
    const existing = this.directoryStore.getAcl(targetUser.dn) ?? [];
    if (existing.some((r) => r.identitySam.toLowerCase() === trusteeSam.toLowerCase() && r.rights === rights)) {
      return { ok: false, message: `${cmdletName} : The permission entry '${trusteeSam}: ${rights}' already exists on object "${identity}".` };
    }
    this.directoryStore.setAcl(targetUser.dn, [
      ...existing,
      {
        identitySam: trusteeSam, rights, accessControlType: 'Allow',
        objectType: 'Mailbox', inheritanceType: 'None',
        inheritedObjectType: AD_NULL_GUID,
      },
    ]);
    return { ok: true, message: '' };
  }

  addMailboxPermission(identity: string, user: string): AdDsOpResult {
    return this.grantMailboxRight('Add-MailboxPermission', identity, user, 'FullAccess');
  }

  addRecipientPermission(identity: string, trustee: string): AdDsOpResult {
    return this.grantMailboxRight('Add-RecipientPermission', identity, trustee, 'SendAs');
  }

  getMailboxPermissions(identity: string, rights: 'FullAccess' | 'SendAs'): string[] {
    const store = this.getMailboxStore();
    const mailbox = store?.get(identity);
    if (!mailbox || !this.directoryStore) return [];
    const targetUser = this.directoryStore.getUser(mailbox.adIdentity);
    if (!targetUser) return [];
    return (this.directoryStore.getAcl(targetUser.dn) ?? [])
      .filter((r) => r.rights === rights && r.accessControlType === 'Allow')
      .map((r) => r.identitySam);
  }

  userHasMailboxAccess(identity: string, userSam: string, rights: 'FullAccess' | 'SendAs'): boolean {
    const store = this.getMailboxStore();
    const mailbox = store?.get(identity);
    if (!mailbox || !this.directoryStore) return false;
    const resolvedUser = this.directoryStore.resolveIdentity(userSam);
    if (resolvedUser.toLowerCase() === mailbox.adIdentity.toLowerCase()) return true;
    return this.getMailboxPermissions(identity, rights).some((sam) => sam.toLowerCase() === resolvedUser.toLowerCase());
  }

  getMailboxContentsAsUser(identity: string, requestingUserSam: string): readonly StoredMailItem[] | null {
    if (!this.userHasMailboxAccess(identity, requestingUserSam, 'FullAccess')) return null;
    return this.getMailboxStore()?.get(identity)?.folders.Inbox ?? null;
  }

  private evaluateSendAsViolation(delivered: SmtpAcceptedMessage): string | null {
    if (!delivered.authIdentity || !this.directoryStore) return null;
    const mailbox = this.getMailboxStore()?.getByAddress(delivered.envelope.from);
    if (!mailbox) return null;
    const authSam = this.directoryStore.resolveIdentity(delivered.authIdentity);
    if (this.userHasMailboxAccess(mailbox.adIdentity, authSam, 'SendAs')) return null;
    return "5.7.1 Client does not have permissions to send as this sender";
  }

  /**
   * `New-DistributionGroup`/`Set-DistributionGroup`/`Add-
   * DistributionGroupMember`/`Get-DistributionGroupMember`
   * (docs/PRD-Exchange.md §2.1 P3) — mail-enables an AD group that
   * already carries the matching `GroupCategory` (§ P3-préalable), it
   * never creates the AD group itself (mirrors `Enable-Mailbox`, not
   * `New-Mailbox`, for groups). `-Type Security` mail-enables an
   * existing `Security` group; the default `Distribution` type requires
   * an existing `Distribution` group.
   */
  getDistributionGroupStore(): DistributionGroupStore | null {
    if (this.exchangeOrgName === null) return null;
    return getExchangeOrganization(this.exchangeOrgName)?.distributionGroups ?? null;
  }

  newDistributionGroup(sam: string, type: DistributionGroupType = 'Distribution'): DistributionGroupOpResult {
    const store = this.getDistributionGroupStore();
    if (!store) return { ok: false, message: 'New-DistributionGroup : Exchange Server has not been installed on this computer.' };
    if (!this.directoryStore) return { ok: false, message: 'New-DistributionGroup : This computer is not configured as a domain controller.' };
    const group = this.directoryStore.getGroup(sam);
    if (!group) return { ok: false, message: `New-DistributionGroup : The operation couldn't be performed because object '${sam}' couldn't be found.` };
    const expectedCategory = type === 'SecurityMailEnabled' ? 'Security' : 'Distribution';
    if (group.category !== expectedCategory) {
      return { ok: false, message: `New-DistributionGroup : '${sam}' is a ${group.category} group and cannot be mail-enabled as ${type === 'SecurityMailEnabled' ? 'a mail-enabled security group' : 'a distribution group'}.` };
    }
    return store.mailEnable(group.sam, `${group.sam}@${this.directoryStore.dnsName}`, type);
  }

  setDistributionGroupPrimarySmtpAddress(identity: string, address: string): DistributionGroupOpResult {
    const store = this.getDistributionGroupStore();
    if (!store) return { ok: false, message: 'Set-DistributionGroup : Exchange Server has not been installed on this computer.' };
    return store.setPrimarySmtpAddress(identity, address);
  }

  addDistributionGroupMember(identity: string, memberSam: string): DistributionGroupOpResult {
    const store = this.getDistributionGroupStore();
    if (!store) return { ok: false, message: 'Add-DistributionGroupMember : Exchange Server has not been installed on this computer.' };
    if (!store.get(identity)) return { ok: false, message: `Add-DistributionGroupMember : The operation couldn't be performed because object '${identity}' couldn't be found.` };
    const res = this.directoryStore?.addGroupMember(identity, memberSam);
    if (!res) return { ok: false, message: 'Add-DistributionGroupMember : This computer is not configured as a domain controller.' };
    if (!res.ok) return { ok: false, message: `Add-DistributionGroupMember : ${res.message}` };
    return { ok: true, message: '' };
  }

  getDistributionGroupMembers(identity: string): string[] | null {
    const store = this.getDistributionGroupStore();
    if (!store || !store.get(identity)) return null;
    return this.directoryStore?.getGroup(identity)?.members ?? [];
  }

  /**
   * `Get-GlobalAddressList` (docs/PRD-Exchange.md §2.1 P4) — derived
   * dynamically from the current mailboxes/distribution groups on every
   * call, never a separately maintained copy (a disabled mailbox drops
   * out immediately, no resync step).
   */
  getGlobalAddressList(): GalEntry[] {
    const mailboxStore = this.getMailboxStore();
    const groupStore = this.getDistributionGroupStore();
    if (!mailboxStore || !groupStore) return [];
    return buildGlobalAddressList(mailboxStore, groupStore);
  }

  /**
   * Resolves a `To:` recipient the way a real Exchange/Outlook client
   * does: a literal SMTP address passes through unchanged, anything
   * else (display name/SAM account name) is resolved against the GAL —
   * `null` when the name is unknown or ambiguous (§2.1 P4).
   */
  resolveRecipientAddress(query: string): string | null {
    const resolution = resolveGalRecipient(query, this.getGlobalAddressList());
    if (resolution.kind === 'literal-address') return resolution.address;
    if (resolution.kind === 'resolved') return resolution.entry.primarySmtpAddress;
    return null;
  }

  deliverToRecipient(recipientQuery: string, from: string, subject: string, rawMessage: string, receivedAt: number): DeliverResult[] {
    const groupStore = this.getDistributionGroupStore();
    const mailboxStore = this.getMailboxStore();
    if (!groupStore || !mailboxStore) return [{ delivered: false, reason: 'not-found' }];
    const recipientAddress = this.resolveRecipientAddress(recipientQuery);
    if (recipientAddress === null) return [{ delivered: false, reason: 'not-found' }];
    const results = deliverExpanded(
      groupStore, mailboxStore,
      (sam) => this.directoryStore?.getGroup(sam)?.members ?? [],
      recipientAddress, from, subject, rawMessage, receivedAt,
    );
    if (results.length === 1 && !results[0].delivered && results[0].reason === 'not-found' && this.isExternalAddress(recipientAddress)) {
      this.queueForRelay(recipientAddress, from, rawMessage);
      return [{ delivered: true }];
    }
    return results;
  }

  /**
   * Recipients whose domain isn't this org's accepted domain aren't a
   * local-mailbox lookup failure — they're outbound mail (docs/PRD-
   * Exchange.md §2.1 P7), routed through `queueForRelay()` instead.
   */
  private isExternalAddress(address: string): boolean {
    const domain = domainOf(address).toLowerCase();
    return domain !== '' && domain !== (this.directoryStore?.dnsName ?? '').toLowerCase();
  }

  /**
   * Real outbound routing: a matching Send Connector's address space is
   * required (§2.1 P5), then the message is handed to a real,
   * DNS-resolving `DeliveryQueue` (§2.1 P7, `src/network/smtp/queue.ts` —
   * no second queue implementation) for MX-based relay over this server's
   * own `TcpStack`. No matching connector means no route: the message is
   * dropped, matching the pre-existing documented gap that Send Connectors
   * are policy, not a guaranteed-delivery mechanism.
   */
  private queueForRelay(recipient: string, from: string, rawMessage: string): void {
    const domain = domainOf(recipient);
    const connector = selectSendConnector(domain, this.listSendConnectors());
    if (!connector) return;
    const queue = this.getDeliveryQueue();
    if (!queue) return;
    const heloDomain = this.directoryStore?.dnsName ?? this.getHostname();
    queue.enqueue(recipient, from, rawMessage, heloDomain);
  }

  /**
   * Lazily constructed, real `DeliveryQueue` (§2.1 P7) — DNS resolution
   * goes through `createDnsLookupAdapter()` wrapping this server's own
   * `queryDnsServer()` against its configured DNS client server, so relay
   * attempts are genuine simulated MX lookups + SMTP flights, not stubs.
   * `null` before `Install-ExchangeServer` or without a usable interface.
   */
  getDeliveryQueue(): DeliveryQueue | null {
    if (this.exchangeOrgName === null) return null;
    if (!this.deliveryQueue) {
      const iface = this.getInterfaces().find((p) => p.getIPAddress() !== null);
      if (!iface) return null;
      const dnsServers = this.getDnsServers(iface.getName());
      const lookup = dnsServers[0]
        ? createDnsLookupAdapter(this, new IPAddress(dnsServers[0]))
        : { resolveMx: async () => [], resolveAddress: async () => null };
      this.deliveryQueue = new DeliveryQueue({
        tcpStack: this.getTcpStack(),
        localIp: iface.getIPAddress()!.toString(),
        lookup,
        scheduler: this.getScheduler(),
        eventBus: this.getBus(),
        onDelivered: (entry) => this.trackedByRaw.get(entry.rawMessage)?.sent(entry.recipient),
        onDeferred: (entry) => this.trackedByRaw.get(entry.rawMessage)?.deferred(entry.recipient, entry.lastError ?? '', /^(No MX|Could not resolve)/.test(entry.lastError ?? '') ? 'DNS' : 'SMTP'),
        onExpired: (entry, reason) => this.failDelivery(entry.rawMessage, entry.envelopeFrom, entry.recipient, entry.lastError ?? 'Message expired in the queue', reason === 'bounced' ? 'SMTP' : 'QUEUE', '5.4.7'),
      });
    }
    return this.deliveryQueue;
  }

  /**
   * `New-ReceiveConnector`/`Get-ReceiveConnector` (docs/PRD-Exchange.md
   * §2.1 P5) — a Receive Connector **is** an SMTP binding: creating one
   * really starts an `SmtpServer` listener per binding on this server's
   * own `TcpStack` (§ 0.2, no second SMTP engine). Every message it
   * accepts is delivered through `deliverToRecipient()` (P2-P4) via the
   * engine's `onMessageAccepted` hook — real local delivery, not a
   * simulated success.
   */
  newReceiveConnector(def: ReceiveConnectorDef): AdDsOpResult {
    if (this.exchangeOrgName === null) return { ok: false, message: 'New-ReceiveConnector : Exchange Server has not been installed on this computer.' };
    const key = def.name.toLowerCase();
    if (this.receiveConnectors.has(key)) return { ok: false, message: `New-ReceiveConnector : A connector named '${def.name}' already exists.` };

    const servers: SmtpServer[] = [];
    const localDomains = this.directoryStore ? new Set([this.directoryStore.dnsName]) : new Set<string>();
    for (const binding of def.bindings) {
      const parsed = parseBinding(binding);
      if (!parsed) return { ok: false, message: `New-ReceiveConnector : '${binding}' is not a valid binding.` };
      const server = new SmtpServer(
        this.getTcpStack(),
        {
          hostname: this.getHostname(), eventBus: this.getBus(), localDomains,
          allowPlainTextAuth: def.authMechanisms.includes('BasicAuth'),
          authenticate: (username, password) => {
            const store = this.directoryStore;
            return store ? store.checkPassword(store.resolveIdentity(username), password) : false;
          },
        },
        parsed.port,
        {
          remoteIpAllowed: def.remoteIpRanges.length === 0 ? undefined : (ip) => ipAllowedByRanges(ip, def.remoteIpRanges),
          beforeMessageAccepted: (delivered) => {
            const sendAsViolation = this.evaluateSendAsViolation(delivered);
            if (sendAsViolation) return { reject: sendAsViolation };
            const outcome = this.evaluateForTransportRules(delivered);
            return outcome.reject ? { reject: outcome.reject.message } : undefined;
          },
          onMessageAccepted: (delivered) => this.handleAcceptedMessage(delivered, def.name),
        },
      );
      servers.push(server);
    }
    this.receiveConnectors.set(key, { def, servers });
    this.reconcileListeners();
    return { ok: true, message: '' };
  }

  removeReceiveConnector(name: string): AdDsOpResult {
    if (this.exchangeOrgName === null) return { ok: false, message: 'Remove-ReceiveConnector : Exchange Server has not been installed on this computer.' };
    const key = name.toLowerCase();
    const connector = this.receiveConnectors.get(key);
    if (!connector) return { ok: false, message: `Remove-ReceiveConnector : The operation couldn't be performed because object '${name}' couldn't be found.` };
    for (const server of connector.servers) server.stop();
    this.receiveConnectors.delete(key);
    return { ok: true, message: '' };
  }

  getReceiveConnector(name: string): ReceiveConnectorDef | null {
    return this.receiveConnectors.get(name.toLowerCase())?.def ?? null;
  }

  listReceiveConnectors(): ReceiveConnectorDef[] {
    return [...this.receiveConnectors.values()].map((c) => c.def);
  }

  /**
   * `New-SendConnector`/`Get-SendConnector` — a Send Connector is a
   * named outbound relay policy (address spaces + smart hosts + cost).
   * Selection (`selectSendConnector`) is real and tested; actually
   * driving a live outbound SMTP flight through it is not yet wired
   * here (`relay.ts`'s DNS-backed relay has no live binding to any
   * device in this simulator yet, Linux or Windows — a pre-existing gap
   * in the base SMTP engine, not something this phase's scope covers).
   */
  newSendConnector(def: SendConnectorDef): AdDsOpResult {
    if (this.exchangeOrgName === null) return { ok: false, message: 'New-SendConnector : Exchange Server has not been installed on this computer.' };
    const key = def.name.toLowerCase();
    if (this.sendConnectors.has(key)) return { ok: false, message: `New-SendConnector : A connector named '${def.name}' already exists.` };
    this.sendConnectors.set(key, def);
    return { ok: true, message: '' };
  }

  getSendConnector(name: string): SendConnectorDef | null {
    return this.sendConnectors.get(name.toLowerCase()) ?? null;
  }

  listSendConnectors(): SendConnectorDef[] {
    return [...this.sendConnectors.values()];
  }

  /**
   * `New-TransportRule`/`Get-TransportRule` (docs/PRD-Exchange.md §2.1
   * P6) — evaluated at the categorizer stage, before the SMTP DATA reply
   * is finalized (`beforeMessageAccepted`, wired above) and again at the
   * actual delivery stage (`handleAcceptedMessage`, for the disclaimer/
   * redirect/BCC outcomes that only matter once a message is genuinely
   * being delivered). A `Reject` rule never reaches delivery at all —
   * the SMTP session already returned a real `550` to the client.
   */
  getTransportRuleStore(): TransportRuleStore | null {
    if (this.exchangeOrgName === null) return null;
    return getExchangeOrganization(this.exchangeOrgName)?.transportRules ?? null;
  }

  newTransportRule(rule: TransportRule): AdDsOpResult {
    const store = this.getTransportRuleStore();
    if (!store) return { ok: false, message: 'New-TransportRule : Exchange Server has not been installed on this computer.' };
    return store.newRule(rule);
  }

  getTransportRule(name: string): TransportRule | null {
    return this.getTransportRuleStore()?.get(name) ?? null;
  }

  listTransportRules(): TransportRule[] {
    return this.getTransportRuleStore()?.list() ?? [];
  }

  /**
   * `New-JournalRule`/`Get-JournalRule` (docs/PRD-Exchange.md §2.1 P10) —
   * journaling is a system, admin-non-modifiable case of a Transport Rule
   * (§0.2 no second mechanism): empty conditions (matches every message,
   * "Scope Global") plus a single `BlindCopyTo` action to the journal
   * mailbox, `system: true` distinguishing it from ordinary rules. Real
   * Exchange allows exactly one Global journal rule per organization.
   */
  newJournalRule(journalEmailAddress: string): AdDsOpResult {
    const store = this.getTransportRuleStore();
    if (!store) return { ok: false, message: 'New-JournalRule : Exchange Server has not been installed on this computer.' };
    if (store.list().some((r) => r.system)) {
      return { ok: false, message: 'New-JournalRule : A journal rule with scope Global already exists for this organization.' };
    }
    return store.newRule({
      name: 'Journal Rule (Global)', priority: 0, conditions: [],
      actions: [{ kind: 'BlindCopyTo', address: journalEmailAddress }],
      enabled: true, system: true,
    });
  }

  getJournalRule(): TransportRule | null {
    return this.getTransportRuleStore()?.list().find((r) => r.system) ?? null;
  }

  private evaluateForTransportRules(delivered: SmtpAcceptedMessage): TransportRuleOutcome {
    const rules = this.listTransportRules();
    const contentType = delivered.message.headers.get('Content-Type') ?? '';
    const message: EvaluatedMessage = {
      from: delivered.envelope.from,
      to: delivered.envelope.to,
      subject: delivered.message.headers.get('Subject') ?? '',
      hasAttachment: contentType.toLowerCase().includes('multipart'),
      body: delivered.rawMessage,
    };
    return evaluateTransportRules(rules, message);
  }

  private handleAcceptedMessage(delivered: SmtpAcceptedMessage, connectorName: string): void {
    const outcome = this.evaluateForTransportRules(delivered);
    if (outcome.reject) return;
    const subject = delivered.message.headers.get('Subject') ?? '';
    const recipients = outcome.redirectTo ? [outcome.redirectTo] : delivered.envelope.to;
    const tracking = this.trackedMessage(delivered, connectorName, outcome.finalBody.length);
    tracking?.received(delivered.envelope.to);
    if (tracking) this.trackedByRaw.set(outcome.finalBody, tracking);
    for (const recipient of [...recipients, ...outcome.blindCopyTo]) {
      const resolved = this.resolveRecipientAddress(recipient);
      const isGroup = resolved !== null && !!this.getDistributionGroupStore()?.getByAddress(resolved);
      const results = this.deliverToRecipient(recipient, delivered.envelope.from, subject, outcome.finalBody, simulationNowMs());
      if (isGroup && resolved !== null) {
        tracking?.expanded(resolved, results.flatMap(r => r.address === undefined ? [] : [r.address]));
        for (const result of results) {
          if (result.address === undefined) continue;
          if (result.delivered) tracking?.delivered(result.address);
          else this.failDelivery(outcome.finalBody, delivered.envelope.from, result.address,
            result.reason === 'quota-exceeded' ? 'The recipient mailbox is full' : 'The recipient address was not found',
            result.reason === 'quota-exceeded' ? 'STOREDRIVER' : 'RESOLVER', result.reason === 'quota-exceeded' ? '5.2.2' : '5.1.1');
        }
        continue;
      }
      const external = this.isExternalAddress(recipient);
      if (results.length === 1 && results[0].delivered && !external) tracking?.delivered(recipient);
      if (results.length === 1 && !results[0].delivered) {
        const quota = results[0].reason === 'quota-exceeded';
        this.failDelivery(outcome.finalBody, delivered.envelope.from, recipient,
          quota ? 'The recipient mailbox is full' : 'The recipient address was not found', quota ? 'STOREDRIVER' : 'RESOLVER', quota ? '5.2.2' : '5.1.1');
      }
    }
    this.recordDagChanges();
  }

  private failDelivery(rawMessage: string, envelopeFrom: string, recipient: string, reason: string, source: TrackingSource, status: string): void {
    const tracking = this.trackedByRaw.get(rawMessage);
    const dsn = buildDsnForFailedDelivery(envelopeFrom, recipient, reason, { notify: [] }, rawMessage.split(/\r?\n\r?\n/)[0], this.getBus(), status);
    const dsnMessageId = dsn && tracking ? tracking.newMessageId() : '';
    tracking?.failed(recipient, source, dsnMessageId);
    if (!dsn) return;
    const stamped = `Message-ID: ${dsnMessageId}\r\nFrom: postmaster@${this.directoryStore?.dnsName ?? this.getHostname()}\r\nTo: ${dsn.envelopeTo}\r\n${dsn.message}`;
    tracking?.dsn(dsn.envelopeTo, dsnMessageId, stamped.length);
    const results = this.deliverToRecipient(dsn.envelopeTo, '', 'Delivery Status Notification (Failure)', stamped, simulationNowMs());
    if (results.length === 1 && results[0].delivered && !this.isExternalAddress(dsn.envelopeTo)) tracking?.dsnDelivered(dsn.envelopeTo, dsnMessageId, stamped.length);
  }

  private trackingFileSink(): TrackingFileSink {
    const fs = () => this.getFileSystem();
    return {
      list: (directory) => fs().listDirectory(directory).map(entry => entry.name),
      size: (path) => {
        const file = fs().readFile(path);
        return file.ok ? (file.content ?? '').length : null;
      },
      append: (path, text) => { fs().appendFile(path, text); },
      create: (path, text) => { fs().createFile(path, text); },
      remove: (path) => { fs().deleteFile(path); },
      ensureDirectory: (directory) => { fs().mkdirp(directory); },
    };
  }

  getMessageTrackingLog(): MessageTrackingLog | null { return this.messageTracking; }

  queryMessageTracking(filter: TrackingFilter): TrackingEntry[] { return this.messageTracking?.query(filter) ?? []; }

  private trackedMessage(delivered: SmtpAcceptedMessage, connectorName: string, totalBytes: number): TrackedMessage | null {
    const log = this.messageTracking;
    if (!log) return null;
    const host = this.getHostname();
    const domain = this.directoryStore?.dnsName ?? '';
    const sender = delivered.envelope.from;
    const internalId = String(log.newInternalMessageId());
    const networkId = Number(internalId).toString(16).padStart(32, '0');
    const messageId = delivered.message.headers.get('Message-ID') ?? delivered.message.headers.get('Message-Id') ?? `<${networkId}@${host}${domain ? `.${domain}` : ''}>`;
    const serverIp = this.getPorts().map(port => port.getIPAddress()?.toString()).find((address): address is string => !!address) ?? '';
    const subject = delivered.message.headers.get('Subject') ?? '';
    const directionality = domainOf(sender).toLowerCase() === domain.toLowerCase() ? 'Originating' : 'Incoming';
    const base = {
      clientIp: delivered.clientIp, clientHostname: '', serverIp, serverHostname: host, connectorId: `${host}\\${connectorName}`,
      internalMessageId: internalId, messageId, networkMessageId: networkId, totalBytes, relatedRecipientAddress: '', reference: '',
      messageSubject: subject, sender, returnPath: sender, messageInfo: '', directionality, originalClientIp: '', originalServerIp: '', customData: '',
      transportTrafficType: 'Email',
    };
    const record = (fields: Partial<TrackingEntry> & Pick<TrackingEntry, 'source' | 'eventId' | 'recipients'>): void => log.record({
      ...base, timestamp: simulationNowMs(), sourceContext: '', recipientStatus: [], ...fields,
    });
    return {
      newMessageId: () => {
        const id = Number(log.newInternalMessageId()).toString(16).padStart(32, '0');
        return `<${id}@${host}${domain ? `.${domain}` : ''}>`;
      },
      sent: (to: string) => record({ source: 'SMTP', eventId: 'SEND', recipients: [to] }),
      deferred: (to: string, detail: string, source: TrackingSource) => record({ source, eventId: 'DEFER', recipients: [to], recipientStatus: detail ? [detail] : [] }),
      expanded: (group: string, members: readonly string[]) => record({
        source: 'RESOLVER', eventId: 'EXPAND', recipients: [group], relatedRecipientAddress: members.join(';'), reference: members.join(';'),
      }),
      failed: (to: string, source: TrackingSource, dsnMessageId: string) => record({ source, eventId: 'FAIL', recipients: [to], reference: dsnMessageId }),
      dsn: (to: string, dsnMessageId: string, bytes: number) => record({
        source: 'DSN', eventId: 'DSN', recipients: [to], messageId: dsnMessageId, internalMessageId: String(log.newInternalMessageId()), totalBytes: bytes,
        returnPath: '<>', sender: `postmaster@${domain || host}`, reference: messageId, messageSubject: 'Delivery Status Notification (Failure)',
      }),
      dsnDelivered: (to: string, dsnMessageId: string, bytes: number) => record({
        source: 'STOREDRIVER', eventId: 'DELIVER', recipients: [to], messageId: dsnMessageId, totalBytes: bytes, returnPath: '<>',
        sender: `postmaster@${domain || host}`, reference: messageId, messageSubject: 'Delivery Status Notification (Failure)',
      }),
      received: (to: readonly string[]) => log.record({
        ...base, timestamp: simulationNowMs(), sourceContext: '', source: 'SMTP', eventId: 'RECEIVE', recipients: to, recipientStatus: to.map(() => '250 2.1.5 Recipient OK'),
      }),
      delivered: (to: string) => log.record({
        ...base, timestamp: simulationNowMs(), sourceContext: '', source: 'STOREDRIVER', eventId: 'DELIVER', recipients: [to], recipientStatus: [],
      }),
    };
  }

  /**
   * `New-DatabaseAvailabilityGroup`/`Add-DatabaseAvailabilityGroupServer`/
   * `Add-MailboxDatabaseCopy`/`Update-MailboxDatabaseCopy`/`Get-
   * MailboxDatabaseCopyStatus` (docs/PRD-Exchange.md §2.1 P11) —
   * explicitly-triggered replication, the same design choice already made
   * for AD (`PRD-Repadmin.md §0.2`, no continuous log shipping). Every
   * accepted delivery advances every DAG's change generation
   * (`recordDagChanges()` above); `Update-MailboxDatabaseCopy` is the only
   * thing that catches a copy back up.
   */
  private getDagRegistry(): Map<string, DatabaseAvailabilityGroup> | null {
    if (this.exchangeOrgName === null) return null;
    return getExchangeOrganization(this.exchangeOrgName)?.databaseAvailabilityGroups ?? null;
  }

  private recordDagChanges(): void {
    const registry = this.getDagRegistry();
    if (!registry) return;
    for (const dag of registry.values()) dag.recordChange();
  }

  newDatabaseAvailabilityGroup(name: string): AdDsOpResult {
    const registry = this.getDagRegistry();
    if (!registry) return { ok: false, message: 'New-DatabaseAvailabilityGroup : Exchange Server has not been installed on this computer.' };
    if (registry.has(name.toLowerCase())) return { ok: false, message: `New-DatabaseAvailabilityGroup : A DAG named '${name}' already exists.` };
    registry.set(name.toLowerCase(), new DatabaseAvailabilityGroup(name));
    return { ok: true, message: '' };
  }

  getDatabaseAvailabilityGroup(name: string): DatabaseAvailabilityGroup | null {
    return this.getDagRegistry()?.get(name.toLowerCase()) ?? null;
  }

  addDatabaseAvailabilityGroupServer(dagName: string, server: string): AdDsOpResult {
    const dag = this.getDatabaseAvailabilityGroup(dagName);
    if (!dag) return { ok: false, message: `Add-DatabaseAvailabilityGroupServer : The operation couldn't be performed because object '${dagName}' couldn't be found.` };
    return dag.addServer(server);
  }

  addMailboxDatabaseCopy(dagName: string, database: string, server: string): AdDsOpResult {
    const dag = this.getDatabaseAvailabilityGroup(dagName);
    if (!dag) return { ok: false, message: `Add-MailboxDatabaseCopy : The operation couldn't be performed because object '${dagName}' couldn't be found.` };
    return dag.addDatabaseCopy(database, server, simulationNowMs());
  }

  updateMailboxDatabaseCopy(dagName: string, database: string, server: string): AdDsOpResult {
    const dag = this.getDatabaseAvailabilityGroup(dagName);
    if (!dag) return { ok: false, message: `Update-MailboxDatabaseCopy : The operation couldn't be performed because object '${dagName}' couldn't be found.` };
    return dag.updateCopy(database, server, simulationNowMs());
  }

  getMailboxDatabaseCopyStatus(dagName: string, database?: string): MailboxDatabaseCopy[] {
    return this.getDatabaseAvailabilityGroup(dagName)?.listCopyStatuses(database) ?? [];
  }

  /**
   * `Test-ServiceHealth` (docs/PRD-Exchange.md §2.1 P12) — reuses
   * `WindowsServiceManager` (§ grounding), not a second service registry:
   * reports every service any Exchange role could own, `expected: true`
   * only for roles this server actually installed (§ P1's `roles` set),
   * so a service stopped outside its owning role's scope is distinguished
   * from a genuinely-down expected service.
   */
  testServiceHealth(): ServiceHealthCheck[] {
    const installedRoles = this.getExchangeServer()?.roles ?? new Set<string>();
    const manager = this.getServiceManager();
    const results: ServiceHealthCheck[] = [];
    for (const [role, services] of Object.entries(EXCHANGE_ROLE_SERVICES)) {
      const expected = installedRoles.has(role);
      for (const serviceName of services) {
        const status = manager.getService(serviceName)?.state === 'Running' ? 'Running' : 'Stopped';
        results.push({ serviceName, status, expected });
      }
    }
    return results;
  }

  /**
   * `Test-Mailflow` (docs/PRD-Exchange.md §2.1 P12) — a real delivery
   * through `deliverToRecipient()` (§ P2-P4), never a `success: true`
   * façade: an existing-but-quota-exceeded or missing/disabled target
   * mailbox fails for real, with the actual reason the pipeline reported.
   */
  testMailflow(fromIdentity: string, toIdentity: string): MailflowTestResult {
    const store = this.getMailboxStore();
    if (!store) {
      return { success: false, fromMailbox: fromIdentity, toMailbox: toIdentity, latencyMs: 0, failureReason: 'Exchange Server has not been installed on this computer.' };
    }
    const fromMailbox = store.get(fromIdentity);
    const toMailbox = store.get(toIdentity);
    if (!fromMailbox || !toMailbox) {
      return {
        success: false, fromMailbox: fromMailbox?.primarySmtpAddress ?? fromIdentity, toMailbox: toMailbox?.primarySmtpAddress ?? toIdentity,
        latencyMs: 0, failureReason: 'One or both mailboxes could not be found.',
      };
    }
    const start = simulationNowMs();
    const results = this.deliverToRecipient(
      toMailbox.primarySmtpAddress, fromMailbox.primarySmtpAddress, 'Test-Mailflow',
      'Subject: Test-Mailflow\r\n\r\nThis is a mail flow test message.', simulationNowMs(),
    );
    const latencyMs = simulationNowMs() - start;
    if (!results.some((r) => r.delivered)) {
      const failureReason = results[0]?.reason === 'quota-exceeded' ? 'Recipient mailbox quota exceeded.' : 'Recipient mailbox unavailable.';
      return { success: false, fromMailbox: fromMailbox.primarySmtpAddress, toMailbox: toMailbox.primarySmtpAddress, latencyMs, failureReason };
    }
    return { success: true, fromMailbox: fromMailbox.primarySmtpAddress, toMailbox: toMailbox.primarySmtpAddress, latencyMs };
  }

  /**
   * `New-ADDomain -NewDomainName ... -ParentDomainName ...`
   * (PRD-Windows-Server-Advanced.md §5 P8): creates a new *child* domain
   * of an existing forest — a genuinely separate `DirectoryStore` (its
   * own Users/Computers/default groups, its own domain root), but wired
   * to the SAME `SchemaValidator` instance as the parent's forest so a
   * schema change made through either domain is enforced in both — see
   * `forest/Forest.ts`'s header comment for why this is shared by
   * reference rather than replicated as a separate NC.
   */
  newADDomain(
    newDomainDnsName: string, netbiosName: string | undefined, parentDomainName: string, parentDcAddress: string,
    credentialUser: string, credentialPassword: string, safeModeAdminPassword: string,
    opts: { installDns?: boolean } = {},
  ): AdDsOpResult {
    if (!this.roleManager.isInstalled('AD-Domain-Services')) {
      return { ok: false, message: 'New-ADDomain : The Active Directory Domain Services role is not installed on this computer.' };
    }
    if (this.directoryStore) {
      return { ok: false, message: 'New-ADDomain : This computer is already configured as a domain controller.' };
    }

    const conn = dialLdap(this.getTcpStack(), parentDcAddress);
    if (!conn.ok || !conn.client) {
      return { ok: false, message: 'New-ADDomain : The specified domain either does not exist or could not be contacted.' };
    }
    const bind = conn.client.bind(credentialUser, credentialPassword);
    conn.client.unbind();
    if (!bind.ok) {
      return { ok: false, message: 'New-ADDomain : Logon failure: unknown user name or bad password.' };
    }

    const netbios = netbiosName ?? newDomainDnsName.split('.')[0].toUpperCase();
    return this.provisionChildDomain({
      kind: 'childDomain', domainName: newDomainDnsName, netbiosName: netbios, parentDomainName,
      safeModeAdminPassword, installDns: opts.installDns,
    });
  }

  private provisionChildDomain(promotion: ChildDomainPromotion): AdDsOpResult {
    const { domainName: newDomainDnsName, netbiosName: netbios, parentDomainName, safeModeAdminPassword } = promotion;
    const administratorPassword = promotion.administratorPassword ?? this.firstDomainAdministratorPassword(safeModeAdminPassword);
    const join = joinForestAsChildDomain(parentDomainName, newDomainDnsName, netbios);
    if (!join.ok) {
      return { ok: false, message: `New-ADDomain : ${join.message}` };
    }

    this.directoryStore = new DirectoryStore(newDomainDnsName, netbios, administratorPassword, {
      sharedSchemaValidator: join.schemaValidator, now: () => this.directoryDate(), invocationId: promotion.invocationId,
    });
    this.getUserManager().trustDomainGroups(netbios);
    this.directoryPromotion = { ...promotion, administratorPassword, invocationId: this.directoryStore.getInvocationId(), promotedAt: promotion.promotedAt ?? this.directoryDate().getTime() };
    this.directoryStore.promoteDomainController(this.getHostname(), safeModeAdminPassword);
    this.linkRidMaster(this.directoryStore);
    this.directoryStore.ensureKrbtgtPrincipal(randomSecret());
    this.directoryStore.newSite(DEFAULT_SITE_NAME);
    this.directoryStore.ensureDefaultSiteLink();
    this.registerDirectoryAgent(this.directoryStore, DEFAULT_SITE_NAME, promotion);
    this.directoryStore.initializeDomainFsmoRoles(this.getHostname());
    this.provisionSysvol(newDomainDnsName);
    this.registerDcServices();
    this.armChangeNotificationReplication();
    if (promotion.installDns !== false) this.roleManager.install('DNS');
    this.provisionDomainDnsZone(newDomainDnsName);
    this.provisionDefaultDomainPolicy();
    this.logDirectoryServiceStartup();
    return { ok: true, message: '' };
  }

  /** `Get-ADForest` — the forest this domain belongs to, or null if this server isn't a DC. */
  getForest(): Forest | null {
    if (!this.directoryStore) return null;
    return getForestForDomain(this.directoryStore.dnsName);
  }

  /**
   * `Move-ADDirectoryServerOperationMasterRole`. `targetHostname` may be short or FQDN; roles
   * are matched case-insensitively against the 5 real FSMO role names.
   */
  moveOperationMasterRole(targetHostname: string, roles: string[], force: boolean): AdDsOpResult {
    if (!this.directoryStore) {
      return { ok: false, message: 'Move-ADDirectoryServerOperationMasterRole : This computer is not a domain controller.' };
    }
    const target = targetHostname.split('.')[0];
    for (const role of roles) {
      const named = fsmoRoleNamed(role);
      if (named === null) return { ok: false, message: `Move-ADDirectoryServerOperationMasterRole : "${role}" is not a valid operation master role.` };
      const isHolderReached = this.pullFromRoleHolder(named);
      if (!isHolderReached && !force) {
        return { ok: false, message: `Move-ADDirectoryServerOperationMasterRole : ${ROLE_HOLDER_UNREACHABLE}` };
      }
      const formerHolder = operationMasterRoleHolder(this.directoryStore, named);
      assignOperationMasterRole(this.directoryStore, named, target);
      if (isHolderReached) this.informFormerRoleHolder(formerHolder);
    }
    return { ok: true, message: '' };
  }

  /**
   * `New-ADTrust`/`netdom trust` (PRD-Windows-Server-Advanced.md §5 P9):
   * establishes a simple trust with the domain reached at
   * `remoteDcAddress` — a real LDAP dial+bind verifies reachability/
   * credentials (mirrors `New-ADDomain`), then a freshly generated
   * interrealm key is recorded locally and pushed, direction-flipped, to
   * the remote domain's own directory via a real LDAP `AddRequest`.
   * Unlike the forest's shared `SchemaValidator` (§5 P8), a trust spans
   * two genuinely independent directories, so there is no single object
   * to share by reference — see `TrustRelationship.ts`'s header comment.
   */
  newADTrust(
    remoteRealm: string, remoteDcAddress: string, direction: TrustDirection, transitive: boolean,
    credentialUser: string, credentialPassword: string,
  ): AdDsOpResult {
    if (!this.directoryStore) {
      return { ok: false, message: 'New-ADTrust : This computer is not configured as a domain controller.' };
    }
    const localRealm = this.directoryStore.getRealm();
    if (remoteRealm.toUpperCase() === localRealm.toUpperCase()) {
      return { ok: false, message: 'New-ADTrust : A trust cannot be created between a domain and itself.' };
    }

    const conn = dialLdap(this.getTcpStack(), remoteDcAddress);
    if (!conn.ok || !conn.client) {
      return { ok: false, message: 'New-ADTrust : The specified domain either does not exist or could not be contacted.' };
    }
    const bind = conn.client.bind(credentialUser, credentialPassword);
    if (!bind.ok) {
      conn.client.unbind();
      return { ok: false, message: 'New-ADTrust : Logon failure: unknown user name or bad password.' };
    }

    const remoteRootDn = remoteRealm.split('.').map(p => `DC=${p}`).join(',');
    // Real cross-realm Kerberos referral auditing (4769's TargetDomainName,
    // PRD trust-relationships gap 2) needs the remote domain's NetBIOS
    // name — discovered here over the LDAP connection already open for
    // this trust, reading its real `crossRef` object (§1.3 grounding,
    // `DirectoryStore.seedDefaults`) rather than fabricating one.
    const crossRefSearch = conn.client.search(
      `CN=Partitions,CN=Configuration,${remoteRootDn}`, 'sub',
      { kind: 'and', filters: [{ kind: 'equalityMatch', attr: 'objectClass', value: 'crossRef' }, { kind: 'equalityMatch', attr: 'dnsRoot', value: remoteRealm }] }, ['nETBIOSName'],
    );
    const remoteNetbiosName = crossRefSearch.entries[0]?.attributes
      .find(a => a.type.toLowerCase() === 'netbiosname')?.values[0];

    const interrealmSecret = randomSecret();
    const localAdd = this.directoryStore.addTrust(remoteRealm, direction, transitive, interrealmSecret, remoteNetbiosName);
    if (!localAdd.ok) {
      conn.client.unbind();
      return { ok: false, message: `New-ADTrust : ${localAdd.message}` };
    }

    const remoteTrustDn = `CN=${localRealm},CN=System,${remoteRootDn}`;
    const push = conn.client.add(remoteTrustDn, [
      { type: 'objectClass', values: ['top', 'trustedDomain'] },
      { type: 'cn', values: [localRealm] },
      { type: 'trustPartner', values: [localRealm] },
      { type: 'trustDirection', values: [mirroredDirection(direction)] },
      { type: 'trustAttributes', values: [transitive ? 'transitive' : 'nonTransitive'] },
      { type: 'trustAuthIncoming', values: [interrealmSecret] },
    ]);
    conn.client.unbind();
    if (!push.ok) {
      return { ok: false, message: `New-ADTrust : ${ldapFailureText(push.result, 'failed to establish the remote side of the trust')}` };
    }
    return { ok: true, message: '' };
  }

  /** `Get-ADTrust` — null if no trust with `remoteRealm` exists (or this server isn't a DC). */
  getTrust(remoteRealm: string): TrustRecord | null {
    return this.directoryStore?.getTrust(remoteRealm) ?? null;
  }

  listTrusts(): TrustInfo[] {
    return this.directoryStore?.listTrusts() ?? [];
  }

  /**
   * `netdom trust /Remove` (docs/PRD-Netdom.md §2.1 P9) — the symmetric
   * inverse of `newADTrust()`: removes the local trust record always;
   * when a remote DC address/credential is supplied and reachable, also
   * deletes the mirrored object on the remote side (a real `DelRequest`,
   * same wire shape `newADTrust`'s `AddRequest` uses). Unreachable/no
   * credential given still removes locally rather than silently no-op —
   * documented, not a full two-phase-commit guarantee.
   */
  removeADTrust(remoteRealm: string, remoteDcAddress?: string, credentialUser?: string, credentialPassword?: string): AdDsOpResult {
    if (!this.directoryStore) {
      return { ok: false, message: 'netdom trust : This computer is not configured as a domain controller.' };
    }
    const localRealm = this.directoryStore.getRealm();
    const localRemove = this.directoryStore.removeTrust(remoteRealm);
    if (!localRemove.ok) return { ok: false, message: `netdom trust : ${localRemove.message}` };
    if (remoteDcAddress && credentialUser !== undefined && credentialPassword !== undefined) {
      const conn = dialLdap(this.getTcpStack(), remoteDcAddress);
      if (conn.ok && conn.client) {
        const bind = conn.client.bind(credentialUser, credentialPassword);
        if (bind.ok) {
          const remoteRootDn = remoteRealm.split('.').map(p => `DC=${p}`).join(',');
          conn.client.delete(`CN=${localRealm},CN=System,${remoteRootDn}`);
        }
        conn.client.unbind();
      }
    }
    return { ok: true, message: '' };
  }

  /**
   * `netdom trust /Reset` (docs/PRD-Netdom.md §2.1 P9) — regenerates the
   * trust's interrealm key locally, and (same reachability caveat as
   * `removeADTrust`) pushes the new key to the remote side's mirrored
   * object too, matching the push `newADTrust()` does at creation time.
   */
  resetADTrust(remoteRealm: string, remoteDcAddress?: string, credentialUser?: string, credentialPassword?: string): AdDsOpResult {
    if (!this.directoryStore) {
      return { ok: false, message: 'netdom trust : This computer is not configured as a domain controller.' };
    }
    const localRealm = this.directoryStore.getRealm();
    const newSecret = randomSecret();
    const localReset = this.directoryStore.resetTrustSecret(remoteRealm, newSecret);
    if (!localReset.ok) return { ok: false, message: `netdom trust : ${localReset.message}` };
    if (remoteDcAddress && credentialUser !== undefined && credentialPassword !== undefined) {
      const conn = dialLdap(this.getTcpStack(), remoteDcAddress);
      if (conn.ok && conn.client) {
        const bind = conn.client.bind(credentialUser, credentialPassword);
        if (bind.ok) {
          const remoteRootDn = remoteRealm.split('.').map(p => `DC=${p}`).join(',');
          conn.client.modify(`CN=${localRealm},CN=System,${remoteRootDn}`, [
            { operation: 'replace', modification: { type: 'trustAuthIncoming', values: [newSecret] } },
          ]);
        }
        conn.client.unbind();
      }
    }
    return { ok: true, message: '' };
  }

  /**
   * `Install-ADDSDomainController` (PRD-Windows-Server-Advanced.md §5 P5)
   * — promotes this server as an *additional* DC of a domain that
   * already exists elsewhere, reached at `sourceDcAddress`. Real DCPromo
   * order: verify the domain is reachable and the credential is valid
   * (a real LDAP bind — the same wire dialogue `Add-Computer` uses),
   * then create an empty local `DirectoryStore` and perform one full
   * replication pull from the source DC (§5 P4) *before* adding this
   * server's own computer account, since that account's parent OU only
   * exists once the sync has populated it.
   */
  installADDSDomainController(
    domainName: string, netbiosName: string | undefined, sourceDcAddress: string,
    credentialUser: string, credentialPassword: string, safeModeAdminPassword: string,
    opts: { installDns?: boolean; siteName?: string; globalCatalog?: boolean } = {},
  ): AdDsOpResult {
    if (!this.roleManager.isInstalled('AD-Domain-Services')) {
      return { ok: false, message: 'Install-ADDSDomainController : The Active Directory Domain Services role is not installed on this computer.' };
    }
    if (this.directoryStore) {
      return { ok: false, message: 'Install-ADDSDomainController : This computer is already configured as a domain controller.' };
    }

    const located = sourceDcAddress || this.locateDomainControllerFor(domainName).located?.address.toString();
    if (!located) {
      return { ok: false, message: 'Install-ADDSDomainController : The specified domain either does not exist or could not be contacted.' };
    }
    sourceDcAddress = located;

    const conn = dialLdap(this.getTcpStack(), sourceDcAddress);
    if (!conn.ok || !conn.client) {
      return { ok: false, message: 'Install-ADDSDomainController : The specified domain either does not exist or could not be contacted.' };
    }
    const bind = conn.client.bind(credentialUser, credentialPassword);
    conn.client.unbind();
    if (!bind.ok) {
      return { ok: false, message: 'Install-ADDSDomainController : Logon failure: unknown user name or bad password.' };
    }

    const netbios = netbiosName ?? domainName.split('.')[0].toUpperCase();
    const promotion: ReplicaPromotion = {
      kind: 'replica', domainName, netbiosName: netbios, sourceDcAddress, safeModeAdminPassword, installDns: opts.installDns,
      ...(opts.siteName ? { siteName: opts.siteName } : {}), ...(opts.globalCatalog === false ? { globalCatalog: false } : {}),
    };
    const store = this.newReplicaStore(promotion);
    const sync = pullReplication(this.getTcpStack(), sourceDcAddress, store);
    if (!sync.ok) {
      this.recordReplicationCycle(sourceDcAddress, sync, store, 'intra-site');
      return { ok: false, message: `Install-ADDSDomainController : Initial synchronization with ${sourceDcAddress} failed: ${sync.error}` };
    }
    if (opts.siteName && !store.getSite(opts.siteName)) {
      return { ok: false, message: `Install-ADDSDomainController : Cannot find an object with identity: '${opts.siteName}'.` };
    }
    const promote = store.promoteDomainController(this.getHostname(), safeModeAdminPassword);
    if (!promote.ok) {
      return { ok: false, message: `Install-ADDSDomainController : ${promote.message}` };
    }
    const completed = this.completeReplicaPromotion(store, promotion);
    this.recordReplicationCycle(sourceDcAddress, sync, store, this.siteRelationTo(store, sourceDcAddress));
    /**
     * Real DCPromo urgently replicates the new DC's own computer object
     * back out (a critical-object push, distinct from the initial sync
     * above) so the rest of the domain learns about it immediately rather
     * than waiting for the source DC's next scheduled cycle. Best-effort:
     * a source DC that doesn't support the push notification (unlikely —
     * this simulator's DCs all do) just stays unaware until it next pulls.
     */
    notifySyncNow(this.getTcpStack(), sourceDcAddress);
    return completed;
  }

  private linkRidMaster(store: DirectoryStore, partnerAddress: string | null = null): void {
    const record = (eventId: RidPoolEventId): void => {
      const { type, message } = RID_POOL_EVENTS[eventId];
      this.eventLog.writeEventLog('System', RID_POOL_EVENT_SOURCE, eventId, type, message);
    };
    store.connectRidMaster({
      requestPool: (master, request) => {
        record(16647);
        const address = this.addressOfController(store, master) ?? partnerAddress;
        const pool = address === null ? null : requestRidPool(this.getTcpStack(), address, request);
        if (pool !== null) record(16648);
        return pool;
      },
      poolExhausted: () => record(16645),
    });
  }

  private newReplicaStore(promotion: ReplicaPromotion): DirectoryStore {
    const store = new DirectoryStore(promotion.domainName, promotion.netbiosName, promotion.safeModeAdminPassword, {
      skipSeed: true,
      sharedSchemaValidator: getSchemaValidatorForDomain(promotion.domainName) ?? undefined,
      now: () => this.directoryDate(),
      invocationId: promotion.invocationId,
    });
    this.linkRidMaster(store, promotion.sourceDcAddress);
    return store;
  }

  private completeReplicaPromotion(store: DirectoryStore, promotion: ReplicaPromotion): AdDsOpResult {
    const { domainName } = promotion;
    /**
     * Real DCPromo places a new replica DC in whichever site's subnet
     * matches its own IP (already known from the source DC's replicated
     * Sites/Subnets, just pulled above) — falling back to
     * `Default-First-Site-Name` when no subnet matches yet, exactly like
     * a brand-new forest's first DC. `Move-ADDirectoryServer` exists for
     * an admin to correct this afterwards (§forest/sites.ts header).
     */
    const iface = this.getInterfaces().find(p => p.getIPAddress() !== null);
    const ownIp = iface?.getIPAddress()?.toString() ?? null;
    // Default-First-Site-Name always already exists at this point — replicated in above from the source DC, which created it at its own promotion.
    const initialSite = promotion.siteName ?? (ownIp ? store.siteForIp(ownIp) : null) ?? DEFAULT_SITE_NAME;
    this.registerDirectoryAgent(store, initialSite, promotion);
    this.directoryPromotion = { ...promotion, invocationId: store.getInvocationId(), promotedAt: promotion.promotedAt ?? this.directoryDate().getTime() };
    this.directoryStore = store;
    this.getUserManager().trustDomainGroups(store.netbiosName);
    this.provisionSysvol(domainName);
    this.registerDcServices();
    this.armChangeNotificationReplication();
    if (promotion.installDns !== false) this.roleManager.install('DNS');
    this.provisionDomainDnsZone(domainName);
    this.logDirectoryServiceStartup();
    this.auditPolicy.seedDefaults('domain-controller');
    this.userRights.grantDomainControllerRights();
    return { ok: true, message: '' };
  }

  /**
   * Real DC promotion auto-creates "Default Domain Policy", linked to
   * the domain root, carrying the domain's password/lockout policy
   * (PRD §5 P10) — applied to members via `gpupdate /force` in place of
   * their local `WindowsAccountsPolicy`. Values mirror real Windows
   * Server's fresh-forest defaults.
   */
  private provisionDefaultDomainPolicy(): void {
    const store = this.getDirectoryStore()!;
    store.newGpo('Default Domain Policy');
    store.setGpoSettings('Default Domain Policy', {
      accountPolicy: {
        minPasswordLength: 7, passwordHistoryLength: 24,
        maxPasswordAge: 42, minPasswordAge: 1,
        lockoutThreshold: 0, lockoutDurationMinutes: 30, lockoutWindowMinutes: 30,
        complexityEnabled: true, reversibleEncryptionEnabled: false,
      },
    });
    store.newGPLink('Default Domain Policy', store.getDomainDn());
    store.newGpo(DEFAULT_DOMAIN_CONTROLLERS_POLICY);
    store.newGPLink(DEFAULT_DOMAIN_CONTROLLERS_POLICY, `OU=Domain Controllers,${store.getDomainDn()}`);
  }

  /**
   * Real DC promotion creates the domain's DNS zone with the DC locator
   * SRV records and the DC's own A record (PRD §5 P7) — only when the DNS
   * Server role is already installed on this server (AD-integrated DNS is
   * the common real-world setup, but DNS remains a separate, optional
   * role here; if absent, promotion still succeeds without a zone).
   */
  private provisionDomainDnsZone(domainName: string): void {
    const dns = this.getDnsServerRole();
    if (!dns) return;
    if (dns.getZone(domainName)) return;
    dns.addPrimaryZone(domainName, { dsIntegrated: true });
    const hostname = this.getHostname();
    const iface = this.getInterfaces().find(p => p.getIPAddress() !== null);
    const ownIp = iface?.getIPAddress() ?? null;
    const dcTarget = `${hostname}.${domainName}`;
    this.registerDcLocatorRecords();
    dns.onZoneChanged = (zoneName) => this.projectDomainZoneToDirectory(zoneName);
    const mask = iface?.getSubnetMask() ?? null;
    if (ownIp && mask) {
      const octets = ownIp.getOctets();
      const networkOctets = Math.floor(mask.toCIDR() / 8);
      if (networkOctets > 0 && networkOctets < 4) {
        const networkId = `${octets.slice(0, networkOctets).join('.')}/${networkOctets * 8}`;
        const existing = dns.reverseZoneFor(ownIp.toString());
        const reverseZone = existing ?? (dns.addPrimaryZone('', { networkId, dsIntegrated: true }).ok ? dns.reverseZoneFor(ownIp.toString()) : null);
        if (reverseZone && !existing) dns.addPtrRecord(reverseZone, octets.slice(networkOctets).join('.'), dcTarget);
      }
    }
    dns.sealProvisionedRecords();
  }

  /**
   * A DC's locator records (host A, apex A, `_ldap`/`_kerberos` SRV, per site) are written for EVERY domain controller the replicated directory
   * knows, not only this one: in real AD the DS-integrated zone replicates with the directory, so each DC resolves and locates the others. The
   * directory is the source of truth (computer object, `ipAddress`, `site`), the zone is its projection, and the call is idempotent.
   */
  protected registerDcLocatorRecords(): void {
    const dns = this.getDnsServerRole();
    const store = this.getDirectoryStore();
    if (!dns || !store) return;
    const domainName = store.dnsName;
    if (!dns.getZone(domainName)) return;
    const present = (name: string, type: string, match: (data: Record<string, string | number>) => boolean): boolean =>
      (dns.getRecords(domainName, name, type) ?? []).some((record) => match(record.data));
    const known = new Set<string>();
    for (const computer of store.listComputerAddresses()) {
      const host = computer.name.toLowerCase();
      if (store.listDomainControllers().some((dc) => dc.name.toLowerCase() === host)) continue;
      known.add(host);
      this.hostsInDirectory.add(host);
      if (!present(host, 'A', (data) => Object.values(data).includes(computer.ipAddress))) dns.applyDynamicARecord(domainName, `${host}.${domainName}`, computer.ipAddress);
    }
    for (const host of [...this.hostsInDirectory]) {
      if (known.has(host)) continue;
      this.hostsInDirectory.delete(host);
      dns.removeDynamicRecord(domainName, `${host}.${domainName}`, 'A');
    }
    for (const dc of store.listDomainControllers()) {
      const ip = store.ipForDc(dc.name);
      if (ip === null) continue;
      const host = dc.name.toLowerCase();
      for (const name of [host, '@']) {
        if (!present(name, 'A', (data) => Object.values(data).includes(ip))) dns.addARecord(domainName, name, ip);
      }
      const target = `${dc.name}.${domainName}`;
      const site = store.siteForDc(dc.name);
      const owners = ['_ldap._tcp.dc._msdcs', '_kerberos._tcp.dc._msdcs',
        ...(site ? [`_ldap._tcp.${site}._sites.dc._msdcs`, `_kerberos._tcp.${site}._sites.dc._msdcs`] : [])];
      for (const owner of owners) {
        if (present(owner, 'SRV', (data) => String(data.target ?? '').toLowerCase() === target.toLowerCase())) continue;
        dns.addSrvRecord(domainName, owner, { priority: 0, weight: 100, port: owner.startsWith('_ldap') ? 389 : 88, target });
      }
    }
  }

  private projectDomainZoneToDirectory(zoneName: string): void {
    const dns = this.getDnsServerRole();
    const store = this.getDirectoryStore();
    if (!dns || !store || zoneName.replace(/\.$/, '').toLowerCase() !== store.dnsName.toLowerCase()) return;
    const present = new Set<string>();
    for (const record of dns.getRecords(store.dnsName, undefined, 'A') ?? []) {
      const label = record.name.replace(/\.$/, '').toLowerCase().replace(`.${store.dnsName.toLowerCase()}`, '');
      const address = Object.values(record.data).find((value) => typeof value === 'string' && /^\d+\.\d+\.\d+\.\d+$/.test(value));
      if (label === store.dnsName.toLowerCase() || label === '@' || typeof address !== 'string') continue;
      present.add(label);
      if (store.setComputerAddress(label, address) || store.listComputerAddresses().some((c) => c.name.toLowerCase() === label)) this.hostsInDirectory.add(label);
    }
    for (const label of [...this.hostsInDirectory]) {
      if (present.has(label)) continue;
      store.clearComputerAddress(label);
      this.hostsInDirectory.delete(label);
    }
  }

  private readonly hostsInDirectory = new Set<string>();

  protected override onDirectoryReplicated(fromPartner: string): void {
    this.registerDcLocatorRecords();
    this.changeNotifier?.changed(fromPartner);
  }

  /** Real DC promotion registers `NTDS`/`Netlogon`/`Kdc`/`ADWS` with the SCM (PRD §5 P6) — `dcdiag`/`nltest` read their state. */
  private armChangeNotificationReplication(): void {
    const store = this.directoryStore;
    if (store === null) return;
    this.changeNotificationOff?.();
    this.changeNotifier?.stop();
    const notifier = new ChangeNotificationReplicator(() => this.getScheduler(), {
      peers: () => this.replicationPeers(store),
      notify: (address) => { notifySyncNow(this.getTcpStack(), address); },
    });
    this.changeNotifier = notifier;
    this.changeNotificationOff = store.onLocalWrite(() => notifier.changed());
  }

  private readonly directoryMaintenance = new DirectoryMaintenance([
    { intervalMs: () => this.administratorProtectionIntervalMs(), run: () => this.protectDirectoryAdministrators() },
    { intervalMs: () => (this.directoryStore?.garbageCollectionHours() ?? 1) * HOUR_MS, run: () => this.directoryStore?.collectGarbage() },
    { intervalMs: () => REPLICATION_SCHEDULE_STEP_MS, run: () => this.pullScheduledPartners() },
  ]);

  protected override runDirectoryMaintenance(elapsedMs: number): void {
    const isServing = this.isPoweredOn && this.directoryStore !== null && this.getServiceManager().getService('NTDS')?.state === 'Running';
    if (isServing) this.directoryMaintenance.advance(this.directoryDate().getTime(), elapsedMs);
  }

  private pullScheduledPartners(): void {
    const store = this.directoryStore;
    if (store === null) return;
    const log = this.getReplicationLog();
    const nowMs = simulationNowMs();
    for (const peer of this.replicationPeers(store)) {
      const interval = peer.sameSite ? INTRA_SITE_SCHEDULE_MS : peer.intervalMs;
      const lastMs = log.reduce((latest, entry) => (
        (entry.direction ?? 'inbound') === 'inbound' && entry.partnerAddress === peer.address ? Math.max(latest, entry.timestamp * 1000) : latest), 0);
      if (nowMs - lastMs >= interval) this.replicateFrom(peer.address);
    }
  }

  private protectDirectoryAdministrators(): void {
    const store = this.directoryStore;
    if (store !== null && holdsPdcEmulator(store, this.getHostname())) store.protectAdministrators();
  }

  private administratorProtectionIntervalMs(): number {
    const seconds = Number(this.registry.getItemPropertyValues(NTDS_PARAMETERS_KEY)?.AdminSDProtectFrequency ?? NaN);
    const isAccepted = seconds >= PROTECTION_FREQUENCY_SECONDS.min && seconds <= PROTECTION_FREQUENCY_SECONDS.max;
    return (isAccepted ? seconds : PROTECTION_FREQUENCY_SECONDS.default) * 1000;
  }

  private replicationPeers(store: DirectoryStore): ReplicationPeer[] {
    return scheduledPartners(store, this.getHostname()).map((partner) => ({
      address: partner.dc.address, sameSite: partner.sameSite, intervalMs: partner.minutes * 60_000,
    }));
  }

  private registerDirectoryAgent(store: DirectoryStore, site: string, promotion: { installDns?: boolean; globalCatalog?: boolean }): void {
    if (promotion.globalCatalog !== false) this.restoreNtdsOptions([...this.getNtdsOptions(), 'IS_GC']);
    const { os } = this.getIdentity();
    const ownIp = this.getInterfaces().find((port) => port.getIPAddress() !== null)?.getIPAddress()?.toString();
    store.assignServerToSite(this.getHostname(), site, ownIp, {
      invocationId: store.getInvocationId(), options: ntdsOptionBits(this.getNtdsOptions()),
      namingContexts: directoryNamingContexts(store, promotion.installDns !== false),
      operatingSystem: os.prettyName.replace(/^Microsoft /, ''), operatingSystemVersion: os.version.replace(/^(\d+\.\d+)\.(\d+).*$/, '$1 ($2)'),
    });
  }

  private registerDcServices(): void {
    const svcMgr = this.getServiceManager();
    svcMgr.addService('NTDS', 'Active Directory Domain Services', 'AD DS Domain Controller service',
      { account: 'LocalSystem', processName: 'lsass.exe', binaryPath: 'C:\\Windows\\System32\\lsass.exe' });
    svcMgr.addService('Netlogon', 'Netlogon', 'Maintains a secure channel to a domain controller for authentication of users and services',
      { dependencies: ['NTDS'], account: 'LocalSystem' });
    svcMgr.addService('Kdc', 'Kerberos Key Distribution Center', 'Issues session tickets and temporary session keys used in the Windows Kerberos SSO scheme',
      { dependencies: ['NTDS'], account: 'LocalSystem' });
    svcMgr.addService('ADWS', 'Active Directory Web Services', 'Provides a web service interface to Active Directory domains',
      { dependencies: ['NTDS'], account: 'NT AUTHORITY\\NETWORK SERVICE', processName: 'Microsoft.ActiveDirectory.WebServices.exe', binaryPath: 'C:\\Windows\\ADWS\\Microsoft.ActiveDirectory.WebServices.exe' });
    const webServices = svcMgr.getService('ADWS');
    if (!this.registry.testPath(NTDS_PARAMETERS_KEY)) this.registry.newItem(NTDS_PARAMETERS_KEY, true);
    if (webServices?.state === 'Running') this.getProcessManager().onServiceStarted(webServices);
    for (const rule of addDomainControllerFirewallRules(this.firewallRules)) this.announceFirewallRuleChange('added', rule);
    this.startDomainTimeServer();
    this.reconcileListeners();
  }

  private startDomainTimeServer(): void {
    const agent = this.getNtpAgent();
    const w32time = this.getW32Time();
    w32time.registry.writeNumber(W32TIME_NTP_SERVER_KEY, 'Enabled', 1);
    w32time.registry.writeNumber(W32TIME_NTP_SERVER_KEY, 'InputProvider', 1);
    w32time.setType('NT5DS');
    if (this.directoryStore?.getDomainFsmoRoleOwner('PDCEmulator') === this.getHostname()) {
      agent.setServerMode(true);
      agent.setLocalStratum(1);
      w32time.applyConfiguration();
      return;
    }
    w32time.applyConfiguration();
    agent.setServerMode(true, false);
  }

  private logDirectoryServiceStartup(): void {
    this.eventLog.newEventLog('Directory Service', 'NTDS General');
    this.eventLog.writeEventLog(
      'Directory Service', 'NTDS General', 1004, 'Information',
      'Active Directory Domain Services Startup Complete.',
    );
  }

  /** Minimal SYSVOL: real DC promotion auto-shares `C:\Windows\SYSVOL\sysvol\<domain>` as `\\<dc>\SYSVOL`, and `...\<domain>\SCRIPTS` as `\\<dc>\NETLOGON` (both Domain Admins-writable, everyone-readable) — no GPO/FRS/DFSR replication content, per PRD §2.2 scope. */
  private provisionSysvol(domainName: string): void {
    const path = `C:\\Windows\\SYSVOL\\sysvol\\${domainName}`;
    const scriptsPath = `${path}\\SCRIPTS`;
    this.getFileSystem().mkdirp(scriptsPath);
    const permissions = new Map<string, SharePermission>([['Everyone', 'Read'], ['Domain Admins', 'Full']]);
    this.smbShares.add('SYSVOL', path, { description: 'Logon server share', permissions });
    this.smbShares.add('NETLOGON', scriptsPath, { description: 'Logon server share', permissions });
  }
}

registerDeviceFamily('WindowsServer', WindowsServer);

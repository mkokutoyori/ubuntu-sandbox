import { withoutReservedInterfaces } from './runtime/reservedInterfaceBlocks';
import { GET_INCOMPLETE_BRANCHES, GET_SILENT_BRANCHES } from './diag/diagnoseBranches';
import { procCpuinfoLines, procMeminfoLines, VIRTUAL_CPU_NAME } from './diag/systemLoad';
import { renderBfdNeighbors, renderIpsecCryptoStats, renderKernelRoutes } from './diag/kernelViews';
import { ipToUint32, isValidIPv4, isValidIPv6 } from '../../../../core/ip';
import { generateApiKey } from '../../identity/AdminAccounts';
import { renderTable, FIXED_TABLE } from '../../../shells/cli/TextTable';
import { quotedContent, type EnumValue } from '../../../../../cli/ArgumentTypes';
import type { Suggestion, CompletionTrigger } from '../../../../../cli/CompletionEngine';
import type { FortiGate } from './FortiGate';
import { FORTIOS_PROFILE } from './FortiProfile';
import type { PingOptions } from '../../diag/PingOptions';
import {
  FortiMessages, FORTI_COMMAND_FAIL, FORTI_CONFIRM, FORTI_RENAME_OVERWRITE, FORTI_CONFIG_RETURN, setHintsEnabled,
} from './FortiMessages';
import {
  fortiSystemTime, runExecuteDate, runExecuteTime,
} from './diag/timeCommands';
import { applyFilter, splitPipe } from './render/outputFilter';
import {
  FortiSocle, FORTI_TOKENS, VALUE_LIST_VERBS, branchHelp, existingEntryHelp,
} from './FortiSocle';
import { sessionFamily } from '../../session/SessionFamily';
import type { CommandInteractionPlan, InteractionStep } from '../../../../../shell/interaction/CommandInteraction';
import { schemaIndex } from './schema';
import type {
  FortiCommitContext, FortiCommitDevice, FortiTableSpec,
} from './schema/types';
import { SUPER_ADMIN, type AccessIntent, type AccessVerdict } from '../../authz/AccessMatrix';
import { accessAreaOf } from '../../authz/AccessAreas';
import { FortiConfigTree } from './runtime/FortiConfigTree';
import {
  FortiNavigator, unquote, type FortiConfigChange,
} from './runtime/FortiNavigator';
import {
  executeNames, executeOptionNames, offeredIn, resolvePrefix, type CliScope,
} from './execute/executeVocabulary';
import {
  BATCH_ENTERED, BATCH_EXITED, BATCH_STATUS_RUNNING, BATCH_STATUS_STOPPED,
  BatchMode, renderBatchLog,
} from './execute/BatchMode';
import {
  FORTI_GET_VIEWS, getViewHelp, resolvePathWords, viewContinuations, firstUnknownWord,
} from './view/pathResolution';
import { FortiValidator } from './runtime/FortiValidator';
import { renderMultiVdomConfig, renderNestedConfig, renderNestedTable, renderPath, renderWholeConfig, type ShowOptions } from './render/showRenderer';
import { seedPredefinedConfig } from './schema/seedPredefined';
import { renderRevisionList } from './render/revisionRenderer';
import { renderIpv6RoutingTable, type Ipv6RoutingView } from './diag/ipv6Renderers';
import {
  renderOspf6Interfaces, renderOspf6NeighborDetail, renderOspf6Neighbors, renderOspf6Routes, renderOspf6Status, renderOspf6Topology,
} from './diag/ospf6Renderers';
import { renderGet, renderObjectFields, renderTableKeys } from './render/getRenderer';
import { buildCommitDevice } from './runtime/commitDevice';
import { vipAddress } from '../../model/AddressObject';
import { Firewall } from '../../Firewall';
import { identityCommitHandlers } from './commit/identityCommits';
import { vpnCommitHandlers } from './commit/vpnCommits';
import {
  applyCentralSnatToFirewall, applyVipToFirewall, categoryEntry, centralSnatRuleId,
  filterTable, urlEntry, utmAction, vipRuleId,
} from './commit/objectCommits';
import type { PolicyRoutePrefix } from '../../l3/PolicyRouteTable';
import type {
  FortiCategoryFilterPatch, FortiCentralSnatPatch, FortiFilterTablePatch,
  FortiUrlFilterPatch, FortiVipPatch,
} from './schema/types';
import type {
  CategoryFilterEntry, FilterTable, UrlFilterEntry, UtmAction,
} from '../../inspection/UtmProfiles';
import { FortiDiagnostics } from './diag/FortiDiagnostics';
import {
  deniedLog, diagnoseAuthserver, listPolicyRoutes, runDiagnose, runExecuteLog, runFnsysctl, runSessionFilter, type DiagnosticAnswer,
  parseSnifferPlan, SNIFFER_SCOPE, type SnifferPlan,
} from './diag/FortiDiagCommands';
import { renderVpnTunnelList, renderVpnTunnelSummary } from './diag/vpnTunnelRenderer';
import {
  renderArpTable, renderInterfaceSummary, renderInterfacePhysical, renderPerformanceStatus,
  type InterfaceStatusFacts,
  renderBgpNeighbors, renderBgpPaths, renderBgpPrefix, renderBgpSummary, renderDhcpLeases, renderDhcp6Leases,
  renderSslVpnLoginUsers, renderSslVpnMonitor, renderSslVpnSessions, sslVpnRowsOf, type SslVpnListRow,
  renderOspfNeighbors, renderRoutingTable, renderRoutingDetails, renderSystemStatus, READ_ONLY_GET_LISTS,
  platformName, type SystemClusterFacts,
} from './diag/getViews';
import {
  renderSessionCount, renderSessionSummary, renderSessionTtl,
} from './view/sessionSummary';
import {
  renderAdminSessionList, renderAdminSessionStatus,
} from './view/adminSessions';
import { fortiLogStamp, fortiMinuteStamp } from './diag/timeCommands';
import { renderIpsecTunnelStats } from './view/ipsecStats';
import type { SslVpnSessionMode } from '../../vpn/SslVpnSessionTable';
import { sslVpnInterface } from '../../vpn/SslVpnInterface';
import { PkiKeyPair } from '../../../../pki/PkiKeyPair';
import { buildCertificateRequest } from '../../../../pki/CertificateSigningRequest';
import { certToPem, csrToPem, privateKeyToPem, pemToCert } from '../../../../pki/pem';
import type { BgpPathRow } from '../../../../bgp/BGPEngine';
import { decodePkcs12 } from '../../../../pki/der/Pkcs12Der';
import { privateKeyPairsWith } from '../../../../pki/keyPairing';
import { binaryStringToBytes } from '@/crypto/encoding';
import { renderHaChecksum, renderHaStatus, ROLE_LABEL } from './diag/haRenderer';
import { collectorFormat, formatLogRecord, type FortiLogFormat } from './log/fortiLogFormat';
import {
  configChangeLog,
  shouldLogTraffic, shouldLogTrafficStart, trafficCloseLog, trafficDenyLog, trafficStartLog,
} from './log/trafficLog';
import type { SecurityRule } from '../../model/SecurityRule';
import { localTrafficLog } from './log/localTrafficLog';
import { anomalyLog, utmLog } from './log/utmLog';
import {
  renderFortiguardServiceStatus, renderFortiguardStatusLines,
} from './diag/fortiguardRenderer';
import { configLinesToReplay, FORTI_FIRMWARE, fortiVersionSuffix, multiVdomConfigHeader } from './FortiFirmware';
import type { FortiGuardFamily } from '../../mgmt/FortiGuardDatabases';
import { TftpClientSession } from '@/network/tftp/TftpSession';
import { IPAddress } from '@/network/core/types';
import { tokenize, tokenizeWithPositions } from '@/cli/CommandParser';
import { renderDiskList, renderScanRequest } from './diag/diskViews';
import { renderRipDatabase } from './diag/ripDatabaseRenderer';
import { renderAutoUpdateStatus, renderConfigurationChecksums, renderPacketDistribution } from './diag/platformViews';
import { keepConfigBlocks } from './config/keepConfigBlocks';
import { encryptConfig, decryptConfig, isEncryptedConfig } from './backup/ConfigEncryption';
import {
  renderOspfDatabase, renderOspfInterfaces,
} from './diag/ospfDatabaseRenderer';
import { renderOspfStatus } from './diag/ospfStatusRenderer';
import type { OspfInterfaceFacts } from '../../routing/DynamicRoutingTypes';

const OSPF_NOT_RUNNING = '';

function outsideOspf(name: string, physical: boolean): OspfInterfaceFacts {
  return {
    name, up: physical, ifindex: 0, mtu: 1500, bandwidthMbit: 1000, enabled: false,
    areaId: '0.0.0.0', routerId: '0.0.0.0', networkType: 'BROADCAST', cost: 0,
    transmitDelay: 1, state: 'Down', priority: 1,
    helloInterval: 10, deadInterval: 40, retransmitInterval: 5,
    passive: false, neighbourCount: 0, adjacentCount: 0,
  };
}

export { FORTI_COMMAND_FAIL };

const PER_MEMBER_LINE = /^set (priority|hostname|ha-priority)\b/;

const DEFAULT_ADMINISTRATIVE_INTERFACE = 'jsconsole';

interface HaPendingLogin {
  readonly serial: string;
  readonly hostname: string;
  readonly admin: string;
}

interface HaRemoteSession extends HaPendingLogin {
  readonly token: string;
}

const FORTIGUARD_UNREACHABLE =
  'Objects updated: 0\nFortiGuard Distribution Network is not reachable.';

const NO_PING_PAYLOAD = 'an echo request carries no operator-chosen payload here — '
  + 'its data field is a byte count, not bytes — so a pattern could be set and never '
  + 'sent, and a reply could never be checked against it.';

const CHOICE_PING_OPTIONS: readonly string[] = ['df-bit'];

const UNSIMULATED_PING_OPTIONS: Readonly<Record<string, string>> = {
  pattern: NO_PING_PAYLOAD,
  'validate-reply': NO_PING_PAYLOAD,
  'adaptive-ping': 'frames are delivered synchronously, with no wire clock, so there '
    + 'is no round-trip time for the interval to adapt to.',
};

const TFTP_EXPORT_TIMEOUT_MS = 1_000;
const TFTP_EXPORT_MAX_RETRIES = 2;

type ActionDestructive = 'reboot' | 'shutdown' | 'factoryreset'
  | 'factoryreset2' | 'formatlogdisk' | 'erase-disk';

const FORMATTAGE_DISQUE = 'Formatting disk, Please wait a few seconds!';

const NO_LOG_DISK = 'No log disk.';

const FACTORYRESET2_BRANCHES: readonly string[] = Object.freeze([
  'vdom', 'system interface', 'system settings', 'router static', 'router static6',
]);

function annonceAlimentation(action: ActionDestructive): string {
  if (action === 'factoryreset' || action === 'factoryreset2') {
    return 'This operation will reset the system to factory default!';
  }
  if (action === 'formatlogdisk') {
    return 'This operation will erase all data on the log disk!';
  }
  if (action === 'erase-disk') {
    return 'This operation will erase all data on the disk!';
  }
  return `This operation will ${action} the system !`;
}

const CERTIFICATE_KEY_SIZES: readonly number[] = Object.freeze([1024, 1536, 2048, 4096]);

function distinguishedName(fields: {
  subject: string; country?: string; state?: string; city?: string;
  org?: string; unit?: string; email?: string;
}): string {
  const parts: string[] = [];
  const push = (label: string, value?: string) => {
    if (value !== undefined && value.length > 0) parts.push(`${label} = ${value}`);
  };
  push('C', fields.country);
  push('ST', fields.state);
  push('L', fields.city);
  push('O', fields.org);
  push('OU', fields.unit);
  push('CN', fields.subject);
  push('emailAddress', fields.email);
  return parts.join(', ');
}

const PROMPT_LABEL_LIMIT = 20;

function listedPath(path: BgpPathRow) {
  const internal = path.source === 'ibgp';
  return { ...path, localPref: internal || path.localPrefSet ? path.localPref : undefined, internal };
}

const HA_FAILOVER_OPERATIONS: readonly string[] = ['set', 'unset', 'status'];
const ONLY_VIRTUAL_CLUSTER = '1';

function haFailoverCaution(verb: 'set' | 'unset'): string[] {
  return [
    `Caution: This command ${verb === 'set' ? 'will' : 'may'} trigger an HA failover.`,
    'It is intended for testing purposes.',
  ];
}

const INTERFACE_TABLE = 'system interface';
const ASSIGNED_VDOM_TABLES: readonly string[] = Object.freeze([INTERFACE_TABLE, 'vdom']);
function asTyped(output: string, line: string): string {
  const [verb, typed] = line.split(/\s+/);
  const named = /^command parse error before '([^']+)'/.exec(output)?.[1];
  if ((verb !== 'set' && verb !== 'unset') || typed === undefined || named === undefined || named === typed || !named.startsWith(typed)) return output;
  return output.replace(`before '${named}'`, `before '${typed}'`);
}

const ENTRY_VERBS: readonly string[] = Object.freeze(['edit', 'delete', 'rename', 'clone', 'move', 'purge', 'show', 'get']);

const KEYED_SIGNATURE_BRANCHES: readonly string[] = ['ips decoder', 'ips rule', 'ips rule-settings'];

const FACTORY_ENTRIES: readonly (readonly string[])[] = [
  ['system', 'automation-trigger'], ['system', 'automation-action'], ['system', 'automation-stitch'],
  ['firewall', 'schedule', 'recurring'], ['firewall', 'address'], ['vpn', 'ssl', 'web', 'portal'],
];

export class FortiShell {
  private pendingAsync: Promise<string> | null = null;

  private nextLocalSessionId = 1;

  private afterResolving(name: string, family: 'ipv4' | 'ipv6', run: (target: string) => string): string {
    const fw = this.fw;
    if (!fw.settlesLater(name, family)) return run(name);
    this.pendingAsync = fw.awaitHostName(name, family).then(() => run(name));
    return '';
  }

  takePendingAsync(): Promise<string> | null {
    const pending = this.pendingAsync;
    this.pendingAsync = null;
    return pending;
  }

  private readonly tree: FortiConfigTree;
  private readonly nav: FortiNavigator;
  private committedDevice: FortiCommitDevice | null = null;
  private readonly socle: FortiSocle;
  private readonly diagnostics = new FortiDiagnostics();
  private declareLocalCertificate(
    name: string, certificatePem: string, privateKeyPem: string, source: string,
  ): void {
    const spec = this.tree.spec(['vpn', 'certificate', 'local']);
    if (!spec) return;
    const object = this.tree.table(spec).ensure(name);
    object.set('certificate', [certificatePem]);
    object.set('private-key', [privateKeyPem]);
    object.set('source', [source]);
  }

  private declareAuthority(name: string, certificatePem: string): void {
    const spec = this.tree.spec(['vpn', 'certificate', 'ca']);
    if (!spec) return;
    const object = this.tree.table(spec).ensure(name);
    object.set('ca', [certificatePem]);
    object.set('certificate', [certificatePem]);
  }

  private seedFactoryCertificates(): void {
    const spec = this.tree.spec(['vpn', 'certificate', 'local']);
    if (!spec) return;
    const store = this.fw.getCertificateStore();
    this.tree.seedOnFirstRead(spec, store.localNames(), () => {
      for (const name of store.localNames()) {
        if (!store.isFactoryLocal(name)) continue;
        const object = this.tree.table(spec).ensure(name);
        object.setOnFirstRead('certificate', () => store.local(name)?.certificatePem ?? '');
        object.setOnFirstRead('private-key', () => store.local(name)?.privateKeyPem ?? '');
        object.set('source', ['factory']);
      }
    });
  }

  private seedFactoryAdmin(): void {
    const spec = this.tree.spec(['system', 'admin']);
    if (!spec) return;
    const table = this.tree.table(spec);
    for (const name of this.fw.adminNames()) {
      const admin = this.fw.getAdminAccount(name);
      if (!admin) continue;
      const object = table.ensure(name);
      object.set('accprofile', [admin.profile]);
    }
  }

  private seedFactoryVdoms(): void {
    const spec = this.tree.spec(['vdom']);
    if (!spec) return;
    const table = this.tree.table(spec);
    for (const name of this.fw.vdomNames()) table.ensure(name);
  }

  private vdom = 'root';
  private adminName: string | null = null;
  private scriptProfile: string | null = null;
  private globalScope = false;
  private enteredVdom = 'root';
  private haRemote: HaRemoteSession | null = null;
  private haPendingLogin: HaPendingLogin | null = null;
  private continuation: string | null = null;
  private readonly batch = new BatchMode();

  private claimTree(): void {
    this.tree.bindScope(() => this.vdom);
  }

  constructor(private readonly fw: FortiGate) {
    this.tree = fw.configTree();
    this.claimTree();
    this.tree.bindPhysicalPorts((name) => this.fw.isPhysicalPort(name));
    this.tree.bindInterfaceIndexes((name) => this.fw.interfaceIndex(name) || this.fw.listL3Interfaces().length + 1);
    this.seedFactoryCertificates();
    this.seedFactoryAdmin();
    this.seedFactoryVdoms();
    this.seedVdomProperties();
    const validator = new FortiValidator(
      (target, name) => this.referenceExists(target, name), this.tree);
    this.nav = new FortiNavigator({
      tree: this.tree,
      validator,
      commitContext: () => this.commitContext(),
      onConfigured: (change) => {
        if (!this.fw.isRestoringConfiguration()) this.logConfigurationChange(change);
        this.fw.refreshLiveState();
      },
      expandVariables: (value) => this.expandVariables(value),
    });
    this.socle = new FortiSocle({
      tree: this.tree,
      nav: this.nav,
      hostname: () => this.fw.getName(),
      device: this.fw,
      candidatesFor: (targets) => this.candidatesFor(targets),
      view: (rest, full) => this.show(rest, full),
      inspect: (rest) => this.get(rest),
      haClustered: () => this.fw.getHa().getConfiguration().mode !== 'standalone',
      diagnose: (rest) => this.diagnose(rest),
      fnsysctl: (rest) => runFnsysctl(rest, this.diagDeps()),
      runExecute: (rest) => this.executeVerb(rest),
      leaveCli: () => '',
      enterGlobal: () => this.enterGlobal(),
      runInScope: (scope, command) => this.runInScope(scope, command),
      globalScope: () => this.globalScope,
      authorize: (spec, intent) => this.authorizeSpec(spec, intent),
      principal: () => `${this.scriptProfile ?? ''}/${this.adminName ?? ''}/${this.fw.getAccessMatrix().revision}/${this.assignedVdoms() !== null}`,
      vdomNames: () => this.assignedVdoms() ?? this.fw.vdomNames(),
      mayLeaveVdom: () => this.assignedVdoms() === null,
      eraseableDisks: () => {
        const disk = this.fw.getProfile().logDisk;
        return disk === undefined ? [] : [disk.label];
      },
      enterVdom: (name) => this.enterVdom(name),
      adminSessions: () => this.fw.getAdminSessions().list(),
      disconnectAdminSession: (index) => this.disconnectAdminSession(index),
    });
    this.fw.bindLogRecordRelay((record) => {
      this.fw.getSyslogCollectors().forwardRecord(record, (format, facility) =>
        formatLogRecord(record, collectorFormat(format), { ...this.logContext(), facility }));
    });
    this.fw.bindLogText((record) => formatLogRecord(record, 'default', this.logContext()));
    this.fw.bindIngressInterfaceOptions((iface) => ({
      srcCheck: this.interfaceSetting(iface, 'src-check') !== 'disable'
        && !this.fw.concentratorDisablesSrcCheck(iface),
      dropFragment: this.interfaceSetting(iface, 'drop-fragment') === 'enable',
      dropOverlappedFragment:
        this.interfaceSetting(iface, 'drop-overlapped-fragment') === 'enable',
    }));
    this.fw.bindConfigSnapshot(
      () => this.exportedConfiguration());
    this.fw.bindHaConfiguration(
      () => this.clusterConfigurationText(),
      (text) => { this.absorbClusterConfiguration(text); });
    this.fw.setTrafficLogger({
      onSessionOpened: (session, rule) => {
        if (!shouldLogTrafficStart(rule)) return;
        const vdom = this.fw.vdomOfInterface(session.ingressInterface);
        this.fw.getLogStore(vdom).append(trafficStartLog({
          session, rule, now: this.fw.now(),
          identity: this.loggedIdentity(session.c2s.sourceIP, vdom),
        }));
      },
      onSessionClosed: (session, reason) => {
        if (session.refused) return;
        const vdom = this.fw.vdomOfInterface(session.ingressInterface);
        const rule = session.policyId === undefined
          ? undefined
          : this.fw.getPolicyStore(vdom).byId(session.policyId);
        if (!shouldLogTraffic(rule)) return;
        this.fw.getLogStore(vdom).append(trafficCloseLog({
          session, rule, now: this.fw.now(),
          identity: this.loggedIdentity(session.c2s.sourceIP, vdom),
        }, reason));
      },
      onLocalTraffic: (facts) => {
        this.fw.getLogStore(facts.vdom).append(localTrafficLog(
          facts, this.fw.now(), this.nextLocalSessionId++));
      },
      onDosAnomaly: (finding, iface, packet) => {
        this.fw.getLogStore(this.fw.vdomOfInterface(iface)).append(
          anomalyLog(finding, iface, packet, this.fw.now()));
      },
      onInspected: (context, verdict) => {
        const draft = utmLog(context, verdict, this.fw.now());
        if (draft) this.fw.getLogStore(this.fw.vdomOfInterface(context.ingressPort)).append(draft);
      },
      onDenied: (context) => {
        const vdom = this.fw.vdomOfInterface(context.ingressPort);
        const logs = this.fw.getLogStore(vdom);
        const utm = context.utmVerdict === undefined
          ? undefined : utmLog(context, context.utmVerdict, this.fw.now());
        if (utm) { logs.append(utm); return; }
        if (!this.logsDenial(context.matchedPolicy, 'fwpolicy-implicit-log')) return;
        logs.append(deniedLog(
          context, this.fw.now(),
          this.loggedIdentity((context.originalPacket as { sourceIP: { toString(): string } })
            .sourceIP.toString(), vdom)));
      },
      onTransitDenied6: (probe, rule) => {
        if (!this.logsDenial(rule, 'fwpolicy6-implicit-log')) return;
        this.fw.getLogStore(this.fw.vdomOfInterface(probe.ingressInterface)).append(trafficDenyLog({
          now: this.fw.now(),
          sourceIP: probe.sourceIP, sourcePort: probe.sourcePort ?? 0,
          destIP: probe.destIP, destPort: probe.destPort ?? 0, protocol: probe.protocol,
          ingressInterface: probe.ingressInterface, egressInterface: probe.egressInterface,
          policyId: rule.implicit ? '0' : rule.id,
        }));
      },
    });
    this.seedChassisInterfaces();
    this.commitFactoryEntries();
  }

  private commitFactoryEntries(): void {
    for (const table of FACTORY_ENTRIES) {
      const spec = this.tree.spec(table);
      if (spec) this.nav.commitEntries(spec);
    }
  }

  private seedChassisInterfaces(): void {
    const spec = this.tree.spec(['system', 'interface']);
    if (!spec) return;
    const table = this.tree.table(spec);

    for (const port of Firewall.chassisPorts(this.fw.getProfile())) {
      if (table.has(port.name)) continue;
      const entry = table.ensure(port.name);
      entry.set('name', [port.name]);
      entry.set('vdom', ['root']);
      entry.set('type', ['physical']);
      entry.set('role', [port.role]);
      if (port.ip) entry.set('ip', [port.ip, port.mask ?? '255.255.255.0']);
      if (port.allowaccess) entry.set('allowaccess', [...port.allowaccess]);
    }
  }

  private loggedIdentity(address: string, vdom: string) {
    const identity = this.fw.getIdentityTable(vdom).lookup(address);
    if (!identity) return undefined;
    return {
      user: identity.user,
      groups: identity.groups,
      source: identity.source,
      server: identity.server,
    };
  }

  exportedConfiguration(): string {
    return this.wholeConfiguration({ full: false, exported: true }).join('\n');
  }

  private wholeConfiguration(options: ShowOptions): string[] {
    return this.fw.multiVdomEnabled()
      ? renderMultiVdomConfig(this.tree, multiVdomConfigHeader({
        version: FORTIOS_PROFILE.defaultVersion, ...FORTI_FIRMWARE, versionSuffix: fortiVersionSuffix(FORTI_FIRMWARE),
      }), this.fw.vdomNames(), options)
      : renderWholeConfig(this.tree, options);
  }

  private configurationInSight(options: ShowOptions): string[] {
    if (!this.fw.multiVdomEnabled()) return renderWholeConfig(this.tree, options);
    if (this.globalScope) return renderWholeConfig(this.tree, { ...options, visible: (spec) => this.sees(spec) && spec.scope !== 'vdom' });
    const atTheTop = this.nav.frames().length === 0 && this.vdom === 'root' && this.assignedVdoms() === null;
    if (atTheTop) return this.wholeConfiguration(options);
    return renderWholeConfig(this.tree, { ...options, visible: (spec) => this.sees(spec) && spec.scope === 'vdom' });
  }

  private clusterConfigurationText(): string {
    const kept: string[] = [];
    let insideHa = false;
    let insideLocalCertificates = false;
    let entry: string[] | null = null;

    for (const line of withoutReservedInterfaces(this.wholeConfiguration({ full: false }), (name) => this.fw.isHaManagementInterface(name))) {
      const trimmed = line.trim();
      if (trimmed === 'config system ha') { insideHa = true; continue; }
      if (insideHa) { if (trimmed === 'end') insideHa = false; continue; }
      if (PER_MEMBER_LINE.test(trimmed)) continue;

      if (trimmed === 'config vpn certificate local') {
        insideLocalCertificates = true;
        kept.push(line);
        continue;
      }
      if (insideLocalCertificates) {
        if (entry === null && trimmed.startsWith('edit ')) { entry = [line]; continue; }
        if (entry !== null) {
          entry.push(line);
          if (trimmed === 'next') {
            if (!entry.some(row => row.trim() === 'set source factory')) kept.push(...entry);
            entry = null;
          }
          continue;
        }
        if (trimmed === 'end') insideLocalCertificates = false;
      }
      kept.push(line);
    }
    return kept.join('\n');
  }

  private absorbClusterConfiguration(text: string): void {
    for (const line of configLinesToReplay(text)) this.execute(line, false);
  }

  getPrompt(): string {
    if (this.pendingConfirmation !== null) return '';
    if (this.haPendingLogin !== null) return `${this.haPendingLogin.hostname} password: `;
    if (this.haRemote !== null) return `${this.haRemote.hostname} # `;
    const host = this.fw.getName();
    const label = this.nav.label();
    if (label !== null) return `${host} (${label.length > PROMPT_LABEL_LIMIT ? `${label.slice(0, PROMPT_LABEL_LIMIT - 4)}~${label.slice(-3)}` : label}) # `;
    if (this.globalScope) return `${host} (global) # `;
    return this.vdom === 'root' ? `${host} # ` : `${host} (${this.vdom}) # `;
  }

  getConfigTree(): FortiConfigTree {
    return this.tree;
  }

  private candidates(input: string, trigger: CompletionTrigger): readonly Suggestion[] {
    const prefix = input.trimStart();
    const head = prefix.slice(0, lastTokenStart(prefix));
    const typed = prefix.slice(head.length);
    const bare = typed.startsWith('"') ? typed.slice(1) : typed;

    const out: Suggestion[] = [];
    const seen = new Set<string>();
    for (const suggestion of [
      ...this.socle.suggestions(this.socleProbe(this.canonicalHead(head, [bare]), /\s/.test(bare) ? typed : bare), trigger),
      ...this.viewPathSuggestions(head, bare),
    ]) {
      if (seen.has(suggestion.value)) continue;
      seen.add(suggestion.value);
      out.push(suggestion);
    }
    return out;
  }

  completions(input: string): readonly string[] {
    this.claimTree();
    const prefix = input.trimStart();
    const head = prefix.slice(0, lastTokenStart(prefix));
    const typed = prefix.slice(head.length);
    const quote = typed.startsWith('"') ? '"' : '';
    const bare = typed.slice(quote.length);

    const developpee = this.canonicalHead(head, [bare]);
    const lowered = bare.toLowerCase();
    return this.candidates(input, 'TAB')
      .filter(s => !s.isArgument || s.completable === true)
      .map(s => s.value)
      .filter(value => value.toLowerCase().startsWith(lowered)
        && value.toLowerCase() !== lowered)
      .map(value => {
        const around = quote === '' && /\s/.test(value) ? '"' : quote;
        return `${developpee}${around}${value}${around}`;
      });
  }

  private canonicalHead(head: string, pending: readonly string[] | null = null): string {
    const words = this.canonicalWords(head, pending);
    return words.length === 0 ? head : `${words.join(' ')} `;
  }

  private canonicalWords(head: string, pending: readonly string[] | null = null): readonly string[] {
    const typed = head.trim().split(/\s+/).filter(Boolean);
    if (typed.length === 0) return [];

    const words = [...this.socle.canonicalWords(typed, pending)];
    if (words[0] !== 'show' && words[0] !== 'get') return words;

    const resolution = resolvePathWords(words.slice(1), (prefix) => [
      ...this.tree.branchNames(prefix),
      ...viewContinuations(FORTI_GET_VIEWS, prefix),
    ], pending);
    return [words[0], ...resolution.words];
  }

  private socleProbe(head: string, typed: string): string {
    const words = head.trim().split(/\s+/).filter(Boolean);
    if (words.length > 2 && VALUE_LIST_VERBS.includes(words[0] as never)
      && this.acceptsSeveralValues(words[1])) {
      return `${words[0]} ${words[1]} ${typed}`;
    }
    return `${head}${typed}`;
  }

  private acceptsSeveralValues(attribute: string): boolean {
    const object = this.nav.currentObject();
    if (!object) return false;
    return object.spec.attributes
      .some(spec => spec.name === attribute && spec.multiValue === true);
  }

  private viewPathSuggestions(head: string, typed: string): readonly Suggestion[] {
    const words = this.canonicalWords(head, [typed]);
    if (words[0] !== 'show' && words[0] !== 'get') return [];

    const walked = words.slice(1);
    const lowered = typed.toLowerCase();
    const retenu = (value: string) => value.toLowerCase().startsWith(lowered);
    const proposition = (value: string, description: string): Suggestion =>
      ({ value, description, isArgument: true, completable: true });

    const branches = [...new Set([
      ...this.tree.branchNames(walked),
      ...(words[0] === 'get' ? viewContinuations(FORTI_GET_VIEWS, walked) : []),
    ])].sort();
    if (branches.length > 0) {
      return branches.filter(retenu).map(word => proposition(word,
        (words[0] === 'get' ? getViewHelp([...walked, word]) : undefined)
        ?? branchHelp(this.tree.spec([...walked, word]), word)));
    }

    const spec = this.tree.spec(walked);
    if (!spec || spec.kind !== 'table') return [];
    return this.tree.table(spec).keys().filter(retenu)
      .map(key => proposition(key, existingEntryHelp(key)));
  }

  help(inputBeforeQuestion = ''): readonly string[] {
    this.claimTree();
    return this.describe(
      this.candidates(helpPrefix(inputBeforeQuestion), 'QUESTION_MARK'));
  }

  abortContinuation(): boolean {
    if (this.continuation === null) return false;
    this.continuation = null;
    return true;
  }

  execute(rawLine: string, answersQuestions = true): string {
    this.claimTree();
    if (this.pendingConfirmation !== null) return this.answerConfirmation(rawLine);
    if (this.continuation !== null) {
      const merged = joinContinuation(this.continuation, rawLine);
      if (stillOpen(merged)) { this.continuation = merged; return ''; }
      this.continuation = null;
      return this.execute(merged, answersQuestions);
    }
    if (stillOpen(rawLine)) {
      this.continuation = rawLine;
      return '';
    }

    const piped = splitPipe(rawLine.trim());
    if (piped.error !== null) return piped.error;
    if (piped.filter === null) return this.runLine(piped.command, answersQuestions);
    return applyFilter(this.runLine(piped.command, answersQuestions), piped.filter);
  }

  private runLine(line: string, answersQuestions = true): string {
    if (this.haPendingLogin !== null) return this.finishHaLogin(line);
    if (this.haRemote !== null) return this.relayToHaPeer(line);
    if (line.length === 0) return '';
    if (line.endsWith('?')) {
      return this.help(line.slice(0, -1)).join('\n');
    }
    if (this.batch.running()) {
      const control = this.batchControlWords(line);
      if (control !== null) return this.executeBatch(control);
      this.batch.queue(line);
      return '';
    }

    if (/^[A-Z]/.test(line.trimStart())) return FortiMessages.unknownCommand(line.trim().split(/\s+/)[0]);
    if (/^write\b/.test(line)) return FortiMessages.noSaveNeeded();
    if (/^show\s+full-configuration\b/.test(line)) {
      return this.show(tokenize(line, FORTI_TOKENS).slice(2), true);
    }

    const unassigned = this.assignmentRefusal(line);
    if (unassigned !== null) return unassigned;

    const plan = answersQuestions ? this.interactionPlanFor(line) : null;
    if (plan !== null) return this.playPlan(plan.steps, new Map());
    const outcome = this.socle.execute(line);
    const text = outcome.handled ? asTyped(outcome.output, line) : this.refusal(line);
    this.syncActiveVdom();
    return text === '' ? this.unknownHostNotice(line) : text;
  }

  private unknownHostNotice(line: string): string {
    const [verb, name, value] = tokenize(line, FORTI_TOKENS);
    const attribute = verb === 'set' && name !== undefined ? this.nav.currentObject()?.attribute(name) : undefined;
    if (attribute?.namesHost !== true || value === undefined) return '';
    const host = quotedContent(value);
    if (isValidIPv4(host) || isValidIPv6(host)) return '';
    return this.afterResolving(host, 'ipv4', target => (this.fw.resolvedAddressOf(target) === null ? `Unknown host: ${target}` : ''));
  }

  private pendingConfirmation: {
    readonly rest: readonly InteractionStep[]; readonly values: Map<string, string>; readonly storeAs: string | undefined;
  } | null = null;

  private playPlan(steps: readonly InteractionStep[], values: Map<string, string>): string {
    const out: string[] = [];
    for (const [index, step] of steps.entries()) {
      if (step.kind === 'output') out.push(...step.lines);
      if (step.kind === 'confirmation') {
        out.push(step.prompt);
        this.pendingConfirmation = { rest: steps.slice(index + 1), values, storeAs: step.storeAs };
        return out.join('\n');
      }
      if (step.kind === 'run') {
        void step.run({
          exec: async () => '', output: (text) => { out.push(text); }, clearScreen: () => undefined,
          values, metadata: new Map(),
        });
      }
    }
    return out.join('\n');
  }

  private answerConfirmation(answer: string): string {
    const pending = this.pendingConfirmation;
    this.pendingConfirmation = null;
    if (pending === null) return '';
    if (pending.storeAs !== undefined) pending.values.set(pending.storeAs, /^y/i.test(answer.trim()) ? 'yes' : 'no');
    return this.playPlan(pending.rest, pending.values);
  }

  private expandVariables(value: string): string {
    return value
      .split('$SerialNum').join(this.fw.serialNumber())
      .split('$USERNAME').join(this.adminName ?? '')
      .split('$USERFROM').join(this.administrativeInterface());
  }

  setAdminIdentity(name: string | null): void {
    this.adminName = name;
    const home = this.assignedVdoms()?.[0];
    if (home !== undefined) this.enterVdom(home);
  }

  private assignedVdoms(): readonly string[] | null {
    return this.adminName === null ? null : this.fw.vdomsAssignedTo(this.adminName);
  }

  private outsideAssignedVdoms(vdom: string): boolean {
    return this.assignedVdoms()?.includes(vdom) === false;
  }

  private ownsEntry(spec: FortiTableSpec, key: string): boolean {
    if (this.assignedVdoms() === null) return true;
    const path = spec.path.join(' ');
    if (path === 'vdom') return !this.outsideAssignedVdoms(key);
    if (path === INTERFACE_TABLE) return this.fw.getInterfaceTable().get(key) !== undefined && this.fw.vdomOfInterface(key) === this.vdom;
    return true;
  }

  private assignmentRefusal(line: string): string | null {
    if (this.assignedVdoms() === null) return null;
    const [verb, name = ''] = tokenize(line, FORTI_TOKENS);
    const table = this.nav.currentTable();
    if (table !== undefined && ENTRY_VERBS.includes(verb)) {
      const refused = !this.ownsEntry(table.spec, unquote(name)) || (table.spec.path.join(' ') === 'vdom' && verb !== 'edit');
      return refused ? FortiMessages.noPermission(line.trim()) : null;
    }
    const edited = this.nav.currentObject()?.spec.path.join(' ');
    return edited === INTERFACE_TABLE && name === 'vdom' ? FortiMessages.noPermission(line.trim()) : null;
  }

  getAdminIdentity(): string | null { return this.adminName; }

  actAsAccessProfile(profile: string): void { this.scriptProfile = profile === SUPER_ADMIN ? null : profile; }

  private viewOptions(full: boolean): ShowOptions {
    return { full, visible: (spec) => this.sees(spec), keeps: (spec, key) => this.ownsEntry(spec, key) };
  }

  private sees(spec: FortiTableSpec): boolean { return this.authorizeSpec(spec, 'read') !== 'absent'; }

  private authorizeSpec(spec: FortiTableSpec, intent: AccessIntent): AccessVerdict {
    if (this.assignedVdoms() !== null && spec.scope === 'global' && !ASSIGNED_VDOM_TABLES.includes(spec.path.join(' '))) return 'absent';
    if (this.scriptProfile !== null) {
      return this.fw.getAccessMatrix().authorize(
        this.scriptProfile, spec.accessGroup, intent, accessAreaOf(spec.accessGroup, spec.path));
    }
    if (this.adminName === null) return 'run';

    const admin = this.fw.getAccessMatrix().getAdmin(this.adminName);
    if (!admin) return 'absent';

    return this.fw.getAccessMatrix().authorize(
      admin.profile, spec.accessGroup, intent, accessAreaOf(spec.accessGroup, spec.path));
  }

  private motInconnu(tokens: readonly string[]): string {
    if (tokens.length <= 1) return tokens[0] ?? '';
    return this.socle.suggestions(`${tokens[0]} `, 'QUESTION_MARK').length === 0
      ? tokens[0] : tokens.join(' ');
  }

  private leaveOneLevel(): string {
    if (this.nav.frames().length === 0 && this.globalScope) {
      this.globalScope = false;
      return '';
    }
    if (this.nav.frames().length === 0) return FortiMessages.unknownCommand('end');
    return this.nav.end();
  }

  beginConsoleSession(): void {
    this.nav.abort();
    this.globalScope = false;
    this.fw.setActiveVdom('root');
  }

  private enterGlobal(): string {
    if (this.assignedVdoms() !== null) return FortiMessages.noPermission('config global');
    if (!this.fw.multiVdomEnabled()) {
      return FortiMessages.commandFail(
        '`config global` only exists once `set vdom-mode multi-vdom` is applied.');
    }

    this.nav.abortToRoot();
    this.globalScope = true;
    this.fw.setActiveVdom('root');
    return '';
  }

  private runInScope(scope: string, command: string): string {
    if (this.outsideAssignedVdoms(scope)) return FortiMessages.noPermission(`sudo ${scope}`);
    if (scope !== 'global' && !this.fw.getVdomRegistry().has(scope)) return FortiMessages.parseError(scope);
    const [entered, wasGlobal] = [this.enteredVdom, this.globalScope];
    const resume = this.nav.suspend();
    this.enteredVdom = scope === 'global' ? 'root' : scope;
    this.globalScope = scope === 'global';
    this.syncActiveVdom();
    try {
      return this.runLine(command, false);
    } finally {
      this.nav.abort();
      resume();
      this.enteredVdom = entered;
      this.globalScope = wasGlobal;
      this.syncActiveVdom();
    }
  }

  private syncActiveVdom(): void {
    let active = this.enteredVdom;
    for (const frame of this.nav.frames()) {
      if (frame.kind !== 'object') continue;
      if (frame.object.spec.path.join(' ') !== 'vdom') continue;
      active = frame.object.key;
    }

    if (active !== 'root') this.globalScope = false;
    this.vdom = active;
    this.fw.setActiveVdom(active);
  }

  private refusal(line: string): string {
    const tokens = tokenize(line, FORTI_TOKENS);
    const object = this.nav.currentObject();

    if ((tokens[0] === 'set' || tokens[0] === 'unset' || tokens[0] === 'append'
      || tokens[0] === 'select' || tokens[0] === 'unselect')) {
      if (!object) return FortiMessages.setOutside(this.nav.currentTable());
      if (tokens[1] === undefined) return FortiMessages.incomplete('an attribute');

      const name = object.attribute(tokens[1]) ? tokens[1] : resolvePrefix(tokens[1],
        object.availableAttributes().filter(candidate => !candidate.readOnly).map(candidate => candidate.name)).name ?? tokens[1];
      const attribute = object.attribute(name);
      if (!attribute) {
        return FortiMessages.unknownAttribute(tokens[1], object.spec.path.join(' '));
      }
      if (attribute.readOnly) return FortiMessages.parseError(tokens[1]);
      if (attribute.unimplemented) {
        return FortiMessages.unimplemented(tokens[1], attribute.unimplemented);
      }
      if (!object.isAvailable(attribute)) {
        return FortiMessages.parseError(
          attribute.hiddenErrorAt === 'value' ? quotedContent(tokens[2] ?? tokens[1]) : tokens[1],
          `\`${tokens[1]}\` does not apply in the current configuration of this object.`);
      }
      if (tokens[0] === 'unset' && tokens.length > 2) return FortiMessages.parseError(tokens[2]);
      if (tokens[0] !== 'set' && !attribute.multiValue) {
        return FortiMessages.notMultiValue(tokens[0], tokens[1]);
      }
      if (tokens[0] === 'unset' && tokens.length > 2) return FortiMessages.parseError(tokens[2]);
      return this.nav.set(name, tokens.slice(2));
    }

    const canonical = this.canonicalWords(line);
    if (canonical[0] === 'execute') return this.executeVerb(canonical.slice(1).concat(tokens.slice(canonical.length)));

    if (tokens[0] === 'config' && object && !object.spec.scopeOnly && tokens.length > 2) {
      return FortiMessages.outsideTable('config');
    }
    if (tokens[0] === 'config' && !object && this.nav.currentTable()) return FortiMessages.outsideTable('config');
    if (tokens[0] === 'config') {
      if (KEYED_SIGNATURE_BRANCHES.includes(tokens.slice(1).join(' '))) return FortiMessages.incompleteConfigKey();
      return FortiMessages.unknownPath(tokens.slice(1).join(' '), 'config', firstUnknownWord(tokens.slice(1), (prefix) => this.tree.branchNames(prefix)));
    }
    if (tokens[0] === 'edit') {
      if (!object && this.nav.currentTable()) return this.nav.edit(tokens[1]);
      return object
        ? FortiMessages.notATable(object.spec.path.join(' '))
        : FortiMessages.outsideTable('edit');
    }
    if (tokens[0] === 'move') {
      const table = this.nav.currentTable();
      if (table && table.spec.verbs?.move === false) return FortiMessages.outsideTable('move');
      if (table && !table.spec.ordered && table.spec.verbs?.move !== true) {
        return FortiMessages.notOrdered('move', table.spec.path.join(' '));
      }
      return this.nav.move(tokens.slice(1));
    }
    if (tokens[0] === 'delete' || tokens[0] === 'purge' || tokens[0] === 'clone'
      || tokens[0] === 'rename') {
      const table = this.nav.currentTable();
      if (!table) return FortiMessages.outsideTable(tokens[0]);
      const gated = table.spec.verbs?.[tokens[0] as 'clone' | 'rename' | 'delete'];
      if (gated === false) return FortiMessages.outsideTable(tokens[0]);
      return this.applyTableVerb(tokens);
    }
    if (tokens[0] === 'next' || tokens[0] === 'abort') {
      return FortiMessages.outsideObject(tokens[0]);
    }
    if (tokens[0] === 'end') return this.leaveOneLevel();

    if (this.hasChildren(tokens[0])) {
      const code = this.canonicalWords(line)[0] === 'config' ? FORTI_CONFIG_RETURN : -61;
      return FortiMessages.parseError(this.offendingToken(tokens), undefined, code);
    }
    return FortiMessages.unknownCommand(this.motInconnu(tokens));
  }

  private hasChildren(word: string): boolean {
    return this.socle.suggestions(`${word} `, 'QUESTION_MARK').length > 0;
  }

  private offendingToken(tokens: readonly string[]): string {
    for (let at = 1; at < tokens.length; at++) {
      const prefix = `${tokens.slice(0, at).join(' ')} `;
      const known = this.socle.suggestions(prefix, 'QUESTION_MARK').filter(entry => !entry.isArgument);
      const word = tokens[at].toLowerCase();
      if (known.length === 0 || !known.some(entry => entry.value.toLowerCase().startsWith(word))) return tokens[at];
    }
    return tokens[tokens.length - 1];
  }

  private applyTableVerb(tokens: readonly string[]): string {
    switch (tokens[0]) {
      case 'delete': return this.nav.delete(tokens[1]);
      case 'purge': return this.nav.purge();
      case 'clone': return this.nav.clone(tokens.slice(1));
      case 'rename': return this.nav.rename(tokens.slice(1));
      default: return FORTI_COMMAND_FAIL;
    }
  }

  private commitContext(): FortiCommitContext {
    return {
      policy: this.fw.getPolicyStore(),
      localIn: this.fw.getLocalInPolicy(),
      localIn6: this.fw.getLocalInPolicy6(),
      dos: this.fw.getDosPolicy(),
      dos6: this.fw.getDosPolicy6(),
      objects: this.fw.getObjectStore(),
      device: this.commitDevice(),
      vdom: this.vdom,
      position: -1,
      restoring: this.fw.isRestoringConfiguration(),
    };
  }

  private commitDevice(): FortiCommitDevice {
    this.committedDevice ??= this.buildCommittedDevice();
    return this.committedDevice;
  }

  private buildCommittedDevice(): FortiCommitDevice {
    const device = buildCommitDevice(this.fw, this.tree);
    return {
      ...device,
      applyVdom: (name) => { device.applyVdom(name); this.vdomProperties()?.ensure(name); },
      removeVdom: (name) => { device.removeVdom(name); this.vdomProperties()?.remove(name); },
    };
  }

  private vdomProperties() {
    const spec = this.tree.spec(['system', 'vdom-property']);
    return spec === undefined ? undefined : this.tree.table(spec);
  }

  private seedVdomProperties(): void {
    const table = this.vdomProperties();
    if (table === undefined) return;
    for (const name of this.fw.vdomNames()) table.ensure(name);
  }

  private candidatesFor(targets: readonly string[]): readonly EnumValue[] {
    const out: EnumValue[] = [];
    const seen = new Set<string>();
    const push = (keyword: string, description: string): void => {
      if (seen.has(keyword)) return;
      seen.add(keyword);
      out.push({ keyword, description });
    };

    for (const target of targets) {
      const path = target.split(' ');
      const spec = this.tree.spec(path);
      for (const name of spec?.predefined ?? []) push(name, 'Predefined object.');

      for (const key of this.tree.existingKeys(path)) push(key, `Configured ${path[1] ?? target}.`);

      if (target === 'system interface') {
        for (const port of this.fw.getPortNames()) push(port, 'Physical interface.');
        for (const name of this.fw.getTunnelTable().phase1Names()) {
          if (this.fw.getTunnelTable().isTunnelInterface(name)) {
            push(name, 'IPsec tunnel interface.');
          }
        }
      }
      if (target === 'system interface') {
        for (const name of this.fw.greTunnelNames()) push(name, 'GRE tunnel interface.');
        push(sslVpnInterface(this.vdom), 'SSL VPN interface.');
      }
      if (target === 'system zone') {
        for (const zone of this.fw.getZoneTable().list()) push(zone.name, 'Security zone.');
      }
      if (target === 'firewall service custom' || target === 'firewall service group') {
        push('ALL', 'All services.');
      }
      if (target.startsWith('firewall schedule')) {
        for (const name of this.fw.getScheduleStore().names()) push(name, 'Schedule.');
      }
      if (target === 'firewall ippool') {
        for (const name of this.fw.getIpPools().names()) push(name, 'IP pool.');
      }
    }
    return out;
  }

  private referenceExists(target: string, name: string): boolean {
    if (name === 'any') return true;
    if (target === 'system vdom' && this.fw.vdomNames().includes(name)) return true;
    return this.candidatesFor([target]).some(c => c.keyword === name);
  }

  private show(rest: readonly string[], full: boolean): string {
    const asksFull = rest[0] === 'full' || rest[0] === 'full-configuration';
    const typed = asksFull ? rest.slice(1) : rest;
    const options = this.viewOptions(full || asksFull);

    const resolution = resolvePathWords(typed, (prefix) => this.tree.branchNames(prefix));
    if (resolution.ambiguous) {
      return FortiMessages.ambiguous(
        resolution.ambiguous.typed, resolution.ambiguous.candidates);
    }
    const words = resolution.words;

    if (words.length > 0 && this.editsInnerObject()) return FortiMessages.parseError(typed[0]);

    if (words.length === 0) {
      this.nav.settlePendingKey();
      const object = this.nav.currentObject();
      if (object && object.spec.path.join(' ') !== 'vdom') {
        const only = object.spec.kind === 'table' ? object.key : undefined;
        if (this.tree.spec(object.spec.path) === undefined) return renderNestedConfig(object, options).join('\n');
        return (renderPath(this.tree, object.spec.path, options, only) ?? []).join('\n');
      }
      const table = object ? null : this.nav.currentTable();
      if (table && this.tree.spec(table.spec.path) === undefined) return renderNestedTable(table, options).join('\n');
      if (table) return (renderPath(this.tree, table.spec.path, options) ?? []).join('\n');
      return this.configurationInSight(options).join('\n');
    }

    for (let take = Math.min(words.length, 4); take >= 1; take--) {
      const path = words.slice(0, take);
      const named = this.tree.spec(path);
      if (!named || !this.sees(named)) continue;
      const key = words[take] === undefined ? undefined : unquote(words[take]);
      const lines = renderPath(this.tree, path, options, key);
      if (lines === null) return FortiMessages.entryNotInTable(key ?? '');
      return lines.join('\n');
    }
    return FortiMessages.unknownPath(words.join(' '), 'show', firstUnknownWord(words, (prefix) => this.tree.branchNames(prefix)));
  }

  private editsInnerObject(): boolean {
    const object = this.nav.currentObject();
    return object !== undefined && object.spec.path.join(' ') !== 'vdom';
  }

  private get(typed: readonly string[]): string {
    if (typed.length === 0) {
      this.nav.settlePendingKey();
      const object = this.nav.currentObject();
      if (object && this.tree.spec(object.spec.path) === undefined) return renderObjectFields(object).join('\n');
      if (object) return renderGet(this.tree, object.spec.path, object.key)?.join('\n') ?? '';
      const table = this.nav.currentTable();
      if (table && this.tree.spec(table.spec.path) === undefined) return renderTableKeys(table).join('\n');
      if (table) return renderGet(this.tree, table.spec.path, undefined, this.viewOptions(false))?.join('\n') ?? '';
      return FortiMessages.incomplete('a path');
    }

    if (this.editsInnerObject()) return FortiMessages.parseError(typed[0]);

    const scopedTable = this.nav.currentTable();
    if (scopedTable && typed.length === 1) {
      const key = unquote(typed[0]);
      if (!scopedTable.has(key)) return FortiMessages.entryNotInTable(key);
      return renderGet(this.tree, scopedTable.spec.path, key)?.join('\n') ?? '';
    }

    const resolution = resolvePathWords(typed, (prefix) => [
      ...this.tree.branchNames(prefix),
      ...viewContinuations(FORTI_GET_VIEWS, prefix),
    ]);
    if (resolution.ambiguous) {
      return FortiMessages.ambiguous(
        resolution.ambiguous.typed, resolution.ambiguous.candidates);
    }
    const rest = resolution.words;

    const view = this.getView(rest);
    if (view !== null) return view;
    if (GET_SILENT_BRANCHES.includes(rest.join(' '))) return '';
    if (GET_INCOMPLETE_BRANCHES.includes(rest.join(' '))) return FortiMessages.incompleteObject();

    for (let take = Math.min(rest.length, 4); take >= 1; take--) {
      const path = rest.slice(0, take);
      const named = this.tree.spec(path);
      if (!named || !this.sees(named)) continue;
      const key = rest[take] === undefined ? undefined : unquote(rest[take]);
      if (key !== undefined && this.tree.spec(path)?.kind === 'table') return FortiMessages.parseError(rest[take]);
      if (key !== undefined && this.tree.spec(path)?.kind === 'object') {
        let at = take;
        let prefix: readonly string[] = path;
        while (rest[at] !== undefined && viewContinuations(FORTI_GET_VIEWS, prefix).includes(rest[at])) {
          prefix = [...prefix, rest[at]];
          at++;
        }
        if (rest[at] !== undefined) return FortiMessages.parseError(rest[at]);
      }
      const lines = renderGet(this.tree, path, key, this.viewOptions(false));
      if (lines === null) return FortiMessages.unknownKey(key ?? '');
      return lines.join('\n');
    }
    if (this.tree.branchNames(rest).length > 0 || viewContinuations(FORTI_GET_VIEWS, rest).length > 0) {
      return FortiMessages.incomplete('a path');
    }
    return FortiMessages.unknownPath(rest.join(' '), 'get', firstUnknownWord(rest, (prefix) => [
      ...this.tree.branchNames(prefix),
      ...viewContinuations(FORTI_GET_VIEWS, prefix),
    ]));
  }

  private adminSessionClock(): { stamp: (at: number) => string; now: () => number } {
    return {
      stamp: (at) => fortiLogStamp(this.fw, at),
      now: () => this.fw.now(),
    };
  }

  private getView(rest: readonly string[]): string | null {
    const path = rest.join(' ');

    if (path === 'system status') return this.systemStatus();
    const readOnlyList = READ_ONLY_GET_LISTS[path];
    if (readOnlyList !== undefined) return readOnlyList.join('\n');
    if (path === 'webfilter status') {
      return ['Locale       : english', ...['Web-filter', 'Antispam', 'Virus Outbreak Prevention'].flatMap(
        (service) => ['', `Service      : ${service}`, 'Status       : Disable'])].join('\n');
    }
    if (path === 'firewall proute') return listPolicyRoutes('policy', this.diagDeps());
    if (path === 'firewall proute6') return listPolicyRoutes('policy6', this.diagDeps());
    if (path === 'hardware cpu') return procCpuinfoLines(this.fw.getProfile().chassis.cpuCount).join('\n');
    if (path === 'hardware memory') return procMeminfoLines(this.fw.getSystemLoad()).join('\n');
    if (path === 'hardware status') {
      return [
        `Model name: ${platformName(this.fw.getProfile().model)}`,
        'ASIC version: not available',
        `CPU: ${VIRTUAL_CPU_NAME}`,
        `Number of CPUs: ${this.fw.getProfile().chassis.cpuCount}`,
        'RAM: 1993 MB',
        'Compact Flash: 2056 MB /dev/vda',
        'Hard disk: 30720 MB /dev/vdb',
        'USB Flash: not available',
      ].join('\n');
    }
    if (path === 'system performance status') {
      return renderPerformanceStatus({
        load: this.fw.getSystemLoad(),
        uptimeMs: this.fw.getUptimeMs(),
      });
    }

    if (path === 'vpn ssl monitor') return renderSslVpnMonitor(this.fw);
    if (path === 'vpn ike gateway' || path === 'vpn ike gateway list') return '';
    if (path === 'system source-ip' || path === 'system auto-update') return FortiMessages.incompleteObject();
    if (path === 'vpn status' || path === 'log fortianalyzer') return FortiMessages.incompleteObject();
    if (path === 'router info vrrp') return '';
    if (path === 'system fips-cc' || path === 'system ip-conflict status' || path === 'system ipv6-neighbor-cache') return '';
    if (path === 'system security-rating') return FortiMessages.incompleteObject();
    if (path === 'system ha-monitor') return 'monitor-vlan        : disable';
    if (path === 'system speed-test-setting') return 'latency-threshold   : 60\nmultiple-tcp-stream : 4';
    if (path === 'system fortiguard-log-service status') return 'FortiCloud info is unavailable.';
    if (path === 'router info multicast') return 'Command fail. Return code -9999';
    if (path === 'system source-ip status') {
      return [
        'The following services force their communication to use',
        'a specific source IP address:',
        '',
        '',
        '=======finished getting system source-ip status=======',
      ].join('\n');
    }
    if (path === 'vpn ipsec tunnel summary') {
      return renderVpnTunnelSummary(this.fw.getTunnelTable(), this.fw);
    }
    if (path.startsWith('vpn ipsec tunnel name ')) {
      const wanted = path.slice('vpn ipsec tunnel name '.length).trim();
      if (this.fw.getTunnelTable().getPhase1(wanted) === undefined) return '';
      return renderVpnTunnelList(this.fw.getTunnelTable(), this.fw.now(), this.fw, wanted);
    }
    if (path === 'vpn ipsec tunnel details' || path === 'vpn ipsec tunnel name') {
      return renderVpnTunnelList(this.fw.getTunnelTable(), this.fw.now(), this.fw);
    }
    if (path === 'system fortiguard-service status') {
      return renderFortiguardServiceStatus();
    }
    if (path === 'system arp') {
      return renderArpTable(this.fw.getArpService(), this.fw.now(), this.vdom);
    }
    if (path === 'system session status') {
      return renderSessionCount(this.fw.getSessionTable().view().find(session => sessionFamily(session) === 'ipv4').length);
    }
    if (path === 'vpn ipsec stats crypto') return renderIpsecCryptoStats(this.fw.getTunnelTable());
    if (path === 'router info kernel') return renderKernelRoutes(this.fw);
    if (path === 'router info rip database') return renderRipDatabase(this.fw.getRouting().ripDatabase());
    if (path === 'firewall vendor-mac-summary') return 'Version: 0000100210\nTimestamp: 202403260900\nTotal number of MAC Ranges: 12904';
    if (path === 'system auto-update status') return renderAutoUpdateStatus(fortiSystemTime(this.fw, this.fw.now()));
    if (path === 'system ha-nonsync-csum') return renderConfigurationChecksums('ha-nonsync', this.fw.getHa().configurationDigest());
    if (path === 'system mgmt-csum') return renderConfigurationChecksums('mgmt', this.fw.getHa().configurationDigest());
    if (path === 'system performance firewall packet-distribution') return renderPacketDistribution(this.fw.packetDistribution());
    if (path === 'router info bfd neighbor') return renderBfdNeighbors(this.fw);
    if (path === 'vpn ipsec stats tunnel') {
      return renderIpsecTunnelStats(this.fw.getTunnelTable(), this.fw);
    }
    if (path === 'system admin list') {
      return renderAdminSessionList(this.fw.getAdminSessions().list(),
        this.adminSessionClock(), (user) => this.fw.getAccessMatrix().getAdmin(user)?.profile ?? '');
    }
    if (path === 'system admin status') {
      return renderAdminSessionStatus(this.fw.getAdminSessions().newest(),
        this.adminSessionClock(), (user) => this.fw.getAccessMatrix().getAdmin(user)?.profile ?? '');
    }
    if (path === 'system session-info ttl') {
      return renderSessionTtl(this.fw.getSessionTtl());
    }
    if (path === 'system session list') {
      return renderSessionSummary(
        this.fw.getSessionTable().view().find(session => sessionFamily(session) === 'ipv4'), this.fw.now());
    }
    if (path === 'hardware nic' || path.startsWith('hardware nic ')) {
      return this.diagnose(['hardware', 'deviceinfo', 'nic',
        ...rest.slice(2)]);
    }
    if (path === 'system ha status') {
      return renderHaStatus(this.fw.getHa(), {
        model: this.fw.getProfile().model,
        hostname: this.fw.getName(),
        now: this.fw.now(),
        localStamp: (at) => fortiLogStamp(this.fw, at),
      });
    }
    if (path === 'system interface') {
      return renderInterfaceSummary(this.interfaceStatusFacts());
    }
    if (path === 'system interface physical') {
      return renderInterfacePhysical(this.interfaceStatusFacts());
    }
    if (path === 'router info routing-table' || path === 'router info ospf' || path === 'router info bgp') {
      return `Command fail. Return code -9999`;
    }
    if (path === 'system session') return '';
    if (path === 'user adgrp') return '';
    if (path === 'router info ospf neighbor') {
      if (this.fw.getRouting().ospfStatus() === null) return '';
      return renderOspfNeighbors(this.fw.getRouting().ospfNeighbors());
    }
    if (path === 'router info ospf status') {
      const facts = this.fw.getRouting().ospfStatus();
      return facts === null ? OSPF_NOT_RUNNING : renderOspfStatus(facts);
    }
    if (path === 'router info ospf database' || path === 'router info ospf database brief') {
      const facts = this.fw.getRouting().ospfDatabase();
      return facts === null ? OSPF_NOT_RUNNING : renderOspfDatabase(facts);
    }
    if (path === 'router info ospf interface' || path.startsWith('router info ospf interface ')) {
      return this.ospfInterfaceView(path.slice('router info ospf interface'.length).trim());
    }
    if (path === 'router info routing-table details') {
      return renderRoutingTable(this.fw.getRouteTable(), 'all', this.fw.getMonotonicClockMs());
    }
    if (path.startsWith('router info routing-table details ')) {
      return renderRoutingDetails(this.fw.getRouteTable(), path.slice('router info routing-table details'.length).trim());
    }
    if (path.startsWith('router info routing-table ')) {
      const view = path.slice('router info routing-table '.length);
      if (view !== 'all' && view !== 'static' && view !== 'connected'
        && view !== 'database' && view !== 'ospf' && view !== 'rip'
        && view !== 'bgp') return null;
      return renderRoutingTable(this.fw.getRouteTable(), view, this.fw.getMonotonicClockMs());
    }
    if (path === 'router info6 routing-table') {
      return this.ipv6RoutingTableView('all');
    }
    const table6 = /^router info6 routing-table (static|connected|ospf)$/.exec(path);
    if (table6) return this.ipv6RoutingTableView(table6[1] as Ipv6RoutingView);
    if (path === 'router info6 ospf' || path.startsWith('router info6 ospf ')) {
      return this.ospf6View(path.slice('router info6 ospf'.length).trim());
    }
    if (path === 'router info bgp summary') {
      const facts = this.fw.getRouting().getBgp().summaryFacts();
      return facts.localAs === 0 ? '' : renderBgpSummary(facts);
    }
    if (path === 'router info bgp neighbors') {
      const facts = this.fw.getRouting().getBgp().summaryFacts();
      return facts.neighbours.length === 0 ? '% No neighbor exist' : renderBgpNeighbors(facts);
    }
    const table = /^router info bgp network(?: (\d{1,3}(?:\.\d{1,3}){3})(?:\/(\d{1,2}))?)?$/.exec(path);
    if (table) return this.bgpNetworkView(table[1], table[2] === undefined ? undefined : Number(table[2]));
    const exchanged = /^router info bgp neighbors (\d{1,3}(?:\.\d{1,3}){3}) (advertised-routes|received-routes|routes)$/.exec(path);
    if (exchanged) return this.bgpExchangeView(exchanged[1], exchanged[2]);
    const single = /^router info bgp neighbors (\d{1,3}(?:\.\d{1,3}){3})$/.exec(path);
    if (single) {
      const facts = this.fw.getRouting().getBgp().summaryFacts();
      if (!facts.neighbours.some(peer => peer.address === single[1])) return null;
      return renderBgpNeighbors({ ...facts, neighbours: facts.neighbours.filter(peer => peer.address === single[1]) });
    }
    return null;
  }

  private ospf6View(view: string): string | null {
    const ospf6 = this.fw.getRouting().getOspf6();
    const running = ospf6.getEngine() !== null;
    const [name, selected] = view.split(' ');
    switch (name) {
      case '': case 'status': {
        const facts = ospf6.status();
        return facts === null ? '' : renderOspf6Status(facts, this.vdom);
      }
      case 'neighbor': {
        if (!running) return '';
        const neighbors = ospf6.neighbors();
        return selected === undefined ? renderOspf6Neighbors(neighbors, this.vdom)
          : renderOspf6NeighborDetail(neighbors.filter((entry) => entry.routerId === selected), this.vdom);
      }
      case 'interface': {
        const interfaces = ospf6.interfaces().filter((entry) => selected === undefined || entry.name === unquote(selected));
        return renderOspf6Interfaces(interfaces, this.vdom);
      }
      case 'topology': return running ? renderOspf6Topology(ospf6.topology(), this.vdom) : '';
      case 'route': return running ? renderOspf6Routes(ospf6.routes(), this.vdom) : '';
      default: return null;
    }
  }

  private ipv6RoutingTableView(view: Ipv6RoutingView): string {
    const engine = this.fw.getIpv6().dataPlane();
    const vdom = this.vdom;
    const usable = engine.getRoutingTable().filter(route =>
      this.fw.getPort(route.iface)?.getIsUp() !== false && this.fw.getVdomRegistry().vdomOfInterface(route.iface) === vdom);
    const now = engine.neighborCacheNow();
    const attached = view === 'ospf' ? this.fw.getRouting().getOspf6().attachedNetworks() : [];
    return renderIpv6RoutingTable([...usable, ...attached], now, vdom, now - this.fw.getUptimeMs(), view);
  }

  private bgpNetworkView(network: string | undefined, prefixLength: number | undefined): string {
    const bgp = this.fw.getRouting().getBgp();
    if (!bgp.getConfig().enabled) return '';
    const paths = bgp.pathTable();
    if (network === undefined) {
      return paths.length === 0 ? '' : renderBgpPaths(bgp.routerId(), bgp.tableVersion(), paths.map(path => listedPath(path)));
    }
    const wanted = paths.filter(path => path.network === network && (prefixLength === undefined || path.prefixLength === prefixLength));
    if (wanted.length === 0) return '% Network not in table';
    return renderBgpPrefix(wanted, bgp.peersReceiving(wanted[0].network, wanted[0].prefixLength), bgp.routerId());
  }

  private bgpExchangeView(peer: string, view: string): string {
    const bgp = this.fw.getRouting().getBgp();
    const internal = bgp.getConfig().neighbours.find(candidate => candidate.ip === peer)?.remoteAs === bgp.getConfig().asn;
    if (view === 'advertised-routes') {
      const facts = bgp.advertisedRoutes(peer);
      if (facts === null) return '% No such neighbor or address family';
      if (facts.routes.length === 0) return `% No prefix for neighbor ${peer}`;
      return renderBgpPaths(facts.routerId, facts.tableVersion, facts.routes.map(({ nlri, attrs }) => ({
        ...nlri, nextHop: attrs.nextHop, med: attrs.med, localPref: attrs.localPref, weight: 0, asPath: attrs.asPath, origin: attrs.origin, best: true, internal,
      })));
    }
    if (view === 'received-routes' && !bgp.keepsReceived(peer)) {
      return bgp.pathsFrom(peer, 'received') === null ? '% No such neighbor or address family' : '% Inbound soft reconfiguration not enabled';
    }
    const paths = bgp.pathsFrom(peer, view === 'routes' ? 'accepted' : 'received');
    if (paths === null) return '% No such neighbor or address family';
    if (paths.length === 0) return `% No prefix for neighbor ${peer}`;
    return renderBgpPaths(bgp.routerId(), bgp.tableVersion(), paths.map(path => listedPath(path)));
  }

  private ospfInterfaceView(name: string): string | null {
    const declared = this.fw.getRouting().ospfInterfaces();
    if (name.length === 0) {
      return declared.length === 0 ? OSPF_NOT_RUNNING : renderOspfInterfaces(declared);
    }

    const wanted = unquote(name);
    const found = declared.find(iface => iface.name === wanted);
    if (found) return renderOspfInterfaces([found]);
    if (this.fw.getPort(wanted) === undefined
      && this.fw.listL3Interfaces().every(iface => iface.name !== wanted)) return null;

    return renderOspfInterfaces([outsideOspf(wanted, this.fw.getPort(wanted) !== undefined)]);
  }

  private interfaceStatusFacts(): InterfaceStatusFacts[] {
    return this.fw.listL3Interfaces()
      .filter((iface) => this.assignedVdoms() === null || this.fw.vdomOfInterface(iface.name) === this.vdom)
      .map((iface) => {
      const port = this.fw.getPort(iface.name);
      const linked = port !== undefined && port.isConnected() && port.isOperationallyUp();
      return {
        name: iface.name,
        mode: this.interfaceSetting(iface.name, 'mode') ?? 'static',
        ip: `${iface.ip ?? '0.0.0.0'} ${iface.mask ?? '0.0.0.0'}`,
        ipv6: '::/0',
        status: iface.up ? 'up' : 'down',
        speed: linked && port !== undefined
          ? `${port.getNegotiatedSpeed()}Mbps (Duplex: ${port.getNegotiatedDuplex()})`
          : 'n/a',
        type: this.isTunnelInterface(iface.name) ? 'tunnel' : this.interfaceSetting(iface.name, 'type') ?? 'physical',
        srcCheck: this.interfaceSetting(iface.name, 'src-check') ?? 'enable',
        dropOverlappedFragment:
          this.interfaceSetting(iface.name, 'drop-overlapped-fragment') ?? 'disable',
        dropFragment: this.interfaceSetting(iface.name, 'drop-fragment') ?? 'disable',
        physical: port !== undefined,
      };
    });
  }

  private isTunnelInterface(name: string): boolean {
    return this.fw.tunnelBoundInterface(name) !== undefined || this.fw.greTunnelNames().includes(name);
  }

  private interfaceSetting(name: string, attribute: string): string | undefined {
    const spec = this.tree.spec(['system', 'interface']);
    if (!spec) return undefined;
    return this.tree.table(spec).get(name)?.effective(attribute)[0];
  }

  private haModeText(): string {
    const mode = this.fw.getHa().getConfiguration().mode;
    if (mode === 'standalone') return 'standalone';
    const role = this.fw.getHa().role() === 'master'
      ? ROLE_LABEL.master : ROLE_LABEL.slave;
    return `${mode}, ${role.toLowerCase()}`;
  }

  private clusterFacts(): SystemClusterFacts | undefined {
    const ha = this.fw.getHa();
    if (ha.getConfiguration().mode === 'standalone') return undefined;
    const records = ha.elections();
    const last = records[records.length - 1];
    return {
      uptimeMs: ha.uptimeMs(),
      stateChangeTime: last === undefined
        ? 'N/A' : fortiLogStamp(this.fw, last.at),
    };
  }

  private systemStatus(): string {
    const settings = this.tree.setting('system settings', 'opmode')[0] ?? 'nat';
    const vdomMode = this.tree.setting('system global', 'vdom-mode')[0] ?? 'no-vdom';

    const load = this.fw.getSystemLoad();
    const memoryMb = Math.round(load.memory().totalKib / 1024);
    return renderSystemStatus({
      model: this.fw.getProfile().model,
      version: FORTIOS_PROFILE.defaultVersion,
      build: FORTI_FIRMWARE.build,
      buildDate: FORTI_FIRMWARE.buildDate,
      branch: FORTI_FIRMWARE.branch,
      versionSuffix: fortiVersionSuffix(FORTI_FIRMWARE),
      x86_64: FORTI_FIRMWARE.x86_64,
      fortiguard: renderFortiguardStatusLines(this.fw.getFortiGuard().list(),
        at => fortiMinuteStamp(this.fw, at)),
      fipsCcMode: this.tree.setting('system fips-cc', 'status')[0] ?? 'disable',
      lastRebootReason: this.fw.lastRebootReason(),
      serial: this.serialNumber(),
      hostname: this.fw.getName(),
      operationMode: settings === 'transparent' ? 'Transparent' : 'NAT',
      vdom: this.vdom,
      maxVdoms: this.fw.maxVdoms(),
      vdomsInNat: this.fw.vdomNames().filter(name => this.fw.operationMode(name) !== 'transparent').length,
      vdomsInTransparent: this.fw.vdomNames().filter(name => this.fw.operationMode(name) === 'transparent').length,
      vdomConfiguration: vdomMode === 'no-vdom' ? 'disable' : 'enable',
      haMode: this.haModeText(),
      cluster: this.clusterFacts(),
      licenseStatus: 'Valid',
      vmCpus: load.cpuCount(),
      vmCpusAllowed: load.cpuCount(),
      vmMemoryMb: memoryMb,
      vmMemoryMbAllowed: memoryMb,
      logDisk: this.fw.getProfile().logDisk === undefined
        ? 'Not available' : 'Available',
      systemTime: fortiSystemTime(this.fw),
    });
  }

  private serialNumber(): string { return this.fw.serialNumber(); }

  private diagDeps() {
    return {
      fw: this.fw,
      state: this.diagnostics,
      vdom: () => this.vdom,
      logFormat: () => this.logFormat(),
      logContext: () => this.logContext(),
      configTree: () => this.tree,
    };
  }

  private diagnose(rest: readonly string[]): string {
    if (rest[0] === 'sys' && rest[1] === 'sdwan' && this.fw.sdwanProbingDue()) {
      this.pendingAsync = this.fw.catchUpSdwanProbing().then(() => runDiagnose(rest, this.diagDeps()));
      return '';
    }
    if (rest[0] === 'test' && rest[1] === 'authserver') return this.answerNowOrLater(diagnoseAuthserver(rest.slice(2), this.diagDeps()));
    return runDiagnose(rest, this.diagDeps());
  }

  private answerNowOrLater(answer: DiagnosticAnswer): string {
    if (typeof answer === 'string') return answer;
    this.pendingAsync = answer.awaiting;
    return '';
  }

  private tftpTarget(
    destination: string | undefined, server: string | undefined,
  ): IPAddress | string {
    if (destination === undefined) return FortiMessages.incomplete('a destination');
    if (destination !== 'tftp') {
      return FortiMessages.commandFail(
        `destination "${destination}" is not available; this unit has no USB port `
        + 'and no FTP client.');
    }
    if (server === undefined) return FortiMessages.incomplete('a TFTP server address');
    try { return new IPAddress(server); }
    catch {
      return FortiMessages.valueError(
        server, 'a TFTP server address is an IPv4 address.');
    }
  }

  private tftpClient(address: IPAddress): TftpClientSession {
    return new TftpClientSession(
      this.fw.getUdpEndpoint(), address, undefined,
      TFTP_EXPORT_TIMEOUT_MS, TFTP_EXPORT_MAX_RETRIES);
  }

  private executeBackup(rest: readonly string[]): string {
    if (rest[0] !== 'config' && rest[0] !== 'full-config') {
      return rest[0] === undefined
        ? FortiMessages.incompleteSubcommand('what to back up')
        : FortiMessages.unknownAction(`backup ${rest[0]}`);
    }
    if (rest[1] === 'flash') {
      const text = this.wholeConfiguration({ full: rest[0] === 'full-config' }).join('\n');
      this.fw.recordConfigRevision(this.fw.getAdminSessions().newest()?.username ?? 'admin', rest.slice(2).join(' '), text);
      return '';
    }
    if (rest[1] === 'tftp' && rest.length < 4) return `Not enough input arguments.\nCommand fail. Return code -56`;
    const [destination, file, server, password] = rest.slice(1);
    const address = this.tftpTarget(destination, server);
    if (typeof address === 'string') return address;
    if (file === undefined) return FortiMessages.incomplete('a file name');

    const clear = this.wholeConfiguration({ full: rest[0] === 'full-config' }).join('\n');
    const text = password === undefined ? clear : encryptConfig(clear, password);
    this.pendingAsync = this.tftpClient(address).put(file, text).then(result => (
      result.ok ? '' : FortiMessages.commandFail(
        `the TFTP server at ${server} did not take "${file}" `
        + `(${result.error ?? 'Timed out'}).`)));
    return '';
  }

  private executeRestore(rest: readonly string[]): string {
    if (rest[0] !== 'config') {
      return rest[0] === undefined
        ? FortiMessages.incompleteSubcommand('what to restore')
        : FortiMessages.unknownAction(`restore ${rest[0]}`);
    }
    if (rest[1] === 'flash') return this.restoreRevision(rest[2]);
    const [destination, file, server, password] = rest.slice(1);
    const address = this.tftpTarget(destination, server);
    if (typeof address === 'string') return address;
    if (file === undefined) return FortiMessages.incomplete('a file name');

    this.pendingAsync = this.tftpClient(address).get(file).then(result => {
      if (!result.ok || result.content === undefined) {
        return FortiMessages.commandFail(
          `the TFTP server at ${server} did not give "${file}" `
          + `(${result.error ?? 'Timed out'}).`);
      }
      const clear = this.restorableText(result.content, file, password);
      if (typeof clear !== 'string') return clear.refusal;
      this.factoryReset();
      this.absorbClusterConfiguration(clear);
      return '';
    });
    return '';
  }

  private restoreRevision(raw: string | undefined): string {
    if (raw === undefined) return FortiMessages.incomplete('a revision id');
    const id = Number.parseInt(raw, 10);
    const revision = Number.isFinite(id)
      ? this.fw.getRevisions().get(id) : undefined;
    if (!revision) {
      return FortiMessages.commandFail(`revision ${raw} does not exist.`);
    }
    this.factoryReset();
    this.absorbClusterConfiguration(revision.text);
    return '';
  }

  private executeRevision(rest: readonly string[]): string {
    const [action, target, raw] = rest;
    if (action !== 'list' && action !== 'delete') {
      return action === undefined
        ? FortiMessages.incompleteSubcommand('list or delete')
        : FortiMessages.unknownAction(`revision ${action}`);
    }
    if (target !== 'config') {
      return target === undefined
        ? FortiMessages.incompleteSubcommand('config')
        : FortiMessages.unknownAction(`revision ${action} ${target}`);
    }

    if (action === 'list') {
      return renderRevisionList(this.fw.getRevisions().list(), this.fw.localNow());
    }

    if (raw === undefined) return FortiMessages.incomplete('a revision id');
    const id = Number.parseInt(raw, 10);
    if (!Number.isFinite(id) || !this.fw.getRevisions().remove(id)) {
      return FortiMessages.commandFail(`revision ${raw} does not exist.`);
    }
    return '';
  }

  private restorableText(
    content: string, file: string, password: string | undefined,
  ): string | { refusal: string } {
    if (!isEncryptedConfig(content)) {
      return password === undefined ? content : { refusal: FortiMessages.commandFail(
        `"${file}" is not encrypted; restoring it takes no password.`) };
    }
    if (password === undefined) {
      return { refusal: FortiMessages.commandFail(
        `"${file}" is encrypted; restoring it takes the backup password.`) };
    }
    const clear = decryptConfig(content, password);
    return clear === null
      ? { refusal: FortiMessages.commandFail(
        `"${file}" did not decrypt; the backup password is wrong or the file is damaged.`) }
      : clear;
  }

  factoryReset(): void {
    const store = this.fw.getCertificateStore();
    const factoryCertificates = store.localNames()
      .map((name) => store.local(name))
      .filter((entry) => entry !== undefined && entry.source === 'factory');
    const factoryAuthorities = store.authorityNames()
      .map((name) => store.authority(name))
      .filter((entry) => entry !== undefined && factoryCertificates.some((certificate) => certificate?.name === entry.name));
    this.nav.abort();
    this.nav.deleteEveryObject();
    for (const entry of factoryCertificates) if (entry && !store.hasLocal(entry.name)) store.setLocal(entry);
    for (const entry of factoryAuthorities) if (entry && store.authority(entry.name) === undefined) store.setAuthority(entry);
    this.tree.clear();
    this.vdom = 'root';
    this.globalScope = false;
    for (const path of this.tree.specPaths()) {
      const spec = this.tree.spec(path);
      if (spec) this.nav.commitDefaults(spec);
    }
    this.tree.clear();
    seedPredefinedConfig(this.tree);
    this.fw.applyFactoryIdentity();
    this.seedFactoryCertificates();
    this.seedFactoryAdmin();
    this.seedFactoryVdoms();
    this.seedVdomProperties();
    this.seedChassisInterfaces();
    const interfaces = this.tree.spec(['system', 'interface']);
    if (interfaces) this.nav.commitEntries(interfaces);
    this.commitFactoryEntries();
  }

  private batchControlWords(line: string): readonly string[] | null {
    const words = line.split(/\s+/).filter(Boolean);
    if (words.length < 2) return null;
    if (!'execute'.startsWith(words[0])) return null;
    if (resolvePrefix(words[1], executeNames(this.cliScope())).name !== 'batch') return null;
    return words.slice(2);
  }

  private executeBatch(rest: readonly string[]): string {
    if (rest.length === 0) return FortiMessages.incompleteSubcommand('a batch operation');
    const resolved = resolvePrefix(rest[0], executeOptionNames('batch'));
    if (resolved.name === undefined) {
      return resolved.candidates.length > 1
        ? FortiMessages.ambiguous(rest[0], resolved.candidates)
        : FortiMessages.unknownAction(`batch ${rest[0]}`);
    }
    switch (resolved.name) {
      case 'start':
        if (!this.batch.running()) this.batch.start();
        return BATCH_ENTERED;
      case 'end':
        this.batch.end(queued => this.runLine(queued, false));
        return BATCH_EXITED;
      case 'lastlog':
        return renderBatchLog(this.batch.lastLog());
      default:
        return this.batch.running() ? BATCH_STATUS_RUNNING : BATCH_STATUS_STOPPED;
    }
  }


  private executeEraseDisk(rest: readonly string[]): string {
    const disk = this.fw.getProfile().logDisk;
    if (disk === undefined) return NO_LOG_DISK;
    if (rest.length === 0) return FortiMessages.incompleteSubcommand('a disk name');
    if (rest[0] !== disk.label) {
      return FortiMessages.valueError(rest[0],
        `this unit has one disk, ${disk.label}.`);
    }
    return this.appliquerAlimentation('erase-disk');
  }

  private executeDisk(rest: readonly string[]): string {
    if (rest.length === 0) return FortiMessages.incompleteSubcommand('a disk operation');
    const resolved = resolvePrefix(rest[0], executeOptionNames('disk'));
    if (resolved.name === undefined) {
      return resolved.candidates.length > 1
        ? FortiMessages.ambiguous(rest[0], resolved.candidates)
        : FortiMessages.unknownAction(`disk ${rest[0]}`);
    }

    const disk = this.fw.getProfile().logDisk;
    if (disk === undefined) return NO_LOG_DISK;
    if (resolved.name === 'list') {
      return renderDiskList(disk, this.fw.serialNumber(), this.fw.logDiskUsedBytes());
    }
    if (rest[1] === undefined) return FortiMessages.incomplete('a partition reference');
    if (rest[1] !== String(disk.partitionRef)) {
      return FortiMessages.valueError(rest[1],
        `this unit has one partition, reference ${disk.partitionRef}.`);
    }
    if (resolved.name === 'format') return this.appliquerAlimentation('formatlogdisk');
    this.fw.rebootNow();
    return renderScanRequest(disk);
  }

  private executeCfg(rest: readonly string[]): string {
    if (rest.length === 0) return FortiMessages.incompleteSubcommand('`save` or `reload`');
    const resolved = resolvePrefix(rest[0], executeOptionNames('cfg'));
    if (resolved.name === undefined) {
      return resolved.candidates.length > 1
        ? FortiMessages.ambiguous(rest[0], resolved.candidates)
        : FortiMessages.unknownAction(`cfg ${rest[0]}`);
    }

    const saved = this.fw.getSavedConfiguration();
    if (resolved.name === 'save') {
      return saved.save(this.fw.getRunningConfig())
        ? 'config saved.' : 'no config to be saved.';
    }

    const text = saved.text();
    if (text === null) return 'no config to be reloaded.';
    this.factoryReset();
    this.absorbClusterConfiguration(text);
    this.fw.rebootNow();
    return 'configs reloaded. system will reboot.';
  }

  private executeVdomLicense(rest: readonly string[]): string {
    if (rest.length === 0) return FortiMessages.incomplete('a license key');
    if (!/^[0-9A-Za-z]{32}$/.test(rest[0])) {
      return FortiMessages.valueError(rest[0],
        'a VDOM license key is a 32-character string supplied by Fortinet.');
    }
    return FortiMessages.unimplementedAction('upd-vd-license',
      'the tier it grants — 25, 50, 100 or 500 domains on top of the base '
      + `${this.fw.maxVdoms()} — is encoded inside the key, and only Fortinet's `
      + 'own licence server decodes it, so this build cannot tell which one you '
      + 'bought.');
  }

  private executeSetSystem(rest: readonly string[]): string {
    if (rest.length === 0) return FortiMessages.incompleteSubcommand('`system session filter`');
    if (rest[0] !== 'system' || rest[1] !== 'session' || rest[2] !== 'filter') {
      return FortiMessages.unknownAction(`set ${rest.join(' ')}`);
    }
    return runSessionFilter(rest.slice(3), this.diagDeps().state.sessionFilter, true);
  }

  private executeSyncSession(): string {
    const ha = this.fw.getHa();
    if (ha.getConfiguration().mode === 'standalone') {
      return FortiMessages.commandFail('this unit is not part of a cluster.');
    }
    if (!ha.getConfiguration().sessionPickup) {
      return FortiMessages.commandFail(
        'session synchronisation needs `set session-pickup enable`.');
    }
    return ha.requestSynchronisation()
      ? '' : FortiMessages.commandFail('no response from the cluster.');
  }

  private executeCertificateGenerate(rest: readonly string[]): string {
    if (rest[0] !== 'rsa') {
      return rest[0] === undefined
        ? FortiMessages.incomplete('a key algorithm')
        : FortiMessages.unimplementedAction(`vpn certificate local generate ${rest[0]}`,
          'this build generates RSA requests only.');
    }
    const [name, size, subject, country, state, city, org, unit, email, san] = rest.slice(1).map(unquote);
    if (name === undefined || size === undefined || subject === undefined) {
      return FortiMessages.incomplete(
        'a certificate name, a key size and a subject');
    }
    if (!/^[0-9A-Za-z_-]+$/.test(name)) {
      return FortiMessages.valueError(name,
        'a certificate name holds only letters, digits, `-` and `_`.');
    }
    const store = this.fw.getCertificateStore();
    if (store.local(name) || store.request(name)) {
      return FortiMessages.commandFail(`certificate "${name}" already exists.`);
    }
    const keySize = Number.parseInt(size, 10);
    if (!CERTIFICATE_KEY_SIZES.includes(keySize)) {
      return FortiMessages.valueError(size,
        `a key size is one of ${CERTIFICATE_KEY_SIZES.join(', ')}.`);
    }

    const distinguished = distinguishedName(
      { subject, country, state, city, org, unit, email });
    const keys = PkiKeyPair.generate('rsa', keySize);
    const csr = buildCertificateRequest(distinguished, keys,
      san === undefined || san.length === 0 ? undefined : san.split(','));

    store.setRequest({
      name, subject: distinguished, keySize,
      publicKey: keys.publicKey,
      privateKey: keys.privateKey,
      privateKeyPem: privateKeyToPem(keys.privateKey),
      csrPem: csrToPem(csr),
    });
    return '';
  }

  private tftpClientFor(server: string): TftpClientSession | string {
    let address: IPAddress;
    try { address = new IPAddress(server); }
    catch {
      return FortiMessages.valueError(server, 'a TFTP server address is an IPv4 address.');
    }
    return new TftpClientSession(
      this.fw.getUdpEndpoint(), address, undefined,
      TFTP_EXPORT_TIMEOUT_MS, TFTP_EXPORT_MAX_RETRIES);
  }

  private executeCertificateImport(rest: readonly string[], kind: 'local' | 'ca'): string {
    const [destination, file, server, format, ...passphrase] = rest;
    if (destination !== 'tftp') {
      return destination === undefined
        ? FortiMessages.incompleteSubcommand('`tftp`')
        : FortiMessages.unimplementedAction(
          `vpn certificate ${kind} import ${destination}`,
          'this build imports over TFTP only.');
    }
    if (file === undefined || server === undefined) {
      return FortiMessages.incomplete('a file name and a TFTP server address');
    }
    if (kind === 'local' && format !== undefined && format !== 'cer' && format !== 'p12') {
      return FortiMessages.valueError(format, 'the file type is `cer` or `p12`.');
    }

    const client = this.tftpClientFor(server);
    if (typeof client === 'string') return client;

    this.pendingAsync = client.get(file).then((result) => {
      if (!result.ok || result.content === undefined) {
        return FortiMessages.commandFail(
          `the TFTP server at ${server} did not give "${file}" `
          + `(${result.error ?? 'Timed out'}).`);
      }
      if (format === 'p12') return this.adoptPkcs12(file, result.content, unquote(passphrase[0] ?? ''));
      return kind === 'local'
        ? this.adoptSignedCertificate(result.content)
        : this.adoptAuthority(result.content);
    });
    return '';
  }

  private adoptSignedCertificate(pem: string): string {
    const certificate = pemToCert(pem);
    if (!certificate) return FortiMessages.commandFail('the file is not a certificate.');

    const store = this.fw.getCertificateStore();
    const name = store.requestNames().find(
      candidate => store.request(candidate)?.publicKey.material
        === certificate.publicKey.material);
    if (name === undefined) {
      return FortiMessages.commandFail(
        'no pending certificate request matches this certificate.');
    }
    const pending = store.request(name)!;
    store.setLocal({
      name,
      certificate,
      privateKey: pending.privateKey,
      certificatePem: pem,
      privateKeyPem: pending.privateKeyPem,
      source: 'user',
    });
    store.removeRequest(name);
    this.declareLocalCertificate(name, pem, pending.privateKeyPem, 'user');
    return '';
  }

  private adoptPkcs12(file: string, content: string, password: string): string {
    const opened = decodePkcs12(binaryStringToBytes(content), password);
    if ('error' in opened) {
      return FortiMessages.commandFail(opened.error === 'bad-password'
        ? 'the password does not open this PKCS #12 file.' : 'the file is not a PKCS #12 file.');
    }
    const { key, certificates } = opened.contents;
    const certificate = certificates.find(candidate => key !== undefined && privateKeyPairsWith(candidate.publicKey, key));
    if (key === undefined || certificate === undefined) return FortiMessages.commandFail('the file holds no certificate with its private key.');

    const name = file.replace(/^.*\//, '').replace(/\.[^.]*$/, '');
    const certificatePem = certToPem(certificate);
    const privateKeyPem = privateKeyToPem(key);
    this.fw.getCertificateStore().setLocal({ name, certificate, privateKey: key, certificatePem, privateKeyPem, source: 'user' });
    this.declareLocalCertificate(name, certificatePem, privateKeyPem, 'user');
    return '';
  }

  private adoptAuthority(pem: string): string {
    const certificate = pemToCert(pem);
    if (!certificate) return FortiMessages.commandFail('the file is not a certificate.');

    const store = this.fw.getCertificateStore();
    let index = 1;
    while (store.authority(`CA_Cert_${index}`)) index++;
    const name = `CA_Cert_${index}`;
    store.setAuthority({ name, certificate, certificatePem: pem, trusted: true });
    this.declareAuthority(name, pem);
    return '';
  }

  private executeCrlImport(rest: readonly string[]): string {
    const [verb, source, name] = rest;
    if (verb !== 'import') return verb === undefined ? FortiMessages.incompleteSubcommand('`import`') : FortiMessages.parseError(verb);
    if (source !== 'auto') return source === undefined ? FortiMessages.incompleteSubcommand('`auto`') : FortiMessages.parseError(source);
    if (name === undefined) return FortiMessages.incomplete('a CRL name');
    const known = this.fw.getCrlPolicy().source(unquote(name));
    if (known === undefined) return FortiMessages.commandFail(`CRL "${unquote(name)}" does not exist.`);
    return this.fw.updateCrl(known.name) ? '' : FortiMessages.commandFail(`no CRL could be read from "${known.httpUrl}".`);
  }

  private executeCertificate(rest: readonly string[]): string {
    if (rest[0] === 'local' && rest[1] === 'generate') {
      return this.executeCertificateGenerate(rest.slice(2));
    }
    if (rest[1] === 'import' && (rest[0] === 'local' || rest[0] === 'ca')) {
      return this.executeCertificateImport(rest.slice(2), rest[0]);
    }
    if (rest[0] === 'crl') return this.executeCrlImport(rest.slice(1));
    if ((rest[0] !== 'local' && rest[0] !== 'ca') || rest[1] !== 'export') {
      const offending = rest[0] === 'local' || rest[0] === 'ca' ? rest[1] : rest[0];
      return offending === undefined
        ? FortiMessages.incompleteSubcommand('a certificate operation')
        : FortiMessages.parseError(offending);
    }
    const [destination, name, ...target] = rest.slice(2);
    const fileType = rest[0] === 'local' ? target.shift() : 'cer';
    if (fileType === 'p12') {
      return FortiMessages.commandFail('the documentation does not say where the password of the PKCS #12 file comes from, so none is written; export the certificate with `cer`.');
    }
    if (fileType !== undefined && fileType !== 'cer' && fileType !== 'csr') return FortiMessages.valueError(fileType, 'the file type is `cer`, `p12` or `csr`.');
    const [file, server] = target;
    if (!destination || !name || !file) {
      return FortiMessages.incomplete('a destination, a certificate name and a file name');
    }
    const store = this.fw.getCertificateStore();
    const material = rest[0] === 'ca'
      ? store.authority(name)?.certificatePem
      : fileType === 'csr' ? store.request(name)?.csrPem : store.local(name)?.certificatePem;
    if (material === undefined) {
      return FortiMessages.commandFail(`certificate "${name}" does not exist.`);
    }

    if (destination !== 'tftp') {
      return FortiMessages.commandFail(
        `destination "${destination}" is not available; this unit has no USB port `
        + 'and no FTP client.');
    }
    if (!server) return FortiMessages.incomplete('a TFTP server address');

    let address: IPAddress;
    try { address = new IPAddress(server); }
    catch { return FortiMessages.valueError(server, 'a TFTP server address is an IPv4 address.'); }

    const client = new TftpClientSession(
      this.fw.getUdpEndpoint(), address, undefined,
      TFTP_EXPORT_TIMEOUT_MS, TFTP_EXPORT_MAX_RETRIES);
    this.pendingAsync = client.put(file, material).then(result => (
      result.ok ? '' : FortiMessages.commandFail(
        `the TFTP server at ${server} did not take "${file}" `
        + `(${result.error ?? 'Timed out'}).`)));
    return '';
  }

  snifferPlanFor(commandLine: string): SnifferPlan | null {
    const words = commandLine.trim().split(/\s+/);
    if (words[0] !== 'diagnose' || words[1] !== 'sniffer') return null;
    if (!offeredIn(SNIFFER_SCOPE, this.cliScope())) return null;
    return parseSnifferPlan(
      words.slice(2), (name) => this.fw.capturesOn(name));
  }

  debugEnableRequested(commandLine: string): boolean {
    const words = commandLine.trim().split(/\s+/);
    if (words.length !== 3) return false;
    return resolvePrefix(words[0], ['diagnose']).name === 'diagnose'
      && resolvePrefix(words[1], ['debug']).name === 'debug'
      && resolvePrefix(words[2], ['enable']).name === 'enable';
  }

  pingTargetFor(commandLine: string): string | null {
    const words = commandLine.trim().split(/\s+/);
    if (words.length !== 3 || words[0] !== 'execute' || words[1] !== 'ping') return null;
    return executeNames(this.cliScope()).includes('ping') ? words[2] : null;
  }

  private cliScope(): CliScope {
    return this.globalScope ? 'global' : 'vdom';
  }

  private accomplirAction(action: ActionDestructive): void {
    if (action === 'reboot') this.fw.rebootNow();
    else if (action === 'shutdown') this.fw.shutdownNow();
    else if (action === 'formatlogdisk') { this.formatLogDisk(); this.fw.rebootNow(); }
    else if (action === 'erase-disk') {
      this.formatLogDisk();
      this.fw.getRevisions().clear();
      this.factoryReset();
      this.fw.rebootNow();
    }
    else if (action === 'factoryreset2') this.reinitialiserSaufReseau();
    else { this.factoryReset(); this.fw.rebootNow(); }
  }

  private reinitialiserSaufReseau(): void {
    const garde = keepConfigBlocks(
      this.fw.getRunningConfig(), FACTORYRESET2_BRANCHES);
    const vdomMode = this.tree.setting('system global', 'vdom-mode')[0];
    this.factoryReset();
    if (vdomMode !== undefined && vdomMode !== 'no-vdom') {
      this.absorbClusterConfiguration(
        `config system global\nset vdom-mode ${vdomMode}\nend`);
    }
    this.absorbClusterConfiguration(garde);
    this.fw.rebootNow();
  }

  private formatLogDisk(): void {
    this.fw.getLogDisk().format();
    for (const name of this.fw.vdomNames()) this.fw.getLogStore(name).clear();
  }

  private appliquerAlimentation(action: ActionDestructive): string {
    this.accomplirAction(action);
    return action === 'formatlogdisk'
      ? `${annonceAlimentation(action)}\n${FORMATTAGE_DISQUE}`
      : annonceAlimentation(action);
  }

  interactionPlanFor(commandLine: string): CommandInteractionPlan | null {
    const words = commandLine.trim().split(/\s+/);
    if (words[0] === 'rename') return this.renameInteraction(words.slice(1));
    if (words.length === 1 && (words[0] === 'end' || words[0] === 'next')) return this.leaveInteraction(words[0]);
    if (resolvePrefix(words[0], ['execute', 'exit']).name !== 'execute') return null;
    const resolved = resolvePrefix(words[1] ?? '', executeNames(this.cliScope()));
    if (resolved.name === 'ha') return this.haFailoverInteraction(words.slice(2));
    const plan = this.planDestructif(resolved.name, words.slice(2));
    if (plan === null) return null;

    return {
      steps: [
        { kind: 'output', lines: plan.announce },
        {
          kind: 'confirmation',
          prompt: 'Do you want to continue? (y/n)',
          storeAs: 'forti_power_confirm',
        },
        {
          kind: 'run',
          run: async (runtime) => {
            if ((runtime.values.get('forti_power_confirm') ?? '') !== 'yes') return;
            for (const line of plan.after) runtime.output(line);
            this.accomplirAction(plan.action);
          },
        },
      ],
    };
  }

  private leaveInteraction(verb: 'next' | 'end'): CommandInteractionPlan | null {
    const object = this.nav.currentObject();
    if (object === undefined || (verb === 'next' && object.spec.kind !== 'table')) return null;
    const question = object.spec.confirmsOnLeave?.(object) ?? null;
    if (question === null) return null;
    const otherwise = question.otherwise;
    return {
      steps: [
        { kind: 'output', lines: [...question.lines] },
        { kind: 'confirmation', prompt: FORTI_CONFIRM, storeAs: 'forti_leave_confirm' },
        {
          kind: 'run',
          run: async (runtime) => {
            const declined = (runtime.values.get('forti_leave_confirm') ?? '') !== 'yes';
            if (declined && 'refusal' in otherwise) {
              runtime.output(this.nav.refuseLeaving(verb, otherwise.refusal));
              this.syncActiveVdom();
              return;
            }
            if (declined && !('refusal' in otherwise)) {
              object.set(otherwise.attribute, [...otherwise.values]);
              runtime.output(otherwise.notice);
            }
            const left = this.socle.execute(verb);
            this.syncActiveVdom();
            if (left.output !== '') runtime.output(left.output);
          },
        },
      ],
    };
  }

  private renameInteraction(rest: readonly string[]): CommandInteractionPlan | null {
    const pair = this.nav.renameOverwritePair(rest);
    if (pair === null) return null;
    return {
      steps: [
        { kind: 'output', lines: [FORTI_RENAME_OVERWRITE] },
        { kind: 'confirmation', prompt: FORTI_CONFIRM, storeAs: 'forti_rename_confirm' },
        {
          kind: 'run',
          run: async (runtime) => {
            if ((runtime.values.get('forti_rename_confirm') ?? '') !== 'yes') return;
            this.nav.overwriteRename(pair.from, pair.to);
          },
        },
      ],
    };
  }

  private planDestructif(
    verb: string | undefined, rest: readonly string[],
  ): { action: ActionDestructive; announce: string[]; after: string[] } | null {
    if (verb === 'reboot' || verb === 'shutdown'
      || verb === 'factoryreset' || verb === 'factoryreset2') {
      return rest.length === 0
        ? { action: verb, announce: [annonceAlimentation(verb)], after: [] }
        : null;
    }
    if (verb === 'formatlogdisk') {
      return rest.length === 0
        ? {
          action: verb,
          announce: [annonceAlimentation(verb)],
          after: [FORMATTAGE_DISQUE],
        }
        : null;
    }
    if (verb === 'erase-disk') {
      const nom = this.fw.getProfile().logDisk?.label;
      return nom !== undefined && rest.length === 1 && rest[0] === nom
        ? {
          action: verb,
          announce: [annonceAlimentation(verb)],
          after: [FORMATTAGE_DISQUE],
        }
        : null;
    }
    if (verb !== 'disk') return null;

    const disk = this.fw.getProfile().logDisk;
    const operation = resolvePrefix(rest[0] ?? '', executeOptionNames('disk')).name;
    if (disk === undefined || rest[1] !== String(disk.partitionRef)) return null;
    if (operation === 'scan') {
      return {
        action: 'reboot',
        announce: renderScanRequest(disk).split('\n'),
        after: [],
      };
    }
    if (operation !== 'format') return null;
    return {
      action: 'formatlogdisk',
      announce: [annonceAlimentation('formatlogdisk')],
      after: [FORMATTAGE_DISQUE],
    };
  }

  private executeVerb(rest: readonly string[]): string {
    if (rest.length === 0) return FortiMessages.incompleteSubcommand('a command');

    const resolved = resolvePrefix(rest[0], executeNames(this.cliScope()));
    if (resolved.name === undefined) {
      return resolved.candidates.length > 1
        ? FortiMessages.ambiguous(rest[0], resolved.candidates)
        : FortiMessages.unknownAction(rest[0]);
    }

    const tail = rest.slice(1);
    switch (resolved.name) {
      case 'log': return runExecuteLog(tail, this.diagDeps());
      case 'ha': return this.executeHa(tail);
      case 'api-user': return this.executeApiUser(tail);
      case 'dhcp': return this.executeDhcp(tail);
      case 'dhcp6': return this.executeDhcp6(tail);
      case 'interface': return this.executeInterface(tail);
      case 'policy-packet-capture': return this.executePolicyPacketCapture(tail);
      case 'batch': return this.executeBatch(tail);
      case 'cfg': return this.executeCfg(tail);
      case 'disk': return this.executeDisk(tail);
      case 'set': return this.executeSetSystem(tail);
      case 'sync-session': return this.executeSyncSession();
      case 'upd-vd-license': return this.executeVdomLicense(tail);
      case 'traceroute':
        return tail.length === 0
          ? 'wrong syntax\nUsage:\n\ttraceroute {IP|hostname}\nCommand fail. Return code 1'
          : this.afterResolving(tail[0], 'ipv4', (target) => this.fw.runTraceroute(target));
      case 'tracert6':
        return tail.length === 0
          ? FortiMessages.incomplete('a destination')
          : this.afterResolving(tail[tail.length - 1], 'ipv6', (target) => this.fw.runTraceroute6(target));
      case 'vpn':
        if (tail.length === 0) return FortiMessages.incompleteSubcommand('a VPN operation');
        if (tail[0] === 'certificate') return this.executeCertificate(tail.slice(1));
        if (tail[0] === 'ipsec') return this.executeIpsecTunnel(tail.slice(1));
        if (tail[0] === 'sslvpn') return this.executeSslVpn(tail.slice(1));
        return FortiMessages.unknownAction(`vpn ${tail[0]}`);
      case 'time': return runExecuteTime(tail, this.fw);
      case 'date': return runExecuteDate(tail, this.fw);
      case 'ping':
        return tail.length === 0
          ? 'Usage: execute ping ip-address'
          : this.afterResolving(tail[0], 'ipv4', (target) => this.fw.runPing(target));
      case 'ping6':
        return tail.length === 0
          ? FortiMessages.incomplete('a destination')
          : this.afterResolving(tail[0], 'ipv6', (target) => this.fw.getPing6().run(target));
      case 'ping-options':
        return this.executePingOptions(this.fw.getPingOptions(), 'ping-options', tail);
      case 'ping6-options':
        return this.executePingOptions(this.fw.getPing6Options(), 'ping6-options', tail);
      case 'clear': return this.executeClear(tail);
      case 'router': return this.executeRouter(tail);
      case 'update-now': return this.executeFortiguardUpdate();
      case 'update-av': return this.executeFortiguardUpdate('antivirus');
      case 'update-ips': return this.executeFortiguardUpdate('ips');
      case 'update-geo-ip': return this.executeFortiguardUpdate('geo-ip');
      case 'disconnect-admin-session':
        return tail.length === 0
          ? FortiMessages.incomplete('a session index')
          : this.disconnectAdminSession(tail[0]);
      case 'enter':
        return tail.length === 0
          ? `current vdom=${this.vdom}`
          : this.enterVdom(tail[0]);
      case 'cli': return tail.length === 0 ? FortiMessages.incompleteSubcommand('a CLI operation') : FortiMessages.parseError(tail[0]);
      case 'usb-device': return '';
      case 'backup': return this.executeBackup(tail);
      case 'restore': return this.executeRestore(tail);
      case 'revision': return this.executeRevision(tail);
      case 'factoryreset': case 'reboot': case 'shutdown': case 'formatlogdisk':
        return this.appliquerAlimentation(resolved.name);
      case 'factoryreset2': return this.appliquerAlimentation('factoryreset2');
      case 'erase-disk': return this.executeEraseDisk(tail);
      case 'telnet':
        return tail.length === 0
          ? FortiMessages.incomplete('a destination')
          : this.afterResolving(tail[0], 'ipv4', (target) => this.fw.runTelnet(target, tail[1]));
      case 'ssh':
        return tail.length === 0
          ? FortiMessages.incomplete('a destination')
          : FortiMessages.needsConsole(resolved.name);
      default: return FortiMessages.unknownAction(resolved.name);
    }
  }

  private executeFortiguardUpdate(family?: FortiGuardFamily): string {
    this.fw.getFortiGuard().recordAttempt(family);
    return FORTIGUARD_UNREACHABLE;
  }

  private disconnectAdminSession(raw: string): string {
    const index = Number.parseInt(raw, 10);
    if (!Number.isInteger(index) || String(index) !== raw.trim()) {
      return FortiMessages.commandFail(`"${raw}" is not a session index.`);
    }
    const closed = this.fw.getAdminSessions().close(index);
    return closed === undefined
      ? FortiMessages.commandFail(`no administrator session with index ${index}.`)
      : '';
  }

  private enterVdom(name: string): string {
    if (name === '') return `current vdom=${this.vdom}`;
    if (!this.fw.getVdomRegistry().has(name) || this.outsideAssignedVdoms(name)) {
      return 'Invalid vdom name';
    }
    this.globalScope = false;
    this.enteredVdom = name;
    this.vdom = name;
    this.fw.setActiveVdom(name);
    return '';
  }

  private executeRouter(rest: readonly string[]): string {
    if (rest.length === 0) return FortiMessages.incompleteSubcommand('a routing operation');
    if (rest[0] === 'restart') {
      this.fw.getRouting().getBgp().clearSessions({ kind: 'all' });
      this.fw.getRouting().restartRoutingSoftware();
      return '';
    }
    if (rest[0] !== 'clear') return FortiMessages.unknownAction(`router ${rest[0]}`);
    if (rest[1] === 'ospf' && rest[2] === 'process') {
      return this.fw.getRouting().clearOspfProcess()
        ? '' : FortiMessages.commandFail('OSPF is not running.');
    }
    if (rest[1] === 'ospf6' && rest[2] === 'process') {
      return this.fw.getRouting().getOspf6().clearProcess()
        ? '' : FortiMessages.commandFail('OSPF is not running.');
    }
    if (rest[1] !== 'bgp') {
      return FortiMessages.unknownAction(`router clear ${rest.slice(1).join(' ')}`);
    }
    return this.clearBgpSessions(rest.slice(2));
  }

  private clearBgpSessions(rest: readonly string[]): string {
    if (this.fw.getRouting().getBgp().getEngine() === null) {
      return FortiMessages.commandFail('BGP is not running.');
    }
    const scope = rest[0];
    if (scope === 'all' || scope === 'external') {
      this.fw.getRouting().getBgp().clearSessions({ kind: scope });
      return '';
    }
    if (scope !== 'ip' && scope !== 'as') {
      return scope === undefined
        ? FortiMessages.incomplete('what to clear')
        : FortiMessages.unknownAction(`router clear bgp ${scope}`);
    }
    if (rest[1] === undefined) {
      return FortiMessages.incomplete(scope === 'ip' ? 'a neighbour address' : 'an AS number');
    }
    const reset = this.fw.getRouting().getBgp()
      .clearSessions({ kind: scope, value: rest[1] });
    return reset.length > 0 ? '' : FortiMessages.commandFail(
      `no established BGP peering matches ${scope} ${rest[1]}.`);
  }

  private executeClear(rest: readonly string[]): string {
    if (rest.length === 0) return FortiMessages.incompleteSubcommand('what to clear');
    if (rest[0] === 'system' && rest[1] === 'arp' && rest[2] === 'table') {
      if (rest[3] !== undefined) return FortiMessages.parseError(rest[3]);
      this.fw.getArpService().clear();
      return '';
    }
    return FortiMessages.unknownAction(`clear ${rest.join(' ')}`);
  }

  private leasesOnInterface<T extends { iface: string }>(
    leases: readonly T[], iface: string | undefined,
  ): readonly T[] {
    if (iface === undefined) return leases;
    return leases.filter(lease => lease.iface === iface);
  }

  private sslVpnRows(mode?: SslVpnSessionMode): readonly SslVpnListRow[] {
    return sslVpnRowsOf(this.fw, mode);
  }

  private executePolicyPacketCapture(rest: readonly string[]): string {
    if (rest[0] === undefined) return FortiMessages.incompleteObject();
    if (rest[0] !== 'delete-all') {
      return FortiMessages.unknownAction(`policy-packet-capture ${rest[0]}`);
    }
    const removed = this.fw.getPolicyCaptures().clear();
    return `${removed} captured packets deleted`;
  }

  private executeSslVpn(rest: readonly string[]): string {
    const action = rest[0];
    if (action === undefined) return FortiMessages.incomplete('an SSL-VPN operation');
    const table = this.fw.getSslVpnPortal().sessionTable();

    if (action === 'list') {
      const which = rest[1];
      if (which !== undefined && which !== 'web' && which !== 'tunnel') {
        return FortiMessages.unknownAction(`vpn sslvpn list ${which}`);
      }
      if (which === 'web') return renderSslVpnLoginUsers(this.sslVpnRows('web'));
      if (which === 'tunnel') return renderSslVpnSessions(this.sslVpnRows('tunnel'));
      return renderSslVpnMonitor(this.fw);
    }

    if (action === 'del-all') {
      const which = rest[1];
      if (which !== undefined && which !== 'tunnel') {
        return FortiMessages.unknownAction(`vpn sslvpn del-all ${which}`);
      }
      table.closeAll(which as SslVpnSessionMode | undefined);
      return '';
    }

    if (action === 'del-web' || action === 'del-tunnel') {
      if (rest[1] === undefined) return '';
      const index = Number.parseInt(rest[1], 10);
      if (!Number.isInteger(index) || String(index) !== rest[1]) {
        return FortiMessages.unknownKey(rest[1]);
      }
      const wanted: SslVpnSessionMode = action === 'del-web' ? 'web' : 'tunnel';
      const session = table.byIndex(index, wanted);
      if (!session) {
        return FortiMessages.commandFail(`no ${wanted} connection at index ${index}.`);
      }
      table.end(session);
      return '';
    }

    return FortiMessages.unknownAction(`vpn sslvpn ${action}`);
  }

  private executeIpsecTunnel(rest: readonly string[]): string {
    if (rest[0] !== 'tunnel') {
      return rest.length === 0
        ? FortiMessages.incomplete('an IPsec operation')
        : FortiMessages.unknownAction(`vpn ipsec ${rest[0]}`);
    }
    const action = rest[1];
    if (action !== 'up' && action !== 'down') {
      return action === undefined
        ? FortiMessages.incomplete('`up` or `down`')
        : FortiMessages.unknownAction(`vpn ipsec tunnel ${action}`);
    }
    if (rest[2] === undefined) return FortiMessages.incomplete('a tunnel name');

    const name = this.fw.getTunnelTable().phase1NameFor(rest[2]);
    if (name === undefined) return FortiMessages.unknownKey(rest[2]);

    if (action === 'down') {
      this.fw.bringDownIpsecTunnel(name);
      return '';
    }
    return this.fw.bringUpIpsecTunnel(name)
      ? '' : FortiMessages.commandFail(`tunnel \`${name}\` did not come up.`);
  }

  private executeInterface(rest: readonly string[]): string {
    const action = rest[0];
    if (action === undefined) return FortiMessages.incompleteObject();
    if (action !== 'dhcpclient-renew' && action !== 'dhcp6client-renew'
      && action !== 'pppoe-reconnect') {
      return FortiMessages.unknownAction(`interface ${action}`);
    }
    const name = rest[1];
    if (name === undefined) return FortiMessages.incomplete('an interface name');
    if (!this.fw.getInterfaceTable().get(name)) return FortiMessages.unknownKey(name);

    if (action === 'dhcpclient-renew') {
      if (!this.fw.getDhcp().isClientInterface(name)) {
        return FortiMessages.commandFail(`${name} is not a DHCP client.`);
      }
      this.fw.getDhcp().acquireLease(name);
      return `renewing dhcp lease on ${name}`;
    }
    return FortiMessages.unimplementedAction(`interface ${action} ${name}`,
      action === 'dhcp6client-renew'
        ? 'this build has no DHCPv6 client; an interface takes its IPv6 '
          + 'address by `set ip6-address` or by autoconfiguration.'
        : 'this build has no PPPoE client.');
  }

  private executeApiUser(rest: readonly string[]): string {
    if (rest.length === 0) return FortiMessages.incompleteObject();
    if (rest[0] !== 'generate-key') return FortiMessages.unknownAction(`api-user ${rest[0]}`);
    if (rest.length < 2) return FortiMessages.incomplete('an API user name');
    if (rest.length > 2) return FortiMessages.parseError(rest[2], 'unexpected argument.');
    const spec = this.tree.spec(['system', 'api-user']);
    if (!spec) return FortiMessages.unknownPath('api-user');
    const table = this.tree.table(spec);
    const user = table.get(rest[1]);
    if (!user) return FortiMessages.unknownKey(rest[1]);
    const key = generateApiKey();
    user.set('api-key', [key]);
    spec.onCommit?.(user, { ...this.commitContext(), position: table.keys().indexOf(user.key) });
    return `New API key: ${key}`;
  }

  private executeDhcp(rest: readonly string[]): string {
    if (rest.length === 0) return FortiMessages.incompleteSubcommand('a DHCP operation');
    const dhcp = this.fw.getDhcp();
    if (rest[0] === 'lease-list') {
      return renderDhcpLeases(
        this.leasesOnInterface(dhcp.leases(), rest[1]),
        (at) => (Number.isFinite(at) ? fortiSystemTime(this.fw, at) : ''));
    }
    if (rest[0] === 'lease-clear') {
      if (rest.length < 2) return FortiMessages.incomplete('an IP address');
      if (rest[1] === 'all') { dhcp.clearAllLeases(); return ''; }
      const span = /^(\d+\.\d+\.\d+\.\d+)-(\d+\.\d+\.\d+\.\d+)$/.exec(rest[1]);
      if (span !== null) {
        const from = ipToUint32(span[1]);
        const to = ipToUint32(span[2]);
        const held = dhcp.leases().filter(lease => ipToUint32(lease.ip) >= from && ipToUint32(lease.ip) <= to);
        for (const lease of held) dhcp.clearLease(lease.ip);
        return held.length > 0 ? '' : FortiMessages.commandFail(`no lease held between ${span[1]} and ${span[2]}.`);
      }
      return dhcp.clearLease(rest[1])
        ? '' : FortiMessages.commandFail(`no lease held for ${rest[1]}.`);
    }
    return FortiMessages.unknownAction(`dhcp ${rest[0]}`);
  }

  private executeDhcp6(rest: readonly string[]): string {
    if (rest.length === 0) return FortiMessages.incompleteObject();
    const dhcp6 = this.fw.getDhcp6();
    if (rest[0] === 'lease-list') {
      return renderDhcp6Leases(
        this.leasesOnInterface(dhcp6.leases(), rest[1]),
        (at) => fortiSystemTime(this.fw, at));
    }
    if (rest[0] === 'lease-clear') {
      if (rest.length < 2) return FortiMessages.incomplete('an IPv6 address');
      if (rest[1] === 'all') { dhcp6.clearAllLeases(); return ''; }
      return dhcp6.clearLease(rest[1])
        ? '' : FortiMessages.commandFail(`no lease held for ${rest[1]}.`);
    }
    return FortiMessages.unknownAction(`dhcp6 ${rest[0]}`);
  }

  private executePingOptions(
    store: PingOptions, commande: string, rest: readonly string[],
  ): string {
    if (rest.length === 0) return FortiMessages.incompleteSubcommand('a ping option');
    if (rest[0] === 'view-settings') return store.viewSettings();

    const refused = UNSIMULATED_PING_OPTIONS[rest[0]];
    if (refused && store.knows(rest[0])) {
      return FortiMessages.unimplemented(`${commande} ${rest[0]}`, refused);
    }

    if (!store.knows(rest[0])) return FortiMessages.parseError(rest[0]);
    const outcome = store.set(rest[0], rest[1]);
    if (outcome.ok) return '';
    return CHOICE_PING_OPTIONS.includes(rest[0]) ? FORTI_COMMAND_FAIL : `Value out of range.\n${FORTI_COMMAND_FAIL}`;
  }

  private executeHaFailover([operation, cluster, ...extra]: readonly string[]): string {
    if (operation === undefined) return FortiMessages.incompleteSubcommand('`set`, `unset` or `status`');
    const verb = resolvePrefix(operation, HA_FAILOVER_OPERATIONS).name;
    if (verb === undefined) return FortiMessages.parseError(operation);
    if (extra.length > 0) return FortiMessages.parseError(extra[0]);
    if (cluster !== undefined && cluster !== ONLY_VIRTUAL_CLUSTER) {
      return FortiMessages.valueError(cluster, 'the cluster ID is 1 when virtual clustering is off.');
    }
    if (verb !== 'set' && verb !== 'unset') return `failover status: ${this.fw.getHa().isFailoverForced() ? 'set' : 'unset'}`;
    this.fw.getHa().setForcedFailover(verb === 'set');
    return haFailoverCaution(verb).join('\n');
  }

  private haFailoverInteraction(rest: readonly string[]): CommandInteractionPlan | null {
    const [area, operation, cluster, ...extra] = rest;
    if (this.fw.getHa().getConfiguration().mode === 'standalone' || extra.length > 0) return null;
    if (resolvePrefix(area ?? '', executeOptionNames('ha')).name !== 'failover') return null;
    const verb = resolvePrefix(operation ?? '', HA_FAILOVER_OPERATIONS).name;
    if (verb !== 'set' && verb !== 'unset') return null;
    if (cluster !== undefined && cluster !== ONLY_VIRTUAL_CLUSTER) return null;
    return {
      steps: [
        { kind: 'output', lines: haFailoverCaution(verb) },
        { kind: 'confirmation', prompt: FORTI_CONFIRM, storeAs: 'forti_failover_confirm' },
        {
          kind: 'run',
          run: async (runtime) => {
            if ((runtime.values.get('forti_failover_confirm') ?? '') === 'yes') this.fw.getHa().setForcedFailover(verb === 'set');
          },
        },
      ],
    };
  }

  private executeHa(rest: readonly string[]): string {
    const ha = this.fw.getHa();
    if (ha.getConfiguration().mode === 'standalone') {
      if (rest.length === 0) return FortiMessages.incompleteSubcommand('an HA operation');
      return FortiMessages.parseError(rest[0]);
    }

    if (rest[0] === 'failover') return this.executeHaFailover(rest.slice(1));
    if (rest[0] === 'manage') {
      const index = Number.parseInt(rest[1] ?? '', 10);
      const peers = ha.knownPeers();
      if (!Number.isFinite(index) || index < 1 || index > peers.length) {
        return FortiMessages.commandFail(`no cluster member ${rest[1] ?? ''}.`);
      }
      const peer = peers[index - 1];
      const label = peer.hostname.length > 0 ? peer.hostname : peer.serial;
      this.haPendingLogin = {
        serial: peer.serial, hostname: label, admin: rest[2] ?? 'admin',
      };
      return `Connecting to ${label} (${peer.serial})...\n${label} password: `;
    }
    if (rest[0] === 'disconnect') {
      const [serial, iface, ip, mask] = rest.slice(1);
      if (serial === undefined || iface === undefined
        || ip === undefined || mask === undefined) {
        return FortiMessages.incomplete(
          'a serial number, an interface name, an IP address and a netmask');
      }
      return this.applyToClusterMember(serial, 'disconnect', `${iface} ${ip} ${mask}`);
    }

    if (rest[0] === 'set-priority') {
      const [serial, raw] = rest.slice(1);
      if (serial === undefined || raw === undefined) {
        return FortiMessages.incomplete('a serial number and a priority');
      }
      const priority = Number.parseInt(raw, 10);
      if (!Number.isInteger(priority) || priority < 0 || priority > 255) {
        return FortiMessages.valueError(raw, 'a priority between 0 and 255 is expected.');
      }
      return this.applyToClusterMember(serial, 'set-priority', String(priority));
    }

    if (rest[0] === 'synchronize') {
      if (rest[1] === 'start') {
        return ha.requestSynchronisation()
          ? '' : FortiMessages.commandFail('no response from the cluster.');
      }
      if (rest[1] === 'stop') { return ''; }
      return FortiMessages.incomplete('`start` or `stop`');
    }
    return FortiMessages.unknownPath(`ha ${rest.join(' ')}`);
  }

  private applyToClusterMember(
    serial: string, kind: 'disconnect' | 'set-priority', line: string,
  ): string {
    const ha = this.fw.getHa();
    if (serial === this.fw.serialNumber()) {
      const [iface, ip, mask] = line.split(/\s+/);
      const refusal = kind === 'disconnect'
        ? this.fw.leaveCluster(iface, ip, mask)
        : this.fw.setDevicePriority(Number.parseInt(line, 10));
      return refusal.length === 0 ? '' : FortiMessages.commandFail(refusal);
    }
    if (!ha.knownPeers().some(peer => peer.serial === serial)) {
      return FortiMessages.commandFail(`no cluster member ${serial}.`);
    }
    const answer = ha.askPeer(serial, kind, '', '', '', line);
    if (!answer.answered) {
      return FortiMessages.commandFail('no response from the cluster member.');
    }
    return answer.output.length === 0 ? '' : FortiMessages.commandFail(answer.output);
  }

  private finishHaLogin(secret: string): string {
    const attempt = this.haPendingLogin;
    this.haPendingLogin = null;
    if (attempt === null) return '';

    const answer = this.fw.getHa()
      .askPeer(attempt.serial, 'authenticate', attempt.admin, secret, '', '');
    if (!answer.answered) {
      return FortiMessages.commandFail('no response from the cluster member.');
    }
    if (!answer.accepted) return 'Login incorrect';

    this.haRemote = {
      serial: attempt.serial, hostname: attempt.hostname,
      admin: attempt.admin, token: answer.token,
    };
    return '';
  }

  private relayToHaPeer(line: string): string {
    const remote = this.haRemote;
    if (remote === null) return '';
    if (line.trim() === 'exit') { this.haRemote = null; return ''; }

    const answer = this.fw.getHa()
      .askPeer(remote.serial, 'cli', remote.admin, '', remote.token, line);
    if (!answer.answered) {
      this.haRemote = null;
      return FortiMessages.commandFail('the cluster member stopped responding.');
    }
    return answer.output;
  }

  private logConfigurationChange(change: FortiConfigChange): void {
    this.fw.getLogStore().append(configChangeLog({
      now: this.fw.now(),
      action: change.action,
      path: change.path,
      key: change.key,
      attributes: change.attributes,
      user: this.adminName ?? 'admin',
      ui: this.administrativeInterface(),
      transactionId: ++this.configTransactionId,
    }));
  }

  private origin = DEFAULT_ADMINISTRATIVE_INTERFACE;

  setAdministrativeInterface(origin: string): void {
    this.origin = origin.length > 0 ? origin : DEFAULT_ADMINISTRATIVE_INTERFACE;
  }

  private administrativeInterface(): string {
    return this.haRemote !== null ? DEFAULT_ADMINISTRATIVE_INTERFACE : this.origin;
  }

  private configTransactionId = 0;

  private logsDenial(rule: SecurityRule | undefined, implicitLog: 'fwpolicy-implicit-log' | 'fwpolicy6-implicit-log'): boolean {
    if (rule?.implicit === false) return shouldLogTraffic(rule);
    return this.tree.setting('log setting', implicitLog)[0] === 'enable';
  }

  private logFormat(): FortiLogFormat {
    return collectorFormat(this.tree.setting('log syslogd setting', 'format')[0]);
  }

  private logContext() {
    return {
      hostname: this.fw.getName(),
      serial: this.serialNumber(),
      model: this.fw.getProfile().model,
      version: FORTIOS_PROFILE.defaultVersion,
      facility: 23,
      localClock: (atMs: number) => ({
        localMs: this.fw.localTimeOf(atMs),
        offsetMin: (this.fw.localTimeOf(atMs) - atMs) / 60_000,
      }),
    };
  }

  private describe(suggestions: readonly Suggestion[]): readonly string[] {
    if (suggestions.length === 0) return [];
    const width = Math.max(20, ...suggestions.map(s => s.value.length + 2));
    return renderTable(suggestions, [
      { header: '', width, value: s => s.value },
      { header: '', width: 0, value: s => s.description },
    ], FIXED_TABLE).slice(1);
  }

  setHints(enabled: boolean): void {
    setHintsEnabled(enabled);
  }
}





function helpPrefix(input: string): string {
  return input.replace(/^\s+/, '');
}

const TRAILING_BACKSLASH = /(^|[^\\])\\\s*$/;

function endsWithContinuation(line: string): boolean {
  return TRAILING_BACKSLASH.test(line) && !hasOpenQuote(line);
}

function lastTokenStart(prefix: string): number {
  let quoted = false;
  let start = 0;
  for (let at = 0; at < prefix.length; at++) {
    const character = prefix[at];
    if (character === '"') quoted = !quoted;
    else if (character === ' ' && !quoted) start = at + 1;
  }
  return start;
}

function stillOpen(buffer: string): boolean {
  return hasOpenQuote(buffer) || endsWithContinuation(buffer);
}

function joinContinuation(buffer: string, next: string): string {
  if (!endsWithContinuation(buffer)) return `${buffer}\n${next}`;
  return `${buffer.replace(/\s*\\\s*$/, '')} ${next.replace(/^\s+/, '')}`;
}

function hasOpenQuote(text: string): boolean {
  return tokenizeWithPositions(text, FORTI_TOKENS).unterminated;
}


